-- Migration for the live administration. Run in the Supabase SQL editor as project owner.
-- Existing records are preserved. Run schema.sql first on a new installation.
begin;

create table if not exists public.msc_seasons (
  id text primary key,
  name text not null,
  revision integer not null default 1,
  check (length(id) between 1 and 80 and length(name) between 1 and 200)
);

alter table public.tour_records add column if not exists season_id text references public.msc_seasons(id);

insert into public.msc_seasons(id, name) values
  ('2026/27', 'Saison 2026/27'),
  ('2025/26', 'Saison 2025/26'),
  ('archive-unknown', 'Archiv – Saison ungeklärt')
on conflict (id) do nothing;

-- Only assign the verified production snapshot automatically. Unknown or newer
-- records require explicit review rather than silently placing them in 2026/27.
do $$
declare expected record; actual text;
begin
  for expected in select * from (values
    ('teams', 'ab4920495da4bf70671db6054d21daf5'),
    ('athletes', '23a46180e32deadbb3e520932f81e63b'),
    ('tours', '1dbca12ea4d6fbc0a24504482c8f91ce'),
    ('events', '452c24ce6f7bb1f32a43997324535458')
  ) as snapshot(kind, digest) loop
    select md5(string_agg(id::text, ',' order by id::text)) into actual
    from public.tour_records where season_id is null and kind = expected.kind;
    if actual is not null and actual <> expected.digest then
      raise exception 'Ungeprüfte bestehende Datensätze (%): Saisonzuordnung vor der Migration überprüfen.', expected.kind;
    end if;
  end loop;
end $$;

update public.tour_records set season_id = '2026/27'
where season_id is null and kind in ('teams', 'athletes', 'tours', 'events');
update public.tour_records set season_id = '2025/26'
where season_id is null and kind = 'standings' and data->>'classification' like '%2025/26%';
update public.tour_records set season_id = 'archive-unknown'
where season_id is null and kind = 'standings';
update public.tour_records r set season_id = e.season_id
from public.tour_records e
where r.season_id is null and r.kind = 'results' and e.kind = 'events'
  and e.id::text = r.data->>'event';
update public.tour_records r set season_id = target.season_id
from public.tour_records target
where r.season_id is null and r.kind = 'nominations'
  and ((r.data->>'target' = 'event' and target.kind = 'events' and target.id::text = r.data->>'event')
    or (r.data->>'target' = 'tour' and target.kind = 'tours' and target.id::text = r.data->>'tour'));

create table if not exists public.msc_jumps (
  id uuid primary key default gen_random_uuid(),
  season_id text not null references public.msc_seasons(id),
  event_id uuid not null references public.tour_records(id),
  athlete_id uuid not null references public.tour_records(id),
  team_id uuid references public.tour_records(id),
  round_number integer not null,
  revision integer not null default 1,
  data jsonb not null,
  unique (event_id, athlete_id, round_number)
);
alter table public.msc_jumps drop constraint if exists msc_jumps_round_number_check;
alter table public.msc_jumps add constraint msc_jumps_round_number_check check (round_number between 0 and 20);

create table if not exists public.msc_rules (
  id uuid primary key default gen_random_uuid(),
  season_id text not null references public.msc_seasons(id),
  scope text not null check (scope in ('season', 'event', 'tour')),
  target_id uuid references public.tour_records(id),
  revision integer not null default 1,
  data jsonb not null,
  check ((scope = 'season' and target_id is null) or (scope <> 'season' and target_id is not null)),
  unique nulls not distinct (season_id, scope, target_id)
);

alter table public.msc_seasons enable row level security;
alter table public.msc_jumps enable row level security;
alter table public.msc_rules enable row level security;
revoke all on public.msc_seasons, public.msc_jumps, public.msc_rules from public, anon, authenticated;
grant select on public.msc_seasons, public.msc_jumps, public.msc_rules to anon, authenticated;
drop policy if exists "public read" on public.msc_seasons;
create policy "public read" on public.msc_seasons for select to anon, authenticated using (true);
drop policy if exists "public read" on public.msc_jumps;
create policy "public read" on public.msc_jumps for select to anon, authenticated using (true);
drop policy if exists "public read" on public.msc_rules;
create policy "public read" on public.msc_rules for select to anon, authenticated using (true);

create or replace function public.msc_manage_season(p_id text, p_name text, p_revision integer)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, app_private as $$
declare existing public.msc_seasons%rowtype;
begin
  if auth.uid() is null or not exists (select 1 from app_private.admins where user_id = auth.uid()) then
    raise exception 'Keine Berechtigung zur Bearbeitung.' using errcode = '42501';
  end if;
  if p_id is null or p_id !~ '^[A-Za-z0-9/_-]{1,80}$' or p_name is null or length(btrim(p_name)) not between 1 and 200 then
    raise exception 'Ungültige Saison.';
  end if;
  perform pg_advisory_xact_lock(615982017);
  select * into existing from public.msc_seasons where id = p_id;
  if found then
    if p_revision is distinct from existing.revision then raise exception 'Saison wurde zwischenzeitlich geändert.'; end if;
    update public.msc_seasons set name = btrim(p_name), revision = revision + 1 where id = p_id;
  else
    if p_revision is not null then raise exception 'Saison wurde zwischenzeitlich gelöscht.'; end if;
    insert into public.msc_seasons(id, name) values (p_id, btrim(p_name));
  end if;
  return jsonb_build_object('id', p_id);
end $$;

-- Existing clients can continue to use manage_tour_record. New clients use this wrapper
-- to save the season assignment and record atomically.
create or replace function public.msc_manage_record(
  p_kind text, p_id uuid, p_revision integer, p_data jsonb, p_delete boolean, p_season text
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, app_private as $$
declare result jsonb; old_season text; field_name text;
begin
  if auth.uid() is null or not exists (select 1 from app_private.admins where user_id = auth.uid()) then
    raise exception 'Keine Berechtigung zur Bearbeitung.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(615982017);
  if p_delete is null then raise exception 'Ungültige Operation.'; end if;
  if not exists (select 1 from public.msc_seasons where id = p_season) then raise exception 'Saison existiert nicht.'; end if;
  if p_id is not null then
    select season_id into old_season from public.tour_records where id = p_id and kind = p_kind;
    if not found or old_season is distinct from p_season then raise exception 'Datensatz gehört nicht zu dieser Saison.'; end if;
  end if;
  if not p_delete and p_kind = 'nominations' and exists (
    select 1 from public.tour_records n where n.kind = 'nominations' and n.season_id = p_season
      and n.id is distinct from p_id and n.data->>'athlete' = p_data->>'athlete'
      and n.data->>'target' = p_data->>'target'
      and case p_data->>'target' when 'tour' then n.data->>'tour' = p_data->>'tour'
        when 'event' then n.data->>'event' = p_data->>'event' else false end
  ) then raise exception 'Dieser Athlet ist für dieses Ziel bereits gemeldet.'; end if;
  result := public.manage_tour_record(p_kind, p_id, p_revision, p_data, p_delete);
  if not p_delete then
    foreach field_name in array array['team', 'tour', 'event', 'athlete'] loop
      if p_data ? field_name and p_data->>field_name <> '' and not exists (
        select 1 from public.tour_records where id::text = p_data->>field_name and season_id = p_season
      ) then raise exception 'Referenz % gehört nicht zur ausgewählten Saison.', field_name; end if;
    end loop;
    update public.tour_records set season_id = p_season where id = (result->>'id')::uuid;
  end if;
  return result;
end $$;

create or replace function public.msc_bulk_nominate(p_season text, p_kind text, p_target uuid, p_athletes uuid[])
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, app_private as $$
declare athlete uuid; team text; created integer := 0; existing integer := 0;
begin
  if auth.uid() is null or not exists (select 1 from app_private.admins where user_id = auth.uid()) then
    raise exception 'Keine Berechtigung zur Bearbeitung.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(615982017);
  if p_kind not in ('event', 'tour') or p_target is null or p_athletes is null
    or cardinality(p_athletes) not between 1 and 100
    or array_position(p_athletes, null) is not null
    or (select count(distinct value) from unnest(p_athletes) as value) <> cardinality(p_athletes) then
    raise exception 'Ungültige Sammelmeldung.';
  end if;
  if not exists (select 1 from public.tour_records where id = p_target and season_id = p_season
    and kind = case p_kind when 'event' then 'events' else 'tours' end) then
    raise exception 'Das Ziel gehört nicht zur ausgewählten Saison.';
  end if;
  foreach athlete in array p_athletes loop
    select coalesce(data->>'team', '') into team from public.tour_records
      where id = athlete and kind = 'athletes' and season_id = p_season;
    if not found then raise exception 'Ein Athlet gehört nicht zur ausgewählten Saison.'; end if;
    if exists (select 1 from public.tour_records n where n.kind = 'nominations' and n.season_id = p_season
      and n.data->>'athlete' = athlete::text and n.data->>'target' = p_kind
      and case p_kind when 'event' then n.data->>'event' = p_target::text else n.data->>'tour' = p_target::text end)
    then
      existing := existing + 1;
    else
      perform public.msc_manage_record('nominations', null, null,
        jsonb_build_object('athlete', athlete::text, 'team', team, 'target', p_kind,
          'event', case when p_kind = 'event' then p_target::text else '' end,
          'tour', case when p_kind = 'tour' then p_target::text else '' end,
          'order', '', 'note', ''), false, p_season);
      created := created + 1;
    end if;
  end loop;
  return jsonb_build_object('created', created, 'existing', existing);
end $$;

create or replace function public.msc_manage_rule(
  p_id uuid, p_revision integer, p_season text, p_scope text, p_target uuid, p_data jsonb, p_delete boolean default false
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, app_private as $$
declare old_rule public.msc_rules%rowtype; new_id uuid;
begin
  if auth.uid() is null or not exists (select 1 from app_private.admins where user_id = auth.uid()) then
    raise exception 'Keine Berechtigung zur Bearbeitung.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(615982017);
  if p_delete is null then raise exception 'Ungültige Operation.'; end if;
  if p_scope not in ('season', 'event', 'tour') or not exists (select 1 from public.msc_seasons where id = p_season) then
    raise exception 'Ungültige Saison oder Regelart.';
  end if;
  if (p_scope = 'season' and p_target is not null) or
     (p_scope <> 'season' and not exists (
       select 1 from public.tour_records where id = p_target and season_id = p_season
         and kind = case p_scope when 'event' then 'events' else 'tours' end
     )) then raise exception 'Ungültiges Regelziel.'; end if;
  if p_id is not null then
    select * into old_rule from public.msc_rules where id = p_id;
    if not found or old_rule.revision is distinct from p_revision or old_rule.season_id <> p_season
       or old_rule.scope <> p_scope or old_rule.target_id is distinct from p_target then
      raise exception 'Regel wurde zwischenzeitlich geändert oder gelöscht.';
    end if;
  elsif p_revision is not null or p_delete then raise exception 'Ungültige Revision.'; end if;
  if p_delete then
    delete from public.msc_rules where id = p_id;
    return jsonb_build_object('ok', true);
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 100000 then
    raise exception 'Ungültige Regelkonfiguration.';
  end if;
  if p_scope = 'event' and p_data ? 'resultType' and (
    jsonb_typeof(p_data->'resultType') is distinct from 'string' or
    p_data->>'resultType' not in ('Einzel', 'Team', 'Super-Team') or
    not exists (select 1 from public.tour_records where id = p_target and data->>'format' = 'Sonstiges')
  ) then raise exception 'Ungültige Ergebnisart für diesen Wettbewerb.'; end if;
  if p_scope = 'event' and p_data ? 'rankingMode' and (
    jsonb_typeof(p_data->'rankingMode') is distinct from 'string' or
    p_data->>'rankingMode' not in ('standard', 'knockout')
  ) then raise exception 'Ungültiger Wettbewerbsmodus.'; end if;
  if p_scope = 'event' and p_data->>'rankingMode' = 'knockout' and
    not exists (select 1 from public.tour_records where id = p_target and data->>'format' = 'Einzel')
  then raise exception 'K.-o.-Wertung ist nur für Einzelwettbewerbe zulässig.'; end if;
  if p_id is null then
    insert into public.msc_rules(season_id, scope, target_id, data)
      values (p_season, p_scope, p_target, p_data) returning id into new_id;
  else
    update public.msc_rules set data = p_data, revision = revision + 1 where id = p_id returning id into new_id;
  end if;
  return jsonb_build_object('id', new_id);
end $$;

create or replace function public.msc_manage_jump(
  p_id uuid, p_revision integer, p_season text, p_event uuid, p_athlete uuid,
  p_team uuid, p_round integer, p_data jsonb, p_delete boolean default false
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, app_private as $$
declare old_jump public.msc_jumps%rowtype; new_id uuid; event_format text; result_type text;
  ranking_mode text; mark jsonb;
begin
  if auth.uid() is null or not exists (select 1 from app_private.admins where user_id = auth.uid()) then
    raise exception 'Keine Berechtigung zur Bearbeitung.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(615982017);
  if p_delete is null then raise exception 'Ungültige Operation.'; end if;
  if p_id is not null then
    select * into old_jump from public.msc_jumps where id = p_id;
    if not found or old_jump.revision is distinct from p_revision or old_jump.season_id <> p_season then
      raise exception 'Sprung wurde zwischenzeitlich geändert oder gelöscht.';
    end if;
  elsif p_revision is not null or p_delete then raise exception 'Ungültige Revision.'; end if;
  if exists (select 1 from public.msc_rules where season_id = p_season and scope = 'event'
      and target_id in (p_event, old_jump.event_id) and data->'final' = 'true'::jsonb) then
    raise exception 'Wettbewerb ist endgültig. Vor Änderungen zuerst wieder öffnen.';
  end if;
  if p_delete then
    delete from public.msc_jumps where id = p_id;
    return jsonb_build_object('ok', true);
  end if;
  select e.data->>'format', case when e.data->>'format' = 'Sonstiges'
      then coalesce(r.data->>'resultType', 'Einzel') else e.data->>'format' end,
    coalesce(r.data->>'rankingMode', 'standard')
    into event_format, result_type, ranking_mode
    from public.tour_records e left join public.msc_rules r
      on r.season_id = p_season and r.scope = 'event' and r.target_id = e.id
    where e.id = p_event and e.kind = 'events' and e.season_id = p_season;
  if event_format = 'Sonstiges' and result_type = 'Sonstiges' then result_type := 'Einzel'; end if;
  if not found or not exists (
    select 1 from public.tour_records where id = p_athlete and kind = 'athletes' and season_id = p_season
  ) then raise exception 'Wettbewerb oder Athlet gehört nicht zur Saison.'; end if;
  if p_team is not null and not exists (
    select 1 from public.tour_records where id = p_team and kind = 'teams' and season_id = p_season
  ) then raise exception 'Team gehört nicht zur Saison.'; end if;
  if result_type in ('Team', 'Super-Team') and p_team is null then raise exception 'Team ist erforderlich.'; end if;
  if p_round is null or p_round not between 0 and 20 then raise exception 'Ungültiger Durchgang.'; end if;
  if p_round = 0 and result_type in ('Team', 'Super-Team') then
    raise exception 'Team- und Super-Team-Wettbewerbe haben keine Qualifikation.';
  end if;
  if ranking_mode = 'knockout' and (event_format <> 'Einzel' or result_type <> 'Einzel') then
    raise exception 'K.-o.-Wettbewerbe müssen Einzelwettbewerbe sein.';
  end if;
  if exists (select 1 from public.msc_jumps
      where event_id = p_event and athlete_id = p_athlete and id is distinct from p_id
        and team_id is distinct from p_team) then
    raise exception 'Der Athlet ist in diesem Wettbewerb bereits einem anderen Team zugeordnet.';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or
    (select array_agg(k order by k) from jsonb_object_keys(p_data) as k)
      is distinct from array['distance','gate','marks','mode','points','wind']::text[] or
    jsonb_typeof(p_data->'mode') is distinct from 'string' or
    p_data->>'mode' not in ('manual', 'components') then raise exception 'Ungültige Sprungdaten.'; end if;
  if p_data->>'mode' = 'manual' then
    if jsonb_typeof(p_data->'points') is distinct from 'number' then raise exception 'Sprungpunktzahl fehlt.'; end if;
  else
    if jsonb_typeof(p_data->'distance') is distinct from 'number'
      or (p_data->>'distance')::numeric < 0
      or jsonb_typeof(p_data->'wind') is distinct from 'number'
      or jsonb_typeof(p_data->'gate') is distinct from 'number'
      or jsonb_typeof(p_data->'marks') is distinct from 'array' then
      raise exception 'Weite, Haltung und Kompensation sind erforderlich.';
    end if;
    if jsonb_array_length(p_data->'marks') <> 5 then raise exception 'Fünf Haltungsnoten sind erforderlich.'; end if;
    for mark in select value from jsonb_array_elements(p_data->'marks') loop
      if jsonb_typeof(mark) is distinct from 'number' then raise exception 'Ungültige Haltungsnote.'; end if;
      if (mark #>> '{}')::numeric not between 0 and 20 or mod((mark #>> '{}')::numeric * 2, 1) <> 0 then
        raise exception 'Ungültige Haltungsnote.';
      end if;
    end loop;
  end if;
  if p_data->'distance' <> 'null'::jsonb and jsonb_typeof(p_data->'distance') is distinct from 'number' then
    raise exception 'Ungültige Weite.';
  end if;
  if jsonb_typeof(p_data->'distance') = 'number' and (p_data->>'distance')::numeric not between 0 and 1000 then
    raise exception 'Ungültige Weite.';
  end if;
  if jsonb_typeof(p_data->'points') = 'number' and abs((p_data->>'points')::numeric) > 1000000 then
    raise exception 'Ungültige Sprungpunktzahl.';
  end if;
  if length(p_data::text) > 4000 then raise exception 'Sprungdaten sind zu lang.'; end if;
  if p_id is null then
    insert into public.msc_jumps(season_id, event_id, athlete_id, team_id, round_number, data)
      values (p_season, p_event, p_athlete, p_team, p_round, p_data) returning id into new_id;
  else
    update public.msc_jumps set event_id = p_event, athlete_id = p_athlete, team_id = p_team,
      round_number = p_round, data = p_data, revision = revision + 1 where id = p_id returning id into new_id;
  end if;
  return jsonb_build_object('id', new_id);
end $$;

revoke all on function public.msc_manage_season(text, text, integer) from public, anon;
revoke all on function public.msc_manage_record(text, uuid, integer, jsonb, boolean, text) from public, anon;
revoke all on function public.msc_manage_rule(uuid, integer, text, text, uuid, jsonb, boolean) from public, anon;
revoke all on function public.msc_manage_jump(uuid, integer, text, uuid, uuid, uuid, integer, jsonb, boolean) from public, anon;
revoke all on function public.msc_bulk_nominate(text, text, uuid, uuid[]) from public, anon;
grant execute on function public.msc_manage_season(text, text, integer) to authenticated;
grant execute on function public.msc_manage_record(text, uuid, integer, jsonb, boolean, text) to authenticated;
grant execute on function public.msc_manage_rule(uuid, integer, text, text, uuid, jsonb, boolean) to authenticated;
grant execute on function public.msc_manage_jump(uuid, integer, text, uuid, uuid, uuid, integer, jsonb, boolean) to authenticated;
grant execute on function public.msc_bulk_nominate(text, text, uuid, uuid[]) to authenticated;
-- Old clients cannot create or modify records without a season after migration.
revoke execute on function public.manage_tour_record(text, uuid, integer, jsonb, boolean) from authenticated;

insert into public.msc_rules(season_id, scope, target_id, data)
values ('2026/27', 'season', null,
  '{"worldCup":[100,80,60,50,45,40,36,32,29,26,24,22,20,18,16,15,14,13,12,11,10,9,8,7,6,5,4,3,2,1],
    "team":[400,350,300,250,200,150,100,50],
    "superTeam":[200,160,120,100,80,70,60,50,40,30,20,10]}'::jsonb)
on conflict (season_id, scope, target_id) do nothing;

insert into public.msc_rules(season_id, scope, target_id, data)
select '2026/27', 'event', e.id, jsonb_strip_nulls(jsonb_build_object(
  'finalissimo', case when e.data->>'name' like '__. Finalissimo%' then true
    when e.data->>'name' ~ '^[0-9][0-9]\. (Kaiser-Maximus-Eröffnungstage|Mädzn Tour|SeaBar-Trilogie|MicroJump|Large Hill Classic|Pünki Seven|Rexerschul-Doppel) – ' then false
    else null end,
  'hillType', case
    when e.data->>'hill' like '%Purpstriker%' or e.data->>'hill' like '%Zahl Gut!%' then 'normal'
    when (substring(e.data->>'hill' from 'HS ([0-9]+)'))::integer >= 185 then 'flying'
    when (substring(e.data->>'hill' from 'HS ([0-9]+)'))::integer between 110 and 184 then 'large'
    when (substring(e.data->>'hill' from 'HS ([0-9]+)'))::integer between 85 and 109 then 'normal'
    else null end,
  'block', substring(e.data->>'name' from '^[0-9][0-9]\. ([^–]+) – '),
  'rankingMode', case when t.data->>'name' = 'Mädzn Tour – Forever Fly 2026/27'
    and e.data->>'format' = 'Einzel' then 'knockout' else null end,
  'multiplier', case when e.data->>'name' like '28. Finalissimo%' then 2 else null end,
  'winnerBonus', case when e.data->>'name' like '29. Finalissimo%' then 20 else null end
))
from public.tour_records e
left join public.tour_records t on t.id::text = e.data->>'tour' and t.kind = 'tours'
where e.season_id = '2026/27' and e.kind = 'events'
on conflict (season_id, scope, target_id) do nothing;

insert into public.msc_rules(season_id, scope, target_id, data)
select '2026/27', 'tour', t.id,
  case
    when t.data->>'name' = 'Mädzn Tour – Forever Fly 2026/27' then
      jsonb_build_object('individualMode','rank','teamMode','split','teamOverall',false,'nominationMode','automatic',
        'bonusTable',jsonb_build_array(40,32,26,22,18,15,12,9,6,3),
        'momentum',jsonb_build_object('points',15,'event', (
          select id from public.tour_records e where e.kind = 'events' and e.season_id = '2026/27'
            and e.data->>'name' like '10. Mädzn Tour%' limit 1
        )))
    when t.data->>'name' = 'MicroJump Series 2026/27' then
      '{"individualMode":"rank","teamMode":"none","teamOverall":true,"teamSeries":true,"nominationMode":"manual",
        "bonusTable":[25,20,15,12,10,8,6,4,2,1],"mastery":{"rank":10,"points":20}}'::jsonb
    else
      '{"individualMode":"rank","teamMode":"split","teamOverall":true,"nominationMode":"manual",
        "bonusTable":[30,24,18,15,12,10,8,6,4,2],"power":{"points":18,"series":true,"worldCup":true}}'::jsonb
  end
from public.tour_records t
where t.season_id = '2026/27' and t.kind = 'tours' and t.data->>'name' in
  ('Mädzn Tour – Forever Fly 2026/27', 'MicroJump Series 2026/27', 'Pünki Seven 2026/27')
on conflict (season_id, scope, target_id) do nothing;

commit;
