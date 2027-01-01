-- Run after live_schema.sql. Existing data and permissions are preserved.
begin;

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

create or replace function public.msc_finalize_event(
  p_id uuid, p_revision integer, p_season text, p_target uuid, p_data jsonb, p_expected jsonb
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, app_private as $$
declare actual jsonb;
begin
  if auth.uid() is null or not exists (select 1 from app_private.admins where user_id = auth.uid()) then
    raise exception 'Keine Berechtigung zur Bearbeitung.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(615982017);
  select jsonb_build_object(
    'records', coalesce((select jsonb_agg(jsonb_build_array(id::text, revision) order by id::text)
      from public.tour_records where season_id = p_season), '[]'::jsonb),
    'rules', coalesce((select jsonb_agg(jsonb_build_array(id::text, revision) order by id::text)
      from public.msc_rules where season_id = p_season), '[]'::jsonb),
    'jumps', coalesce((select jsonb_agg(jsonb_build_array(id::text, revision) order by id::text)
      from public.msc_jumps where season_id = p_season), '[]'::jsonb)
  ) into actual;
  if actual is distinct from p_expected then
    raise exception 'Saisondaten wurden zwischenzeitlich geändert. Abschlussprüfung bitte wiederholen.';
  end if;
  if p_data->'final' is distinct from 'true'::jsonb then raise exception 'Ungültiger Abschluss.'; end if;
  return public.msc_manage_rule(p_id, p_revision, p_season, 'event', p_target, p_data, false);
end $$;
revoke all on function public.msc_finalize_event(uuid, integer, text, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.msc_finalize_event(uuid, integer, text, uuid, jsonb, jsonb) to authenticated;

create or replace function app_private.msc_team_limit(p_type text)
returns integer language sql immutable set search_path = pg_catalog as $$
  select case p_type when 'Team' then 4 when 'Super-Team' then 2 else null end
$$;

create or replace function app_private.msc_check_lineup(p_event uuid, p_limit integer)
returns void language plpgsql security definer set search_path = pg_catalog, public, app_private as $$
begin
  if p_limit is null then return; end if;
  if exists (select 1 from public.tour_records n where n.kind = 'nominations'
      and n.data->>'target' = 'event' and n.data->>'event' = p_event::text
      and coalesce(n.data->>'team', '') = '') then
    raise exception 'Für jede Mannschaftsmeldung muss ein Team angegeben sein.';
  end if;
  if exists (select 1 from public.tour_records n where n.kind = 'nominations'
      and n.data->>'target' = 'event' and n.data->>'event' = p_event::text
      group by n.data->>'team' having count(*) > p_limit) then
    raise exception 'Ein Team hat mehr als % Athleten für diesen Wettbewerb gemeldet.', p_limit;
  end if;
  if exists (select 1 from public.msc_jumps j where j.event_id = p_event
      group by j.team_id having j.team_id is null or count(distinct j.athlete_id) > p_limit) then
    raise exception 'Bestehende Sprünge überschreiten die Teamgröße von % Athleten.', p_limit;
  end if;
end $$;

create or replace function app_private.msc_guard_nominations()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, app_private as $$
declare target uuid; event_type text; limit_count integer; existing integer;
begin
  if new.kind = 'events' and tg_op = 'UPDATE' and new.data->>'format' is distinct from old.data->>'format' then
    perform pg_advisory_xact_lock(615982017);
    if new.data->>'format' <> 'Einzel' and exists (select 1 from public.msc_rules r
        where r.scope = 'event' and r.target_id = new.id and r.data->>'rankingMode' = 'knockout') then
      raise exception 'Zuerst den K.-o.-Modus ausschalten, bevor das Wettbewerbsformat geändert wird.';
    end if;
    select case when new.data->>'format' = 'Sonstiges' then coalesce(r.data->>'resultType', 'Einzel')
      else new.data->>'format' end into event_type
      from (select 1) x left join public.msc_rules r on r.scope = 'event' and r.target_id = new.id;
    perform app_private.msc_check_lineup(new.id, app_private.msc_team_limit(event_type));
  end if;
  if new.kind <> 'nominations' or new.data->>'target' <> 'event' then return new; end if;
  if tg_op = 'UPDATE' and old.kind = 'nominations' and old.data->>'target' = 'event'
    and old.data->>'event' = new.data->>'event' and old.data->>'team' = new.data->>'team'
    and old.data->>'athlete' = new.data->>'athlete' then return new; end if;
  perform pg_advisory_xact_lock(615982017);
  select e.id, case when e.data->>'format' = 'Sonstiges' then coalesce(r.data->>'resultType', 'Einzel')
      else e.data->>'format' end into target, event_type
    from public.tour_records e left join public.msc_rules r on r.scope = 'event' and r.target_id = e.id
    where e.id::text = new.data->>'event' and e.kind = 'events';
  limit_count := app_private.msc_team_limit(event_type);
  if limit_count is null then return new; end if;
  if coalesce(new.data->>'team', '') = '' then raise exception 'Für eine Mannschaftsmeldung muss ein Team angegeben sein.'; end if;
  select count(*) into existing from public.tour_records n where n.kind = 'nominations'
    and n.data->>'target' = 'event' and n.data->>'event' = target::text
    and n.data->>'team' = new.data->>'team' and n.id is distinct from new.id;
  if existing >= limit_count then raise exception 'Ein Team darf höchstens % Athleten für diesen Wettbewerb nominieren.', limit_count; end if;
  return new;
end $$;
drop trigger if exists msc_guard_nominations on public.tour_records;
create trigger msc_guard_nominations before insert or update on public.tour_records
for each row execute function app_private.msc_guard_nominations();

create or replace function app_private.msc_guard_result_type()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, app_private as $$
declare event_format text; old_type text; new_type text;
begin
  if new.scope <> 'event' then return new; end if;
  select data->>'format' into event_format from public.tour_records where id = new.target_id and kind = 'events';
  if event_format <> 'Sonstiges' then return new; end if;
  old_type := case when tg_op = 'UPDATE' then coalesce(old.data->>'resultType', 'Einzel') else 'Einzel' end;
  new_type := coalesce(new.data->>'resultType', 'Einzel');
  if old_type is distinct from new_type then
    perform pg_advisory_xact_lock(615982017);
    perform app_private.msc_check_lineup(new.target_id, app_private.msc_team_limit(new_type));
  end if;
  return new;
end $$;
drop trigger if exists msc_guard_result_type on public.msc_rules;
create trigger msc_guard_result_type before insert or update on public.msc_rules
for each row execute function app_private.msc_guard_result_type();

create or replace function app_private.msc_guard_team_jumps()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, app_private as $$
declare event_type text; limit_count integer; existing integer;
begin
  perform pg_advisory_xact_lock(615982017);
  select case when e.data->>'format' = 'Sonstiges' then coalesce(r.data->>'resultType', 'Einzel')
    else e.data->>'format' end into event_type
    from public.tour_records e left join public.msc_rules r on r.scope = 'event' and r.target_id = e.id
    where e.id = new.event_id and e.kind = 'events';
  limit_count := app_private.msc_team_limit(event_type);
  if limit_count is null then return new; end if;
  if new.team_id is null then raise exception 'Für einen Teamsprung muss ein Team angegeben sein.'; end if;
  select count(distinct j.athlete_id) into existing from public.msc_jumps j
    where j.event_id = new.event_id and j.team_id = new.team_id and j.athlete_id <> new.athlete_id
      and j.id is distinct from new.id;
  if existing >= limit_count then raise exception 'Ein Team darf höchstens % Athleten in diesem Wettbewerb einsetzen.', limit_count; end if;
  return new;
end $$;
drop trigger if exists msc_guard_team_jumps on public.msc_jumps;
create trigger msc_guard_team_jumps before insert or update of event_id, athlete_id, team_id on public.msc_jumps
for each row execute function app_private.msc_guard_team_jumps();

revoke all on function app_private.msc_team_limit(text) from public, anon, authenticated;
revoke all on function app_private.msc_check_lineup(uuid, integer) from public, anon, authenticated;
revoke all on function app_private.msc_guard_nominations() from public, anon, authenticated;
revoke all on function app_private.msc_guard_result_type() from public, anon, authenticated;
revoke all on function app_private.msc_guard_team_jumps() from public, anon, authenticated;

commit;
