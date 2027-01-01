insert into auth.users(id) values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');
insert into app_private.admins values ('11111111-1111-1111-1111-111111111111');

set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$ begin
  begin
    perform public.msc_create_season('unauthorized', 'Unauthorized', null);
    raise exception 'non-admin created season';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.msc_archive_season('2026/27', 1, true, null, null);
    raise exception 'non-admin archived season';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$
declare team uuid; athlete uuid; event uuid; event_rule uuid; snapshot jsonb; report jsonb :=
  '{"version":1,"rankings":null,"historical":[],"manualResults":[],"warnings":[],"competitions":{}}';
begin
  team := (public.msc_manage_record('teams', null, null, '{"name":"Team","manager":"M"}', false, '2026/27')->>'id')::uuid;
  athlete := (public.msc_manage_record('athletes', null, null,
    jsonb_build_object('name','Anna','team',team::text,'roster',true), false, '2026/27')->>'id')::uuid;
  event := (public.msc_manage_record('events', null, null,
    '{"name":"Finale","tour":"","format":"Einzel","hill":"","date":"","rules":""}', false, '2026/27')->>'id')::uuid;
  perform public.msc_manage_jump(null, null, '2026/27', event, athlete, null, 1,
    '{"mode":"manual","points":120,"distance":null,"marks":null,"wind":null,"gate":null}', false);
  snapshot := public.msc_public_live('2026/27', null);
  begin
    perform public.msc_archive_season('2026/27', 1, true, snapshot, report);
    raise exception 'unfinished event archived';
  exception when raise_exception then
    if sqlerrm = 'unfinished event archived' then raise; end if;
  end;
  event_rule := (public.msc_manage_rule(null, null, '2026/27', 'event', event, '{"final":true}', false)->>'id')::uuid;
  begin
    perform public.msc_archive_season('2026/27', 1, true, snapshot, report);
    raise exception 'stale snapshot archived';
  exception when raise_exception then
    if sqlerrm = 'stale snapshot archived' then raise; end if;
  end;
  snapshot := public.msc_public_live('2026/27', null);
  perform public.msc_archive_season('2026/27', 1, true, snapshot, report);
  if public.msc_public_season_snapshot('2026/27', event)->'archive_report' is distinct from report then
    raise exception 'archive report unavailable';
  end if;
  begin
    perform public.msc_manage_record('teams', team, 1, '{"name":"Changed","manager":""}', false, '2026/27');
    raise exception 'archived record changed';
  exception when raise_exception then
    if sqlerrm = 'archived record changed' then raise; end if;
  end;
  begin
    perform public.msc_manage_rule(event_rule, 1, '2026/27', 'event', event, '{"final":false}', false);
    raise exception 'archived rule changed';
  exception when raise_exception then
    if sqlerrm = 'archived rule changed' then raise; end if;
  end;
  begin
    perform public.msc_manage_record('teams', null, null, '{"name":"New","manager":""}', false, '2026/27');
    raise exception 'record inserted into archived season';
  exception when raise_exception then
    if sqlerrm = 'record inserted into archived season' then raise; end if;
  end;
  perform public.msc_create_season('2027/28', 'Saison 2027/28', '2026/27');
  if (select count(*) from public.tour_records where season_id = '2027/28' and kind = 'teams') <> 1
    or (select count(*) from public.tour_records where season_id = '2027/28' and kind = 'athletes') <> 1
    or exists (select 1 from public.tour_records where season_id = '2027/28' and kind = 'events')
    or not exists (select 1 from public.msc_rules where season_id = '2027/28' and scope = 'season')
    or not exists (select 1 from public.tour_records a join public.tour_records t
      on a.data->>'team' = t.id::text and t.season_id = '2027/28' and t.kind = 'teams'
      where a.season_id = '2027/28' and a.kind = 'athletes') then
    raise exception 'season copy incorrect';
  end if;
  begin
    perform public.msc_archive_season('2026/27', 1, false, null, null);
    raise exception 'stale revision accepted';
  exception when raise_exception then
    if sqlerrm = 'stale revision accepted' then raise; end if;
  end;
  perform public.msc_archive_season('2026/27', 2, false, null, null);
  perform public.msc_manage_record('teams', team, 1, '{"name":"Changed","manager":""}', false, '2026/27');
end $$;
reset role;
