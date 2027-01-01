-- Install after live_schema.sql. Existing records and rules remain unchanged.
begin;

create or replace function public.msc_manage_record_with_worldcup(
  p_kind text, p_id uuid, p_revision integer, p_data jsonb, p_delete boolean,
  p_season text, p_world_cup boolean, p_rule_revision integer
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, app_private as $$
declare
  result jsonb;
  target uuid;
  rule_scope text;
  existing public.msc_rules%rowtype;
begin
  if auth.uid() is null or not exists (select 1 from app_private.admins where user_id = auth.uid()) then
    raise exception 'Keine Berechtigung zur Bearbeitung.' using errcode = '42501';
  end if;
  if p_kind not in ('events', 'tours') or p_delete is null or
     (not p_delete and p_world_cup is null) or (p_delete and p_id is null) then
    raise exception 'Ungültige Weltcup-Einstellung.';
  end if;
  rule_scope := case p_kind when 'events' then 'event' else 'tour' end;
  perform pg_advisory_xact_lock(615982017);
  if p_id is not null then
    select * into existing from public.msc_rules
      where season_id = p_season and scope = rule_scope and target_id = p_id;
  end if;
  if existing.revision is distinct from p_rule_revision then
    raise exception 'Die Regeln wurden zwischenzeitlich geändert. Bitte neu laden.';
  end if;
  if existing.data ? 'worldCup' and jsonb_typeof(existing.data->'worldCup') is distinct from 'boolean' then
    raise exception 'Ungültige gespeicherte Weltcup-Einstellung.';
  end if;
  if p_delete then
    if existing.id is not null then
      perform public.msc_manage_rule(existing.id, existing.revision, p_season, rule_scope, p_id, null, true);
    end if;
    return public.msc_manage_record(p_kind, p_id, p_revision, null, true, p_season);
  end if;
  result := public.msc_manage_record(p_kind, p_id, p_revision, p_data, false, p_season);
  target := (result->>'id')::uuid;
  if coalesce((existing.data->>'worldCup')::boolean, true) is distinct from p_world_cup then
    perform public.msc_manage_rule(existing.id, existing.revision, p_season, rule_scope, target,
      coalesce(existing.data, '{}'::jsonb) || jsonb_build_object('worldCup', p_world_cup), false);
  end if;
  return result;
end $$;

revoke all on function public.msc_manage_record_with_worldcup(text, uuid, integer, jsonb, boolean, text, boolean, integer) from public, anon;
grant execute on function public.msc_manage_record_with_worldcup(text, uuid, integer, jsonb, boolean, text, boolean, integer) to authenticated;

commit;
