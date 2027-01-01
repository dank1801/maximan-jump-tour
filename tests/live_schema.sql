insert into auth.users(id) values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');
insert into app_private.admins values ('11111111-1111-1111-1111-111111111111');

set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$
begin
  begin
    perform public.msc_manage_season('other', 'Other', null);
    raise exception 'non-admin season write accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.msc_jumps(season_id, event_id, athlete_id, round_number, data)
      values ('2026/27', gen_random_uuid(), gen_random_uuid(), 1, '{}');
    raise exception 'direct jump write accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.msc_bulk_nominate('2026/27', 'event', gen_random_uuid(), array[gen_random_uuid()]);
    raise exception 'non-admin bulk write accepted';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$
declare athlete uuid; athlete2 uuid; event uuid; other_event uuid; team uuid;
  jump_id uuid; rule_id uuid; t uuid; batch jsonb;
begin
  begin
    perform public.manage_tour_record('teams', null, null, '{"name":"Unassigned","manager":""}', false);
    raise exception 'legacy unseasoned write accepted';
  exception when insufficient_privilege then null;
  end;
  team := (public.msc_manage_record('teams', null, null, '{"name":"Team","manager":""}', false, '2026/27')->>'id')::uuid;
  athlete := (public.msc_manage_record('athletes', null, null,
    jsonb_build_object('name','Athlet','team',team::text,'roster',true), false, '2026/27')->>'id')::uuid;
  athlete2 := (public.msc_manage_record('athletes', null, null,
    jsonb_build_object('name','Zweiter Athlet','team',team::text,'roster',true), false, '2026/27')->>'id')::uuid;
  event := (public.msc_manage_record('events', null, null,
    '{"name":"Einzel","tour":"","format":"Einzel","hill":"","date":"","rules":""}', false, '2026/27')->>'id')::uuid;
  other_event := (public.msc_manage_record('events', null, null,
    '{"name":"Sonstiges","tour":"","format":"Sonstiges","hill":"","date":"","rules":""}', false, '2026/27')->>'id')::uuid;
  batch := public.msc_bulk_nominate('2026/27', 'event', event, array[athlete]);
  if batch->>'created' <> '1' then raise exception 'bulk nomination not created'; end if;
  batch := public.msc_bulk_nominate('2026/27', 'event', event, array[athlete]);
  if batch->>'existing' <> '1' then raise exception 'existing bulk nomination not detected'; end if;
  begin
    perform public.msc_bulk_nominate('2026/27', 'event', event, array[athlete2, gen_random_uuid()]);
    raise exception 'invalid bulk nomination accepted';
  exception when raise_exception then
    if sqlerrm = 'invalid bulk nomination accepted' then raise; end if;
  end;
  if exists (select 1 from public.tour_records where kind = 'nominations' and data->>'athlete' = athlete2::text) then
    raise exception 'partial bulk nomination persisted';
  end if;
  begin
    perform public.msc_bulk_nominate('2026/27', 'event', event, array[athlete, athlete]);
    raise exception 'duplicate batch entries accepted';
  exception when raise_exception then
    if sqlerrm = 'duplicate batch entries accepted' then raise; end if;
  end;
  begin
    perform public.msc_manage_record('nominations', null, null,
      jsonb_build_object('athlete',athlete::text,'team',team::text,'target','event','event',event::text,'tour','','order','','note',''),
      false, '2026/27');
    raise exception 'duplicate nomination accepted';
  exception when raise_exception then
    if sqlerrm = 'duplicate nomination accepted' then raise; end if;
  end;
  jump_id := (public.msc_manage_jump(null, null, '2026/27', event, athlete, team, 1,
    '{"mode":"manual","points":120.5,"distance":null,"marks":null,"wind":null,"gate":null}', false)->>'id')::uuid;
  perform public.msc_manage_jump(jump_id, 1, '2026/27', event, athlete, team, 1,
    '{"mode":"components","points":null,"distance":100,"marks":[18,18,18,18,18],"wind":-1,"gate":0}', false);
  begin
    perform public.msc_manage_jump(jump_id, 1, '2026/27', event, athlete, team, 1,
      '{"mode":"manual","points":100,"distance":null,"marks":null,"wind":null,"gate":null}', false);
    raise exception 'stale jump accepted';
  exception when raise_exception then
    if sqlerrm = 'stale jump accepted' then raise; end if;
  end;
  begin
    perform public.msc_manage_jump(null, null, '2026/27', event, athlete2, team, 0,
      '{"mode":"manual","points":100,"distance":null,"marks":null,"wind":null,"gate":null}', false);
    raise exception 'qualification jump accepted for a standard event';
  exception when raise_exception then
    if sqlerrm = 'qualification jump accepted for a standard event' then raise; end if;
  end;
  begin
    perform public.msc_manage_jump(null, null, '2026/27', event, athlete, team, 1,
      '{"mode":"manual","points":100,"distance":null,"marks":null,"wind":null,"gate":null}', false);
    raise exception 'duplicate jump accepted';
  exception when unique_violation then null;
  end;
  rule_id := (public.msc_manage_rule(null, null, '2026/27', 'event', event, '{"rankingMode":"knockout"}', false)->>'id')::uuid;
  perform public.msc_manage_jump(null, null, '2026/27', event, athlete2, team, 0,
    '{"mode":"manual","points":100,"distance":null,"marks":null,"wind":null,"gate":null}', false);
  perform public.msc_manage_rule(null, null, '2026/27', 'event', other_event, '{"resultType":"Team"}', false);
  begin
    perform public.msc_manage_jump(null, null, '2026/27', other_event, athlete, null, 1,
      '{"mode":"manual","points":100,"distance":null,"marks":null,"wind":null,"gate":null}', false);
    raise exception 'Sonstiges team result accepted without team';
  exception when raise_exception then
    if sqlerrm = 'Sonstiges team result accepted without team' then raise; end if;
  end;
  perform public.msc_manage_jump(null, null, '2026/27', other_event, athlete, team, 1,
    '{"mode":"manual","points":100,"distance":null,"marks":null,"wind":null,"gate":null}', false);
  begin
    perform public.msc_manage_jump(null, null, '2026/27', event, athlete, team, 2,
      '{"mode":"components","points":null,"distance":100,"marks":[18,18,18,18,20.1],"wind":0,"gate":0}', false);
    raise exception 'invalid marks accepted';
  exception when raise_exception then
    if sqlerrm = 'invalid marks accepted' then raise; end if;
  end;
  perform public.msc_manage_rule(rule_id, 1, '2026/27', 'event', event, '{"multiplier":3}', false);
  begin
    perform public.msc_manage_rule(rule_id, 1, '2026/27', 'event', event, '{"multiplier":4}', false);
    raise exception 'stale rule accepted';
  exception when raise_exception then
    if sqlerrm = 'stale rule accepted' then raise; end if;
  end;
  t := (public.msc_manage_record('tours', null, null, '{"name":"Alt","rules":""}', false, '2025/26')->>'id')::uuid;
  begin
    perform public.msc_manage_record('events', null, null,
      jsonb_build_object('name','Cross season','tour',t::text,'format','Einzel','hill','','date','','rules',''),
      false, '2026/27');
    raise exception 'cross-season link accepted';
  exception when raise_exception then
    if sqlerrm = 'cross-season link accepted' then raise; end if;
  end;
  begin
    perform public.msc_manage_record('events', event, 1, null, true, '2026/27');
    raise exception 'referenced event deletion accepted';
  exception when foreign_key_violation then null;
    when raise_exception then
      if sqlerrm = 'referenced event deletion accepted' then raise; end if;
  end;
end $$;
reset role;
set role anon;
do $$ begin
  if (select count(*) from public.msc_jumps) <> 3 then raise exception 'public jump read failed'; end if;
  begin
    perform public.msc_manage_season('anon', 'Anon', null);
    raise exception 'anonymous write accepted';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
