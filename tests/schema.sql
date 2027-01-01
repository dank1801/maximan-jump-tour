-- Run against an isolated database after schema.sql, with auth.uid() provided.
insert into auth.users(id) values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');
insert into app_private.admins values ('11111111-1111-1111-1111-111111111111');

set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$
begin
  begin
    perform public.manage_tour_record('teams', null, null, '{"name":"X","manager":""}', false);
    raise exception 'non-admin write accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.tour_records(kind,data) values ('teams','{}');
    raise exception 'direct write accepted';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$
declare team_id uuid; athlete_id uuid; tour_id uuid; event_id uuid; n uuid;
begin
  team_id := (public.manage_tour_record('teams', null, null, '{"name":"Pünki","manager":"Kino"}', false)->>'id')::uuid;
  athlete_id := (public.manage_tour_record('athletes', null, null,
    jsonb_build_object('name','Kino','team',team_id::text,'roster',false), false)->>'id')::uuid;
  tour_id := (public.manage_tour_record('tours', null, null, '{"name":"Tour","rules":"offen"}', false)->>'id')::uuid;
  event_id := (public.manage_tour_record('events', null, null,
    jsonb_build_object('name','Einzel','tour',tour_id::text,'format','Einzel','hill','','date','','rules',''), false)->>'id')::uuid;
  n := (public.manage_tour_record('nominations', null, null,
    jsonb_build_object('athlete',athlete_id::text,'team',team_id::text,'target','event','event',event_id::text,'tour','','order','1','note',''), false)->>'id')::uuid;
  perform public.manage_tour_record('results', null, null,
    jsonb_build_object('event',event_id::text,'participant','Kino','rank','1','points','123.4','note','live'), false);
  perform public.manage_tour_record('standings', null, null,
    '{"classification":"Weltcup","participant":"Kino","rank":"1","points":"100","note":""}', false);
  perform public.manage_tour_record('teams', team_id, 1, '{"name":"Pünki Star","manager":"Kino"}', false);
  begin
    perform public.manage_tour_record('teams', team_id, 1, '{"name":"Stale","manager":""}', false);
    raise exception 'stale write accepted';
  exception when raise_exception then
    if sqlerrm = 'stale write accepted' then raise; end if;
  end;
  begin
    perform public.manage_tour_record('teams', team_id, 2, null, true);
    raise exception 'referenced delete accepted';
  exception when raise_exception then
    if sqlerrm = 'referenced delete accepted' then raise; end if;
  end;
  begin
    perform public.manage_tour_record('nominations', null, null,
      jsonb_build_object('athlete',athlete_id::text,'team','','target','tour','event',event_id::text,'tour',tour_id::text,'order','','note',''), false);
    raise exception 'invalid nomination accepted';
  exception when raise_exception then
    if sqlerrm = 'invalid nomination accepted' then raise; end if;
  end;
  perform public.manage_tour_record('nominations', n, 1, null, true);
end $$;
reset role;
set role anon;
do $$ begin
  if (select count(*) from public.tour_records) <> 6 then raise exception 'public read failed'; end if;
  begin
    perform public.manage_tour_record('teams', null, null, '{"name":"X","manager":""}', false);
    raise exception 'anonymous write accepted';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
