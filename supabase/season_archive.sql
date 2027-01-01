-- Install after competition_updates.sql. Existing seasons and records remain unchanged.
begin;

alter table public.msc_seasons add column if not exists archived_at timestamptz;
alter table public.msc_seasons add column if not exists archive_report jsonb;

create or replace function app_private.msc_guard_archived_season()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public as $$
begin
  if (tg_op <> 'INSERT' and exists (
      select 1 from public.msc_seasons where id = old.season_id and archived_at is not null
    )) or (tg_op <> 'DELETE' and exists (
      select 1 from public.msc_seasons where id = new.season_id and archived_at is not null
    )) then
    raise exception 'Saison ist archiviert. Zum Bearbeiten zuerst wieder öffnen.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists msc_guard_archived_season on public.tour_records;
create trigger msc_guard_archived_season before insert or update or delete on public.tour_records
for each row execute function app_private.msc_guard_archived_season();
drop trigger if exists msc_guard_archived_season on public.msc_jumps;
create trigger msc_guard_archived_season before insert or update or delete on public.msc_jumps
for each row execute function app_private.msc_guard_archived_season();
drop trigger if exists msc_guard_archived_season on public.msc_rules;
create trigger msc_guard_archived_season before insert or update or delete on public.msc_rules
for each row execute function app_private.msc_guard_archived_season();

create or replace function public.msc_public_season_snapshot(p_season text, p_event uuid default null)
returns jsonb language sql stable
set search_path = pg_catalog, public as $$
  select public.msc_public_live(p_season, p_event) ||
    jsonb_build_object('archived_at', s.archived_at, 'archive_report', s.archive_report)
  from public.msc_seasons s where s.id = p_season
$$;
revoke all on function public.msc_public_season_snapshot(text, uuid) from public;
grant execute on function public.msc_public_season_snapshot(text, uuid) to anon, authenticated;

create or replace function app_private.msc_normalized_snapshot(p_snapshot jsonb)
returns jsonb language sql immutable
set search_path = pg_catalog as $$
  select jsonb_object_agg(key, case when jsonb_typeof(value) = 'array'
    then (select coalesce(jsonb_agg(item order by item::text), '[]'::jsonb) from jsonb_array_elements(value) item)
    else value end)
  from jsonb_each(p_snapshot) where key <> 'updated_at'
$$;

create or replace function public.msc_archive_season(
  p_id text, p_revision integer, p_archive boolean, p_snapshot jsonb, p_report jsonb
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, app_private as $$
declare s public.msc_seasons%rowtype;
begin
  if auth.uid() is null or not exists (select 1 from app_private.admins where user_id = auth.uid()) then
    raise exception 'Keine Berechtigung zur Bearbeitung.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(615982017);
  select * into s from public.msc_seasons where id = p_id;
  if not found or p_revision is distinct from s.revision then
    raise exception 'Saison wurde zwischenzeitlich geändert. Bitte neu laden.';
  end if;
  if p_archive is null or p_archive = (s.archived_at is not null) then
    raise exception 'Der Saisonstatus wurde bereits geändert. Bitte neu laden.';
  end if;
  if p_archive then
    if exists (select 1 from public.msc_jumps j
      left join public.msc_rules r on r.season_id = j.season_id and r.scope = 'event' and r.target_id = j.event_id
      where j.season_id = p_id and r.data->'final' is distinct from 'true'::jsonb) then
      raise exception 'Wettbewerbe mit Sprüngen müssen vor der Archivierung endgültig abgeschlossen werden.';
    end if;
    if p_snapshot is null or app_private.msc_normalized_snapshot(p_snapshot) is distinct from
      app_private.msc_normalized_snapshot(public.msc_public_live(p_id, null)) then
      raise exception 'Saisondaten wurden zwischenzeitlich geändert. Bitte erneut archivieren.';
    end if;
    if jsonb_typeof(p_report) is distinct from 'object' or p_report->>'version' is distinct from '1'
      or jsonb_typeof(p_report->'competitions') is distinct from 'object'
      or jsonb_typeof(p_report->'historical') is distinct from 'array'
      or jsonb_typeof(p_report->'manualResults') is distinct from 'array'
      or jsonb_typeof(p_report->'warnings') is distinct from 'array'
      or length(p_report::text) > 10000000 then
      raise exception 'Ungültiger Archivstand.';
    end if;
    update public.msc_seasons set archived_at = now(), archive_report = p_report, revision = revision + 1 where id = p_id;
  else
    update public.msc_seasons set archived_at = null, archive_report = null, revision = revision + 1 where id = p_id;
  end if;
  return jsonb_build_object('id', p_id, 'archived', p_archive);
end $$;

create or replace function public.msc_create_season(p_id text, p_name text, p_source text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, app_private as $$
declare rec public.tour_records%rowtype; rule public.msc_rules%rowtype; team_map jsonb := '{}'::jsonb; new_id uuid; team text;
begin
  if auth.uid() is null or not exists (select 1 from app_private.admins where user_id = auth.uid()) then
    raise exception 'Keine Berechtigung zur Bearbeitung.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(615982017);
  if p_source is not null and not exists (select 1 from public.msc_seasons where id = p_source) then
    raise exception 'Quellsaison existiert nicht.';
  end if;
  perform public.msc_manage_season(p_id, p_name, null);
  if p_source is not null then
    for rec in select * from public.tour_records where season_id = p_source and kind = 'teams' order by id loop
      new_id := (public.msc_manage_record('teams', null, null, rec.data, false, p_id)->>'id')::uuid;
      team_map := team_map || jsonb_build_object(rec.id::text, new_id::text);
    end loop;
    for rec in select * from public.tour_records where season_id = p_source and kind = 'athletes' order by id loop
      team := rec.data->>'team';
      if team <> '' and not team_map ? team then raise exception 'Team eines Athleten fehlt in der Quellsaison.'; end if;
      perform public.msc_manage_record('athletes', null, null,
        jsonb_set(rec.data, '{team}', to_jsonb(case when team = '' then '' else team_map->>team end)), false, p_id);
    end loop;
    select * into rule from public.msc_rules where season_id = p_source and scope = 'season';
    if found then perform public.msc_manage_rule(null, null, p_id, 'season', null, rule.data, false); end if;
  end if;
  return jsonb_build_object('id', p_id);
end $$;

revoke all on function public.msc_archive_season(text, integer, boolean, jsonb, jsonb) from public, anon;
revoke all on function public.msc_create_season(text, text, text) from public, anon;
grant execute on function public.msc_archive_season(text, integer, boolean, jsonb, jsonb) to authenticated;
grant execute on function public.msc_create_season(text, text, text) to authenticated;

commit;
