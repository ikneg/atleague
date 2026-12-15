begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222'),('33333333-3333-4333-8333-333333333333');

do $$
declare
 owner_auth uuid:='11111111-1111-4111-8111-111111111111';
 guest_auth uuid:='22222222-2222-4222-8222-222222222222';
 extra_auth uuid:='33333333-3333-4333-8333-333333333333';
 owner_profile uuid; target uuid; lid uuid; retro_lid uuid; token_id uuid; proof text:=hash_token('test-code');
 settings jsonb:=jsonb_build_object('name','Test','description','','start',now()+interval '1 hour','end',now()+interval '2 hours',
 'visibility','private','password','test-pass','minRating',100,'maximum',900,'minimum',1,'capacity',1,'types',array['ABC']);
begin
 perform issue_verification(owner_auth,'Test-Owner','test-code');
 select id into token_id from claim_verification(owner_auth);
 assert complete_verification(owner_auth,token_id,proof,'Test-Owner',500);
 assert not complete_verification(owner_auth,token_id,proof,'Test-Owner',500);
 perform issue_verification(extra_auth,'Test-Owner','test-code');
 select id into token_id from claim_verification(extra_auth);
 begin
  perform complete_verification(extra_auth,token_id,proof,'test-owner',500);
  raise exception 'unexpected success';
 exception when raise_exception then
  if sqlerrm<>'already_linked' then raise; end if;
 end;
 update verification_tokens set expires_at=now()-interval '1 second' where user_id=extra_auth;
 assert not complete_verification(extra_auth,token_id,proof,'test-owner',500);
 assert not exists(select 1 from claim_verification(extra_auth));
 select id into owner_profile from profiles where auth_user_id=owner_auth;
 lid:=manage_league(owner_auth,null,'create',settings);
 perform manage_league(owner_auth,lid,'invite','{"token":"old"}');
 perform manage_league(owner_auth,lid,'invite','{"token":"new"}');
 assert league_detail(null,lid,'old') is null;
 assert league_detail(null,lid,'new')->'data'='null'::jsonb;
 begin
  perform manage_league(owner_auth,lid,'add','{"username":"TestGuest","rating":99}');
  raise exception 'unexpected success';
 exception when raise_exception then
  if sqlerrm<>'rating' then raise; end if;
 end;
 perform manage_league(owner_auth,lid,'add','{"username":"TestGuest","rating":500}');
 select id into target from profiles where atcoder_username='TestGuest';
 begin
  perform manage_league(owner_auth,lid,'add','{"username":"TestOther","rating":500}');
  raise exception 'unexpected success';
 exception when raise_exception then
  if sqlerrm<>'capacity' then raise; end if;
 end;
 perform issue_verification(guest_auth,'testguest','test-code');
 select id into token_id from claim_verification(guest_auth);
 assert complete_verification(guest_auth,token_id,proof,'TestGuest',0);
 assert (select auth_user_id=guest_auth from profiles where id=target);
 assert league_detail(guest_auth,lid,null) is null;
 assert league_detail(guest_auth,lid,'new')->'data'='null'::jsonb;
 perform manage_league(guest_auth,lid,'join','{"token":"new","password":"test-pass","rating":0}');
 assert league_detail(guest_auth,lid,null)->'data'<>'null'::jsonb;
 assert (select rating_at_join=500 from league_members where league_id=lid and user_id=target);
 begin
  perform manage_league(guest_auth,lid,'add','{"username":"TestOther","rating":500}');
  raise exception 'unexpected success';
 exception when raise_exception then
  if sqlerrm<>'forbidden' then raise; end if;
 end;
 update leagues set start_at=now()-interval '1 hour' where id=lid;
 begin
  perform manage_league(owner_auth,lid,'edit',settings);
  raise exception 'unexpected success';
 exception when raise_exception then
  if sqlerrm<>'league_locked' then raise; end if;
 end;
 assert claim_sync();
 assert not claim_sync();
 perform manage_league(guest_auth,lid,'withdraw','{}');
 assert (select status='withdrawn' from league_members where league_id=lid and user_id=target);
 perform manage_league(guest_auth,lid,'join','{"token":"new","password":"test-pass","rating":500}');
 assert (select withdrawn_at is not null and status='active' from league_members where league_id=lid and user_id=target);
 perform manage_league(owner_auth,lid,'remove',jsonb_build_object('target',target,'reason','test'));
 begin
  perform manage_league(guest_auth,lid,'join','{"token":"new","password":"test-pass","rating":500}');
  raise exception 'unexpected success';
 exception when raise_exception then
  if sqlerrm<>'removed' then raise; end if;
 end;
 insert into leagues(owner_id,name,description,start_at,end_at,visibility,min_contest_count,max_members,types)
 values(owner_profile,'Archived','',now()-interval '2 hours',now()-interval '1 hour','public',1,10,array['ABC']) returning id into lid;
 insert into league_members(league_id,user_id,rating_at_join) values(lid,target,500);
 insert into contests(contest_slug,contest_name,contest_type,start_at,end_at,results_confirmed_at)
 values ('abc99901','Inside','ABC',now()-interval '2 hours',now()-interval '110 minutes',now()-interval '109 minutes'),
 ('arc99901','Wrong series','ARC',now()-interval '2 hours',now()-interval '110 minutes',now()-interval '109 minutes'),
 ('abc99902','Excluded at end','ABC',now()-interval '1 hour',now()-interval '50 minutes',now()-interval '49 minutes');
 retro_lid:=manage_league(owner_auth,null,'create',settings||jsonb_build_object(
  'name','Retroactive','visibility','public','start',now()-interval '2 hours','end',now()+interval '1 hour'));
 perform manage_league(guest_auth,retro_lid,'join','{"rating":500}');
 perform store_history(target,'[{"contest_slug":"abc99901","performance":0,"contest_rank":1,"old_rating":0,"new_rating":0,"is_rated":true},
 {"contest_slug":"arc99901","performance":100,"contest_rank":1,"old_rating":0,"new_rating":0,"is_rated":true},
 {"contest_slug":"abc99902","performance":100,"contest_rank":1,"old_rating":0,"new_rating":0,"is_rated":true}]',0,now());
 assert (league_snapshot(retro_lid)->'performances') @> '[{"contest_slug":"abc99901","performance":0}]';
 assert not ((league_snapshot(retro_lid)->'performances') @> '[{"contest_slug":"arc99901"}]');
 perform cache_performances(target,'[{"contest_slug":"abc99901","performance":200,"contest_rank":1,"old_rating":0,"new_rating":0,"is_rated":true}]',now()+interval '1 second');
 assert (select performance=200 from performances where user_id=target and contest_slug='abc99901');
 perform store_history(target,'[{"contest_slug":"abc99901","performance":0,"contest_rank":1,"old_rating":0,"new_rating":0,"is_rated":true}]',0,now());
 assert (select performance=200 from performances where user_id=target and contest_slug='abc99901');
 perform cache_performances(target,'[{"contest_slug":"abc99901","performance":0,"contest_rank":1,"old_rating":0,"new_rating":0,"is_rated":true}]',now()+interval '2 seconds');
 begin
  perform store_history(target,'[{"contest_slug":"abc99901","performance":999,"contest_rank":1,"old_rating":0,"new_rating":0,"is_rated":true},
  {"contest_slug":"missing","performance":100,"contest_rank":1,"old_rating":0,"new_rating":0,"is_rated":true}]',0,now());
  raise exception 'unexpected success';
 exception when foreign_key_violation then null;
 end;
 assert (select performance=0 from performances where user_id=target and contest_slug='abc99901');
 assert freeze_leagues(now()-interval '3 hours',now())>=1;
 assert (select (snapshot->'ranks'->0->>'final_rank')::integer=1 and (snapshot->'ranks'->0->>'contest_count')::integer=1
  from league_final_results where league_id=lid);
 update performances set performance=1300 where user_id=target and contest_slug='abc99901';
 assert (select (snapshot->'performances'->0->>'performance')::int=0 from league_final_results where league_id=lid);
 begin
  perform manage_league(owner_auth,lid,'delete','{}');
  raise exception 'unexpected success';
 exception when raise_exception then
  if sqlerrm<>'league_locked' then raise; end if;
 end;
end $$;

set local role authenticated;
do $$
begin
 assert not has_table_privilege('public.leagues','SELECT');
 assert not has_table_privilege('public.league_audit_logs','UPDATE');
 assert not has_function_privilege('public.manage_league(uuid,uuid,text,jsonb)','EXECUTE');
 assert not has_function_privilege('public.league_detail(uuid,uuid,text)','EXECUTE');
end $$;
rollback;
