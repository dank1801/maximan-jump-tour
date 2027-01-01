-- Run once in the SQL editor of the intended Supabase project.
create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated;

create table if not exists app_private.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
revoke all on app_private.admins from public, anon, authenticated;

create table if not exists public.tour_records (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  revision integer not null default 1,
  data jsonb not null
);
alter table public.tour_records enable row level security;
revoke all on public.tour_records from public, anon, authenticated;
grant select on public.tour_records to anon, authenticated;
drop policy if exists "public read" on public.tour_records;
create policy "public read" on public.tour_records for select to anon, authenticated using (true);

create or replace function public.manage_tour_record(
  p_kind text, p_id uuid, p_revision integer, p_data jsonb, p_delete boolean default false
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public, app_private
as $$
declare
  expected text[];
  field text;
  v text;
  ref_kind text;
  rec public.tour_records%rowtype;
  new_id uuid;
begin
  if auth.uid() is null or not exists (select 1 from app_private.admins where user_id = auth.uid()) then
    raise exception 'Keine Berechtigung zur Bearbeitung.' using errcode = '42501';
  end if;
  -- Serialize writes, including reference checks and deletes, to avoid dangling references.
  perform pg_advisory_xact_lock(615982017);
  expected := case p_kind
    when 'teams' then array['name','manager']
    when 'athletes' then array['name','team','roster']
    when 'tours' then array['name','rules']
    when 'events' then array['name','tour','format','hill','date','rules']
    when 'nominations' then array['athlete','team','target','event','tour','order','note']
    when 'results' then array['event','participant','rank','points','note']
    when 'standings' then array['classification','participant','rank','points','note']
    else null end;
  if expected is null then raise exception 'Ungültiger Datensatztyp.'; end if;
  if p_id is not null then
    select * into rec from public.tour_records where id = p_id and kind = p_kind;
    if not found or p_revision is distinct from rec.revision then
      raise exception 'Der Datensatz wurde zwischenzeitlich geändert oder gelöscht. Bitte neu laden.';
    end if;
  elsif p_delete or p_revision is not null then
    raise exception 'Ungültige Revision.';
  end if;

  if p_delete then
    if exists (
      select 1 from public.tour_records r where r.id <> p_id and (
        (p_kind = 'teams' and r.kind in ('athletes','nominations') and r.data->>'team' = p_id::text) or
        (p_kind = 'athletes' and r.kind = 'nominations' and r.data->>'athlete' = p_id::text) or
        (p_kind = 'tours' and r.kind in ('events','nominations') and r.data->>'tour' = p_id::text) or
        (p_kind = 'events' and r.kind in ('nominations','results') and r.data->>'event' = p_id::text)
      )
    ) then raise exception 'Datensatz wird noch verwendet und kann nicht gelöscht werden.'; end if;
    delete from public.tour_records where id = p_id;
    return jsonb_build_object('ok', true);
  end if;

  if jsonb_typeof(p_data) is distinct from 'object' or
     (select array_agg(k order by k) from jsonb_object_keys(p_data) as k)
       is distinct from (select array_agg(k order by k) from unnest(expected) as k) then
    raise exception 'Ungültige Felder.';
  end if;
  foreach field in array expected loop
    if field = 'roster' then
      if jsonb_typeof(p_data->field) is distinct from 'boolean' then raise exception 'Ungültiger Kaderstatus.'; end if;
      continue;
    end if;
    if jsonb_typeof(p_data->field) is distinct from 'string' or length(p_data->>field) > 4000 then
      raise exception 'Ungültiger Wert für %.', field;
    end if;
    v := p_data->>field;
    if field in ('name','participant','classification','rank','points','format','target','athlete') and length(btrim(v)) = 0 then
      raise exception '% ist erforderlich.', field;
    end if;
    if field = 'event' and p_kind = 'results' and v = '' then raise exception 'Wettbewerb ist erforderlich.'; end if;
    ref_kind := case
      when field = 'team' then 'teams'
      when field = 'athlete' then 'athletes'
      when field = 'tour' then 'tours'
      when field = 'event' then 'events'
      else null end;
    if ref_kind is not null and v <> '' and not exists
      (select 1 from public.tour_records r where r.kind = ref_kind and r.id::text = v) then
      raise exception 'Referenz % existiert nicht mehr.', field;
    end if;
    if field in ('rank','points') then
      if v !~ '^-?[0-9]+([.,][0-9]+)?$' then raise exception 'Ungültige Zahl für %.', field; end if;
      if length(v) > 20 or abs(replace(v, ',', '.')::numeric) > 1000000 then raise exception 'Zahl außerhalb des Bereichs.'; end if;
      if field = 'rank' and (v !~ '^[0-9]+$' or v::numeric < 1) then raise exception 'Ungültiger Rang.'; end if;
    end if;
  end loop;
  if p_kind = 'events' and p_data->>'format' not in ('Einzel','Team','Super-Team','Sonstiges') then
    raise exception 'Ungültiges Wettbewerbsformat.';
  end if;
  if p_kind = 'nominations' and not (
    (p_data->>'target' = 'event' and p_data->>'event' <> '' and p_data->>'tour' = '') or
    (p_data->>'target' = 'tour' and p_data->>'tour' <> '' and p_data->>'event' = '')
  ) then raise exception 'Genau einen Wettbewerb oder eine Tour auswählen.'; end if;

  if p_id is null then
    insert into public.tour_records (kind, data) values (p_kind, p_data) returning id into new_id;
  else
    update public.tour_records set data = p_data, revision = revision + 1 where id = p_id;
    new_id := p_id;
  end if;
  return jsonb_build_object('id', new_id);
end;
$$;
revoke all on function public.manage_tour_record(text, uuid, integer, jsonb, boolean) from public, anon;
grant execute on function public.manage_tour_record(text, uuid, integer, jsonb, boolean) to authenticated;
