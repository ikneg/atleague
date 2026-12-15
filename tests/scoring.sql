begin;
do $$
declare
 snap jsonb:='{"members":[
   {"user_id":"a","status":"active","start_rating":1200,"changes":[{"rating":1500}]},
   {"user_id":"b","status":"active","start_rating":1600,"changes":[{"rating":1400}]}],
   "performances":[
   {"user_id":"a","performance":1300,"contest_rank":1,"contest_slug":"abc0","is_rated":true},
   {"user_id":"b","performance":1500,"contest_rank":2,"contest_slug":"abc0","is_rated":true},
   {"user_id":"b","performance":3000,"contest_rank":1,"contest_slug":"abc1","is_rated":false}]}';
 method text; result jsonb; top12 jsonb;
begin
 assert abs(atcoder_top_percent(1250)-100*(11243-2224.0/2)/125246)<0.00000001;
 assert abs(atcoder_top_percent(4000)-100*4.0/125246)<0.00000001;
 foreach method in array array['average','top5','exponential','points','growth','handicap','penalty','difference','finalRating','exponentialTop12'] loop
  select r into result from jsonb_array_elements(score_league(snap,method,1)) r where r->>'user_id'='a';
  assert (result->>'contest_count')::int=1;
  assert (result->>'final_rank')::int=case when method in ('average','top5','exponential','exponentialTop12') then 2 else 1 end;
  assert abs((result->>'score')::numeric-case method when 'average' then 1300 when 'top5' then 1300
   when 'growth' then 11243.0/5986 when 'points' then 2 when 'handicap' then 10.0/11 when 'penalty' then 0.05
   when 'finalRating' then 1500 when 'exponentialTop12' then 1000*power(2::numeric,1300/400.0)
   when 'difference' then 100 when 'exponential' then 118.9207115 end)<0.000001;
  assert not exists(select from jsonb_array_elements(score_league(snap,method,2)) r where r->>'final_rank' is not null);
 end loop;
 select jsonb_set(snap,'{performances}',jsonb_agg(jsonb_build_object(
   'user_id','a','performance',case when i=0 then 0 when i=12 then 800 else 400 end,
   'contest_rank',1,'contest_slug','abc'||i,'is_rated',true))) into top12
 from generate_series(0,12) i;
 select r into result from jsonb_array_elements(score_league(top12,'exponentialTop12',13)) r where r->>'user_id'='a';
 assert (result->>'contest_count')::int=13 and (result->>'score')::numeric=26000 and (result->>'final_rank')::int=1;
end $$;
rollback;

begin;
do $$
declare
 account_id uuid:=gen_random_uuid(); profile_id uuid; league_id uuid; m jsonb;
 settings jsonb:=jsonb_build_object('name','Test scoring','description','','start',now()+interval '1 hour','end',now()+interval '2 hours',
  'visibility','public','minimum',1,'capacity',5,'types',array['ABC'],'scoring','penalty');
begin
 insert into auth.users(id) values(account_id);
 insert into profiles(auth_user_id,atcoder_username,atcoder_verified_at)
 values(account_id,'ExampleScoring',now()) returning id into profile_id;
 league_id:=manage_league(account_id,null,'create',settings);
 assert (select scoring='penalty' from leagues where id=league_id);
 perform manage_league(account_id,league_id,'edit',settings||jsonb_build_object('start',now()-interval '1 hour','scoring','finalRating'));
 perform manage_league(account_id,league_id,'join','{"rating":1500}');
 perform cache_ratings(profile_id,jsonb_build_array(
   jsonb_build_object('at',now()-interval '2 hours','rating',1100),
   jsonb_build_object('at',now()-interval '30 minutes','rating',1200),
   jsonb_build_object('at',now()+interval '3 hours','rating',1400)),now());
 perform cache_ratings(profile_id,'[]',now()-interval '1 minute');
 m:=league_snapshot(league_id)->'members'->0;
 assert (m->>'start_rating')::int=1100 and m->'changes'->0->>'rating'='1200' and jsonb_array_length(m->'changes')=1;
 begin
  update leagues set scoring='average' where id=league_id;
  raise exception 'unexpected success';
 exception when raise_exception then
  if sqlerrm<>'league_locked' then raise; end if;
 end;
 perform set_league_capacity(account_id,league_id,100);
 assert (select max_members=100 from leagues where id=league_id);
 begin
  perform set_league_capacity(gen_random_uuid(),league_id,2);
  raise exception 'unauthorized capacity update';
 exception when raise_exception then
  if sqlerrm<>'forbidden' then raise; end if;
 end;
 insert into profiles(atcoder_username) values ('CapacityGuest');
 insert into league_members(league_id,user_id) select league_id,id from profiles where atcoder_username='CapacityGuest';
 begin
  perform set_league_capacity(account_id,league_id,1);
  raise exception 'capacity below current participants';
 exception when raise_exception then
  if sqlerrm<>'capacity' then raise; end if;
 end;
 update leagues set finalized_at=now() where id=league_id;
 perform set_league_capacity(account_id,league_id,2);
 assert (select max_members=2 from leagues where id=league_id);
 begin
  update leagues set description='changed' where id=league_id;
  raise exception 'changed finalized league rules';
 exception when raise_exception then
  if sqlerrm<>'league_locked' then raise; end if;
 end;
 assert not has_function_privilege('authenticated','public.set_league_capacity(uuid,uuid,integer)','EXECUTE');
 assert not has_function_privilege('authenticated','public.cache_ratings(uuid,jsonb,timestamptz)','EXECUTE');
end $$;
rollback;
