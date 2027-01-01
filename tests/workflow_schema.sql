insert into auth.users(id) values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222');
insert into app_private.admins values ('11111111-1111-1111-1111-111111111111');

set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
do $$
declare athlete uuid; event uuid; jump_id uuid; rule_id uuid; expected jsonb; actual jsonb;
  jump_data jsonb := '{"mode":"manual","points":100,"distance":null,"marks":null,"wind":null,"gate":null}';
begin
  athlete := (public.msc_manage_record('athletes', null, null,
    '{"name":"Athlet","team":"","roster":false}', false, '2026/27')->>'id')::uuid;
  event := (public.msc_manage_record('events', null, null,
    '{"name":"Einzel","tour":"","format":"Einzel","hill":"","date":"","rules":""}', false, '2026/27')->>'id')::uuid;
  perform public.msc_manage_jump(null, null, '2026/27', event, athlete, null, 0, jump_data, false);
  jump_id := (public.msc_manage_jump(null, null, '2026/27', event, athlete, null, 1, jump_data, false)->>'id')::uuid;
  rule_id := (public.msc_manage_rule(null, null, '2026/27', 'event', event,
    jsonb_build_object('workflow', jsonb_build_object('padding', repeat('x', 20000))), false)->>'id')::uuid;
  select jsonb_build_object(
    'records', coalesce((select jsonb_agg(jsonb_build_array(id::text, revision) order by id::text) from public.tour_records where season_id = '2026/27'), '[]'::jsonb),
    'rules', coalesce((select jsonb_agg(jsonb_build_array(id::text, revision) order by id::text) from public.msc_rules where season_id = '2026/27'), '[]'::jsonb),
    'jumps', coalesce((select jsonb_agg(jsonb_build_array(id::text, revision) order by id::text) from public.msc_jumps where season_id = '2026/27'), '[]'::jsonb)
  ) into expected;
  perform public.msc_manage_jump(jump_id, 1, '2026/27', event, athlete, null, 1, jump_data, false);
  begin
    perform public.msc_finalize_event(rule_id, 1, '2026/27', event, '{"final":true}', expected);
    raise exception 'stale season snapshot accepted';
  exception when raise_exception then
    if sqlerrm = 'stale season snapshot accepted' then raise; end if;
  end;
  select jsonb_build_object(
    'records', coalesce((select jsonb_agg(jsonb_build_array(id::text, revision) order by id::text) from public.tour_records where season_id = '2026/27'), '[]'::jsonb),
    'rules', coalesce((select jsonb_agg(jsonb_build_array(id::text, revision) order by id::text) from public.msc_rules where season_id = '2026/27'), '[]'::jsonb),
    'jumps', coalesce((select jsonb_agg(jsonb_build_array(id::text, revision) order by id::text) from public.msc_jumps where season_id = '2026/27'), '[]'::jsonb)
  ) into actual;
  perform public.msc_finalize_event(rule_id, 1, '2026/27', event, '{"final":true}', actual);
  begin
    perform public.msc_manage_jump(jump_id, 2, '2026/27', event, athlete, null, 1, jump_data, false);
    raise exception 'final jump edit accepted';
  exception when raise_exception then
    if sqlerrm = 'final jump edit accepted' then raise; end if;
  end;
  begin
    perform public.msc_manage_jump(jump_id, 2, '2026/27', gen_random_uuid(), athlete, null, 1, null, true);
    raise exception 'final jump deletion accepted';
  exception when raise_exception then
    if sqlerrm = 'final jump deletion accepted' then raise; end if;
  end;
  begin
    perform public.msc_manage_jump(null, null, '2026/27', event, athlete, null, 2, jump_data, false);
    raise exception 'new jump accepted after finalization';
  exception when raise_exception then
    if sqlerrm = 'new jump accepted after finalization' then raise; end if;
  end;
  perform public.msc_manage_rule(rule_id, 2, '2026/27', 'event', event, '{"final":false}', false);
  perform public.msc_manage_jump(jump_id, 2, '2026/27', event, athlete, null, 1, jump_data, false);
end $$;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
do $$ begin
  begin
    perform public.msc_finalize_event(null, null, '2026/27', gen_random_uuid(), '{"final":true}', '{}');
    raise exception 'non-admin finalization accepted';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
set role anon;
do $$ begin
  begin
    perform public.msc_finalize_event(null, null, '2026/27', gen_random_uuid(), '{"final":true}', '{}');
    raise exception 'anonymous finalization accepted';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
