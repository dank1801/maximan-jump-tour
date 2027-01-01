insert into auth.users(id) values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');
insert into app_private.admins values ('11111111-1111-1111-1111-111111111111');

set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$ begin
  begin
    perform public.msc_manage_record_with_worldcup('tours', null, null, '{"name":"X","rules":""}', false, '2026/27', false, null);
    raise exception 'non-admin write accepted';
  exception when insufficient_privilege then null;
  end;
end $$;

select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$
declare t uuid; e uuid; r uuid; result jsonb;
begin
  t := (public.msc_manage_record_with_worldcup('tours', null, null, '{"name":"Cup","rules":"Regeln"}',
    false, '2026/27', false, null)->>'id')::uuid;
  select id into r from public.msc_rules where target_id = t and scope = 'tour';
  if r is null or (select data->>'worldCup' from public.msc_rules where id = r) <> 'false' then
    raise exception 'independent tour setting missing';
  end if;
  e := (public.msc_manage_record_with_worldcup('events', null, null,
    jsonb_build_object('name','Springen','tour',t::text,'format','Einzel','hill','','date','','rules',''),
    false, '2026/27', false, null)->>'id')::uuid;
  begin
    perform public.msc_manage_record_with_worldcup('tours', t, 1, '{"name":"Kaputt","rules":""}',
      false, '2026/27', true, null);
    raise exception 'stale rule accepted';
  exception when raise_exception then
    if sqlerrm = 'stale rule accepted' then raise; end if;
  end;
  if (select data->>'name' from public.tour_records where id = t) <> 'Cup' then
    raise exception 'stale edit changed record';
  end if;
  perform public.msc_manage_rule(r, 1, '2026/27', 'tour', t,
    '{"worldCup":false,"bonusTable":[40]}', false);
  perform public.msc_manage_record_with_worldcup('tours', t, 1, '{"name":"Cup 2","rules":""}',
    false, '2026/27', true, 2);
  if (select data from public.msc_rules where id = r) <> '{"worldCup":true,"bonusTable":[40]}'::jsonb then
    raise exception 'other rules lost';
  end if;
  begin
    perform public.msc_manage_record_with_worldcup('tours', t, 2, null, true, '2026/27', null, 3);
    raise exception 'referenced tour deleted';
  exception when raise_exception then
    if sqlerrm = 'referenced tour deleted' then raise; end if;
  end;
  if not exists (select 1 from public.msc_rules where id = r) then
    raise exception 'rule removal was not rolled back';
  end if;
  perform public.msc_manage_record_with_worldcup('events', e, 1, null, true, '2026/27', null, 1);
  if exists (select 1 from public.msc_rules where target_id = e) then raise exception 'event rule not removed'; end if;
  perform public.msc_manage_record_with_worldcup('tours', t, 2, null, true, '2026/27', null, 3);
  if exists (select 1 from public.msc_rules where id = r) then raise exception 'tour rule not removed'; end if;
  result := public.msc_manage_record_with_worldcup('tours', null, null, '{"name":"Weltcup","rules":""}',
    false, '2026/27', true, null);
  if exists (select 1 from public.msc_rules where target_id = (result->>'id')::uuid) then
    raise exception 'unnecessary rule created for default';
  end if;
end $$;
reset role;
set role anon;
do $$ begin
  begin
    perform public.msc_manage_record_with_worldcup('tours', null, null, '{"name":"X","rules":""}', false, '2026/27', false, null);
    raise exception 'anonymous write accepted';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
