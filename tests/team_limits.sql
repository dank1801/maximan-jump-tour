insert into auth.users(id) values ('11111111-1111-1111-1111-111111111111');
insert into app_private.admins values ('11111111-1111-1111-1111-111111111111');
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$
declare club uuid; athletes uuid[] := '{}'; person uuid; team_event uuid; super_event uuid;
  other_event uuid; single_event uuid; i integer;
  jump_data jsonb := '{"mode":"manual","points":100,"distance":null,"marks":null,"wind":null,"gate":null}';
begin
  club := (public.msc_manage_record('teams', null, null, '{"name":"Club","manager":""}', false, '2026/27')->>'id')::uuid;
  for i in 1..5 loop
    person := (public.msc_manage_record('athletes', null, null,
      jsonb_build_object('name','Athlet ' || i, 'team',club::text,'roster',false), false, '2026/27')->>'id')::uuid;
    athletes := array_append(athletes, person);
  end loop;
  team_event := (public.msc_manage_record('events', null, null,
    '{"name":"Team","tour":"","format":"Team","hill":"","date":"","rules":""}', false, '2026/27')->>'id')::uuid;
  super_event := (public.msc_manage_record('events', null, null,
    '{"name":"Super","tour":"","format":"Super-Team","hill":"","date":"","rules":""}', false, '2026/27')->>'id')::uuid;
  other_event := (public.msc_manage_record('events', null, null,
    '{"name":"Sonstiges","tour":"","format":"Sonstiges","hill":"","date":"","rules":""}', false, '2026/27')->>'id')::uuid;
  single_event := (public.msc_manage_record('events', null, null,
    '{"name":"Einzel","tour":"","format":"Einzel","hill":"","date":"","rules":""}', false, '2026/27')->>'id')::uuid;

  perform public.msc_bulk_nominate('2026/27', 'event', team_event, athletes[1:4]);
  begin
    perform public.msc_bulk_nominate('2026/27', 'event', team_event, array[athletes[5]]);
    raise exception 'fifth team nomination accepted';
  exception when raise_exception then if sqlerrm = 'fifth team nomination accepted' then raise; end if;
  end;
  begin
    perform public.msc_bulk_nominate('2026/27', 'event', super_event, athletes[1:3]);
    raise exception 'three-person super-team accepted';
  exception when raise_exception then if sqlerrm = 'three-person super-team accepted' then raise; end if;
  end;
  if exists (select 1 from public.tour_records n where n.kind = 'nominations' and n.data->>'event' = super_event::text) then
    raise exception 'failed batch persisted partial nominations';
  end if;
  perform public.msc_bulk_nominate('2026/27', 'event', super_event, athletes[1:2]);
  begin
    perform public.msc_manage_record('nominations', null, null,
      jsonb_build_object('athlete',athletes[3]::text,'team',club::text,'target','event','event',super_event::text,'tour','','order','','note',''),
      false, '2026/27');
    raise exception 'manual third super-team nomination accepted';
  exception when raise_exception then if sqlerrm = 'manual third super-team nomination accepted' then raise; end if;
  end;
  begin
    perform public.msc_manage_jump(null, null, '2026/27', team_event, athletes[1], club, 0, jump_data, false);
    raise exception 'team qualification accepted';
  exception when raise_exception then if sqlerrm = 'team qualification accepted' then raise; end if;
  end;
  for i in 1..4 loop
    perform public.msc_manage_jump(null, null, '2026/27', team_event, athletes[i], club, 1, jump_data, false);
  end loop;
  begin
    perform public.msc_manage_jump(null, null, '2026/27', team_event, athletes[5], club, 1, jump_data, false);
    raise exception 'fifth team participant accepted';
  exception when raise_exception then if sqlerrm = 'fifth team participant accepted' then raise; end if;
  end;
  for i in 1..2 loop
    perform public.msc_manage_jump(null, null, '2026/27', super_event, athletes[i], club, 1, jump_data, false);
  end loop;
  begin
    perform public.msc_manage_jump(null, null, '2026/27', super_event, athletes[3], club, 1, jump_data, false);
    raise exception 'third super-team participant accepted';
  exception when raise_exception then if sqlerrm = 'third super-team participant accepted' then raise; end if;
  end;

  perform public.msc_bulk_nominate('2026/27', 'event', other_event, athletes);
  begin
    perform public.msc_manage_rule(null, null, '2026/27', 'event', other_event, '{"resultType":"Team"}', false);
    raise exception 'format change bypassed nomination limit';
  exception when raise_exception then if sqlerrm = 'format change bypassed nomination limit' then raise; end if;
  end;
  perform public.msc_bulk_nominate('2026/27', 'event', single_event, athletes);
  begin
    perform public.msc_manage_record('events', single_event, 1,
      '{"name":"Einzel","tour":"","format":"Team","hill":"","date":"","rules":""}', false, '2026/27');
    raise exception 'event format change bypassed nomination limit';
  exception when raise_exception then if sqlerrm = 'event format change bypassed nomination limit' then raise; end if;
  end;
  single_event := (public.msc_manage_record('events', null, null,
    '{"name":"K.o.","tour":"","format":"Einzel","hill":"","date":"","rules":""}', false, '2026/27')->>'id')::uuid;
  perform public.msc_manage_rule(null, null, '2026/27', 'event', single_event, '{"rankingMode":"knockout"}', false);
  begin
    perform public.msc_manage_record('events', single_event, 1,
      '{"name":"K.o.","tour":"","format":"Team","hill":"","date":"","rules":""}', false, '2026/27');
    raise exception 'team event retained knockout mode';
  exception when raise_exception then if sqlerrm = 'team event retained knockout mode' then raise; end if;
  end;
end $$;
reset role;
