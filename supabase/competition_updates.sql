-- Apply after workflow_schema.sql. Existing nominations are preserved.
begin;

select pg_advisory_xact_lock(615982017);

update public.msc_rules r
set data = r.data || '{"maedznNominationLimit":4,"maedznWildcardLimit":2}'::jsonb,
    revision = r.revision + 1
from public.tour_records t
where r.scope = 'tour' and r.target_id = t.id and t.kind = 'tours'
  and t.season_id = '2026/27' and t.data->>'name' = 'Mädzn Tour – Forever Fly 2026/27'
  and (r.data->'maedznNominationLimit' is distinct from '4'::jsonb
       or r.data->'maedznWildcardLimit' is distinct from '2'::jsonb);

create or replace function app_private.msc_check_maedzn_nominations(p_tour uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, app_private as $$
declare cfg jsonb; current_event uuid; team_limit integer; wildcard_limit integer; counts record;
begin
  select data into cfg from public.msc_rules where scope = 'tour' and target_id = p_tour;
  if cfg is null or not (cfg ? 'maedznNominationLimit') then return; end if;
  team_limit := (cfg->>'maedznNominationLimit')::integer;
  wildcard_limit := (cfg->>'maedznWildcardLimit')::integer;
  if team_limit is distinct from 4 or wildcard_limit is distinct from 2 then
    raise exception 'Ungültige Mädzn-Meldegrenzen.';
  end if;
  if exists (
    select 1 from public.tour_records w
    join public.tour_records e on e.kind = 'events' and e.data->>'tour' = p_tour::text
    join public.tour_records n on n.kind = 'nominations' and n.data->>'target' = 'event'
      and n.data->>'event' = e.id::text and n.data->>'athlete' = w.data->>'athlete'
    where w.kind = 'nominations' and w.data->>'target' = 'tour' and w.data->>'tour' = p_tour::text
      and coalesce(w.data->>'note', '') ~* '(^|[^a-zA-Z0-9_])wildcard([^a-zA-Z0-9_]|$)'
  ) then raise exception 'Ein Wildcard-Springer darf nicht zusätzlich für einen Mädzn-Wettbewerb nominiert werden.'; end if;
  if exists (
    select 1 from public.tour_records w
    join public.tour_records e on e.kind = 'events' and e.data->>'tour' = p_tour::text
    left join public.msc_rules r on r.scope = 'event' and r.target_id = e.id
    join public.msc_jumps j on j.event_id = e.id and j.athlete_id::text = w.data->>'athlete'
    where w.kind = 'nominations' and w.data->>'target' = 'tour' and w.data->>'tour' = p_tour::text
      and coalesce(w.data->>'note', '') ~* '(^|[^a-zA-Z0-9_])wildcard([^a-zA-Z0-9_]|$)'
      and (case when e.data->>'format' = 'Sonstiges' then coalesce(r.data->>'resultType', 'Einzel')
        else e.data->>'format' end) in ('Team', 'Super-Team')
  ) then raise exception 'Wildcard-Springer dürfen bei Mädzn nicht im Team oder Super-Team starten.'; end if;
  for current_event in
    select null::uuid
    union all
    select e.id from public.tour_records e
    where e.kind = 'events' and e.data->>'tour' = p_tour::text and e.data->>'format' = 'Einzel'
  loop
    with candidates as (
      select n.data, n.id,
        n.data->>'target' = 'event' as direct,
        coalesce(n.data->>'note', '') ~* '(^|[^a-zA-Z0-9_])wildcard([^a-zA-Z0-9_]|$)' as wildcard
      from public.tour_records n
      where n.kind = 'nominations' and (
        (n.data->>'target' = 'tour' and n.data->>'tour' = p_tour::text
          and (current_event is null or cfg->>'nominationMode' = 'automatic'))
        or (current_event is not null and n.data->>'target' = 'event'
          and n.data->>'event' = current_event::text)
      )
    ), effective as (
      select distinct on (data->>'athlete') data, wildcard
      from candidates order by data->>'athlete', direct desc, id
    )
    select count(*) filter (where wildcard) as wildcards,
      count(*) filter (where not wildcard and coalesce(data->>'team', '') = '') as missing_team,
      exists (select 1 from effective where not wildcard
        group by data->>'team' having count(*) > team_limit) as too_many
    into counts from effective;
    if counts.missing_team > 0 then raise exception 'Reguläre Mädzn-Meldungen benötigen ein Team.'; end if;
    if counts.too_many then raise exception 'Ein Team darf höchstens vier reguläre Springer für die Mädzn-Tour melden.'; end if;
    if counts.wildcards > wildcard_limit then raise exception 'Für die Mädzn-Tour sind höchstens zwei Wildcards erlaubt.'; end if;
  end loop;
end $$;

create or replace function app_private.msc_guard_maedzn_nominations()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, app_private as $$
declare target_tour uuid;
begin
  if tg_table_name = 'msc_rules' then
    if new.scope = 'tour' then
      perform app_private.msc_check_maedzn_nominations(new.target_id);
    elsif new.scope = 'event' then
      select nullif(e.data->>'tour', '')::uuid into target_tour from public.tour_records e
      where e.id = new.target_id and e.kind = 'events';
      if target_tour is not null then perform app_private.msc_check_maedzn_nominations(target_tour); end if;
    end if;
    return new;
  end if;
  if new.kind = 'events' then
    target_tour := nullif(new.data->>'tour', '')::uuid;
  elsif new.kind = 'nominations' and new.data->>'target' = 'tour' then
    target_tour := nullif(new.data->>'tour', '')::uuid;
  elsif new.kind = 'nominations' and new.data->>'target' = 'event' then
    select nullif(e.data->>'tour', '')::uuid into target_tour from public.tour_records e
    where e.kind = 'events' and e.id::text = new.data->>'event';
  else
    return new;
  end if;
  perform pg_advisory_xact_lock(615982017);
  if target_tour is not null and exists (select 1 from public.msc_rules
      where scope = 'tour' and target_id = target_tour and data ? 'maedznNominationLimit') then
    if new.kind = 'nominations' and coalesce(new.data->>'note', '') ~* '(^|[^a-zA-Z0-9_])wildcard([^a-zA-Z0-9_]|$)' then
      if new.data->>'target' <> 'tour' then raise exception 'Mädzn-Wildcards werden für die gesamte Tour vergeben.'; end if;
      if tg_op = 'UPDATE' and coalesce(old.data->>'note', '') !~* '(^|[^a-zA-Z0-9_])wildcard([^a-zA-Z0-9_]|$)' then
        raise exception 'Eine Wildcard kann nur an einen noch nicht nominierten Springer vergeben werden.';
      end if;
    end if;
  end if;
  if target_tour is not null then perform app_private.msc_check_maedzn_nominations(target_tour); end if;
  return new;
end $$;

create or replace function app_private.msc_guard_maedzn_wildcard_jump()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, app_private as $$
declare target_tour uuid; event_type text;
begin
  perform pg_advisory_xact_lock(615982017);
  select nullif(e.data->>'tour', '')::uuid,
    case when e.data->>'format' = 'Sonstiges' then coalesce(r.data->>'resultType', 'Einzel') else e.data->>'format' end
  into target_tour, event_type from public.tour_records e
    left join public.msc_rules r on r.scope = 'event' and r.target_id = e.id
    where e.id = new.event_id and e.kind = 'events';
  if event_type in ('Team', 'Super-Team') and exists (
    select 1 from public.tour_records w join public.msc_rules tr
      on tr.scope = 'tour' and tr.target_id = target_tour and tr.data ? 'maedznNominationLimit'
    where w.kind = 'nominations' and w.data->>'target' = 'tour' and w.data->>'tour' = target_tour::text
      and w.data->>'athlete' = new.athlete_id::text
      and coalesce(w.data->>'note', '') ~* '(^|[^a-zA-Z0-9_])wildcard([^a-zA-Z0-9_]|$)'
  ) then raise exception 'Wildcard-Springer dürfen bei Mädzn nicht im Team oder Super-Team starten.'; end if;
  return new;
end $$;

create or replace function app_private.msc_preserve_maedzn_limits()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, app_private as $$
begin
  if old.scope = 'tour' and old.data ? 'maedznNominationLimit' and
    (tg_op = 'DELETE' or new.scope <> 'tour' or new.target_id is distinct from old.target_id
      or new.data->'maedznNominationLimit' is distinct from '4'::jsonb
      or new.data->'maedznWildcardLimit' is distinct from '2'::jsonb) then
    raise exception 'Die Mädzn-Meldegrenzen dürfen nicht entfernt werden.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

drop trigger if exists msc_guard_maedzn_nominations on public.tour_records;
create trigger msc_guard_maedzn_nominations after insert or update on public.tour_records
for each row execute function app_private.msc_guard_maedzn_nominations();
drop trigger if exists msc_guard_maedzn_rules on public.msc_rules;
create trigger msc_guard_maedzn_rules after insert or update on public.msc_rules
for each row execute function app_private.msc_guard_maedzn_nominations();
drop trigger if exists msc_guard_maedzn_wildcard_jump on public.msc_jumps;
create trigger msc_guard_maedzn_wildcard_jump before insert or update of event_id, athlete_id on public.msc_jumps
for each row execute function app_private.msc_guard_maedzn_wildcard_jump();
drop trigger if exists msc_preserve_maedzn_limits on public.msc_rules;
create trigger msc_preserve_maedzn_limits before update or delete on public.msc_rules
for each row execute function app_private.msc_preserve_maedzn_limits();

revoke all on function app_private.msc_check_maedzn_nominations(uuid) from public, anon, authenticated;
revoke all on function app_private.msc_guard_maedzn_nominations() from public, anon, authenticated;
revoke all on function app_private.msc_guard_maedzn_wildcard_jump() from public, anon, authenticated;
revoke all on function app_private.msc_preserve_maedzn_limits() from public, anon, authenticated;

create or replace function public.msc_public_live(p_season text, p_event uuid default null)
returns jsonb language plpgsql stable security invoker set search_path = pg_catalog, public as $$
declare event_record public.tour_records%rowtype; event_rule jsonb; tour_rule jsonb; result jsonb;
begin
  if not exists (select 1 from public.msc_seasons where id = p_season) then
    raise exception 'Saison nicht gefunden.' using errcode = '22023';
  end if;
  if p_event is not null then
    select * into event_record from public.tour_records
      where id = p_event and season_id = p_season and kind = 'events';
    if not found then raise exception 'Wettbewerb in dieser Saison nicht gefunden.' using errcode = '22023'; end if;
  end if;
  select data into event_rule from public.msc_rules where scope = 'event' and target_id = p_event;
  select data into tour_rule from public.msc_rules where scope = 'tour'
    and target_id::text = event_record.data->>'tour';
  with candidates as (
    select n.data, n.id, n.data->>'target' = 'event' as direct
    from public.tour_records n
    where n.season_id = p_season and n.kind = 'nominations' and (
      (n.data->>'target' = 'event' and n.data->>'event' = p_event::text) or
      (n.data->>'target' = 'tour' and n.data->>'tour' = event_record.data->>'tour'
        and coalesce(tour_rule->>'nominationMode', 'manual') = 'automatic'
        and event_record.data->>'format' = 'Einzel'))
  ), nominations as (
    select distinct on (data->>'athlete') data from candidates
    order by data->>'athlete', direct desc, id
  )
  select jsonb_build_object(
    'version', 1, 'updated_at', statement_timestamp(), 'season', p_season,
    'event', case when p_event is null then null else jsonb_build_object('id', event_record.id, 'name', event_record.data->>'name',
      'format', event_record.data->>'format', 'hill', event_record.data->>'hill',
      'date', event_record.data->>'date', 'rules', coalesce(event_rule, '{}'::jsonb)) end,
    'records', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'data', r.data))
      from public.tour_records r where r.season_id = p_season
        and r.kind in ('events', 'tours', 'athletes', 'teams', 'nominations', 'standings', 'results')), '[]'::jsonb),
    'rules', coalesce((select jsonb_agg(jsonb_build_object('scope', r.scope, 'target_id', r.target_id, 'data', r.data))
      from public.msc_rules r where r.season_id = p_season), '[]'::jsonb),
    'season_jumps', coalesce((select jsonb_agg(jsonb_build_object('id', j.id, 'revision', j.revision,
      'event_id', j.event_id, 'athlete_id', j.athlete_id, 'team_id', j.team_id,
      'round_number', j.round_number, 'data', j.data))
      from public.msc_jumps j where j.season_id = p_season), '[]'::jsonb),
    'nominations', coalesce((select jsonb_agg(jsonb_build_object(
      'athlete_id', n.data->>'athlete', 'team_id', nullif(n.data->>'team', ''),
      'note', n.data->>'note')) from nominations n), '[]'::jsonb),
    'jumps', coalesce((select jsonb_agg(jsonb_build_object(
      'id', j.id, 'revision', j.revision, 'round', j.round_number,
      'athlete', jsonb_build_object('id', a.id, 'name', a.data->>'name'),
      'team', case when t.id is null then null else jsonb_build_object('id', t.id, 'name', t.data->>'name') end,
      'input', j.data) order by j.round_number, a.data->>'name', j.id)
      from public.msc_jumps j
      join public.tour_records a on a.id = j.athlete_id and a.kind = 'athletes'
      left join public.tour_records t on t.id = j.team_id and t.kind = 'teams'
      where j.season_id = p_season and j.event_id = p_event), '[]'::jsonb)
  ) into result;
  return result;
end $$;
revoke all on function public.msc_public_live(text, uuid) from public;
grant execute on function public.msc_public_live(text, uuid) to anon, authenticated;

commit;
