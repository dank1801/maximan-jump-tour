insert into auth.users(id) values ('11111111-1111-1111-1111-111111111111');
insert into app_private.admins values ('11111111-1111-1111-1111-111111111111');
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$
declare club uuid; athletes uuid[] := '{}'; person uuid; tour uuid; individual uuid; team_event uuid;
  nomination uuid; tour_rule uuid; i integer;
  jump_data jsonb := '{"mode":"manual","points":100,"distance":null,"marks":null,"wind":null,"gate":null}';
begin
  club := (public.msc_manage_record('teams', null, null, '{"name":"Club","manager":""}', false, '2026/27')->>'id')::uuid;
  for i in 1..8 loop
    person := (public.msc_manage_record('athletes', null, null,
      jsonb_build_object('name','Athlet ' || i, 'team',club::text,'roster',false), false, '2026/27')->>'id')::uuid;
    athletes := array_append(athletes, person);
  end loop;
  tour := (public.msc_manage_record('tours', null, null, '{"name":"Test","rules":""}', false, '2026/27')->>'id')::uuid;
  tour_rule := (public.msc_manage_rule(null, null, '2026/27', 'tour', tour,
    '{"nominationMode":"automatic","maedznNominationLimit":4,"maedznWildcardLimit":2}', false)->>'id')::uuid;
  begin
    perform public.msc_manage_rule(tour_rule, 1, '2026/27', 'tour', tour, '{"nominationMode":"automatic"}', false);
    raise exception 'mandatory wildcard limits removed';
  exception when raise_exception then if sqlerrm = 'mandatory wildcard limits removed' then raise; end if;
  end;
  individual := (public.msc_manage_record('events', null, null,
    jsonb_build_object('name','Einzel','tour',tour::text,'format','Einzel','hill','','date','','rules',''), false, '2026/27')->>'id')::uuid;
  team_event := (public.msc_manage_record('events', null, null,
    jsonb_build_object('name','Team','tour',tour::text,'format','Team','hill','','date','','rules',''), false, '2026/27')->>'id')::uuid;
  perform public.msc_bulk_nominate('2026/27', 'tour', tour, athletes[1:4]);
  begin
    perform public.msc_bulk_nominate('2026/27', 'tour', tour, array[athletes[5]]);
    raise exception 'fifth regular nomination accepted';
  exception when raise_exception then if sqlerrm = 'fifth regular nomination accepted' then raise; end if;
  end;
  for i in 5..6 loop
    perform public.msc_manage_record('nominations', null, null,
      jsonb_build_object('athlete',athletes[i]::text,'team',club::text,'target','tour','event','','tour',tour::text,'order','','note','Wildcard'),
      false, '2026/27');
  end loop;
  begin
    perform public.msc_manage_record('nominations', null, null,
      jsonb_build_object('athlete',athletes[7]::text,'team',club::text,'target','tour','event','','tour',tour::text,'order','','note','Wildcard'),
      false, '2026/27');
    raise exception 'third wildcard accepted';
  exception when raise_exception then if sqlerrm = 'third wildcard accepted' then raise; end if;
  end;
  begin
    perform public.msc_manage_record('nominations', null, null,
      jsonb_build_object('athlete',athletes[5]::text,'team',club::text,'target','event','event',team_event::text,'tour','','order','','note',''),
      false, '2026/27');
    raise exception 'wildcard team nomination accepted';
  exception when raise_exception then if sqlerrm = 'wildcard team nomination accepted' then raise; end if;
  end;
  begin
    perform public.msc_manage_jump(null, null, '2026/27', team_event, athletes[5], club, 1, jump_data, false);
    raise exception 'wildcard team jump accepted';
  exception when raise_exception then if sqlerrm = 'wildcard team jump accepted' then raise; end if;
  end;
  perform public.msc_manage_jump(null, null, '2026/27', individual, athletes[5], club, 0, jump_data, false);
  select id into nomination from public.tour_records where kind = 'nominations'
    and data->>'target' = 'tour' and data->>'tour' = tour::text and data->>'athlete' = athletes[1]::text;
  begin
    perform public.msc_manage_record('nominations', nomination, 1,
      jsonb_build_object('athlete',athletes[1]::text,'team',club::text,'target','tour','event','','tour',tour::text,'order','','note','Wildcard'),
      false, '2026/27');
    raise exception 'existing nomination converted to wildcard';
  exception when raise_exception then if sqlerrm = 'existing nomination converted to wildcard' then raise; end if;
  end;
end $$;
reset role;
set role anon;
do $$
declare event uuid; snapshot jsonb;
begin
  select id into event from public.tour_records where kind = 'events' and data->>'name' = 'Einzel' limit 1;
  snapshot := public.msc_public_live('2026/27', event);
  if jsonb_array_length(snapshot->'jumps') <> 1 or jsonb_array_length(snapshot->'nominations') <> 6
    or snapshot->'event'->>'name' <> 'Einzel' or snapshot->'jumps'->0->'input'->>'points' <> '100' then
    raise exception 'incorrect public live snapshot: %', snapshot;
  end if;
  begin
    perform public.msc_public_live('wrong-season', event);
    raise exception 'missing event accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;
reset role;
