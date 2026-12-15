alter table public.leagues drop constraint leagues_scoring_check;
alter table public.leagues add constraint leagues_scoring_check check (
 scoring in ('average','exponential','top5','growth','points','handicap','difference','penalty','finalRating','exponentialTop12')
);

-- AtCoder Algorithm rating distribution, sampled 2026-12-15.
-- https://atcoder.jp/users/tourist?graph=dist
-- Keep the cumulative counts in sync with lib/atcoder-percentile.ts.
create function public.atcoder_top_percent(rating integer)
returns numeric language sql immutable strict set search_path=public as $$
 with distribution(lower_rating, users_at_or_above) as (values
    (0, 125246), (1, 125246), (2, 125246), (3, 116805), (4, 108099),
    (5, 107210), (7, 104646), (9, 100498), (12, 96569), (15, 93351),
    (19, 90095), (25, 86274), (32, 82507), (42, 78165), (54, 73904),
    (69, 69646), (89, 65040), (114, 60516), (147, 55858), (188, 51234),
    (242, 46571), (311, 42162), (400, 38048), (500, 33607), (600, 29606),
    (700, 25766), (800, 22397), (900, 18794), (1000, 15852), (1100, 13326),
    (1200, 11243), (1300, 9019), (1400, 7337), (1500, 5986), (1600, 4906),
    (1700, 3784), (1800, 2896), (1900, 2251), (2000, 1754), (2100, 964),
    (2200, 662), (2300, 482), (2400, 348), (2500, 242), (2600, 175),
    (2700, 125), (2800, 98), (2900, 67), (3000, 42), (3100, 28),
    (3200, 18), (3300, 14), (3400, 8), (3500, 6), (3600, 4)
 ), bands as (
   select *,lead(lower_rating) over w as upper_rating,lead(users_at_or_above) over w as users_above_band
   from distribution window w as (order by lower_rating)
 )
 select 100 * (users_at_or_above - coalesce(
   (users_at_or_above-users_above_band)::numeric*(rating-lower_rating)/(upper_rating-lower_rating),0)) / 125246
 from bands where lower_rating<=greatest(0,rating) order by lower_rating desc limit 1
$$;
revoke execute on function public.atcoder_top_percent(integer) from public,anon,authenticated;
grant execute on function public.atcoder_top_percent(integer) to service_role;

create or replace function public.score_league(snap jsonb, method text, minimum integer)
returns jsonb language sql immutable set search_path=public as $$
 with members as (
   select m->>'user_id' as uid,m->>'status' as status,(m->>'start_rating')::int as initial,
     coalesce((m->'changes'->-1->>'rating')::int,(m->>'start_rating')::int) as ending
   from jsonb_array_elements(snap->'members') m
 ), results as (
   select m.*,p.contest_slug,p.contest_rank,p.performance,
     row_number() over(partition by uid order by p.performance desc) as best
   from jsonb_to_recordset(snap->'performances') p(user_id text,contest_slug text,contest_rank int,performance int,is_rated boolean)
   join members m on m.uid=p.user_id where p.is_rated
 ), duels as (
   select a.uid,sum(case when method='points' then (a.contest_rank<b.contest_rank)::int
    else (case when a.contest_rank<b.contest_rank then 1 when a.contest_rank=b.contest_rank then 0.5 else 0 end)
      - 1.0/(1+power(10::numeric,(b.initial-a.initial)/400.0)) end) as bonus
   from results a join results b using(contest_slug)
   where method in ('points','handicap') and a.uid<>b.uid and b.status='active'
     and (method='points' or b.initial is not null)
   group by a.uid
 ), stats as (
   select m.uid,m.status,count(p.performance) as n,coalesce(sum(p.performance),0) as s,
     case when count(p.performance)=0 then null
       when method='average' then avg(p.performance)
       when method='top5' then avg(p.performance) filter(where p.best<=5)
       when method='finalRating' then m.ending
       when method='exponentialTop12' then round(sum(1000*power(2::numeric,p.performance/400.0))
         filter(where method='exponentialTop12' and p.best<=12),9)
       when method='exponential' then round(avg(100*power(2::numeric,(p.performance-1200)/400.0))
         filter(where method='exponential'),9)
       when method='growth' and m.status='active' then round(
         atcoder_top_percent(m.initial)/atcoder_top_percent(m.ending),9)
       when method='points' then count(p.performance)+coalesce(d.bonus,0)
       when method='handicap' and m.initial is not null then round(coalesce(d.bonus,0),9)
       when method='difference' then avg(p.performance)-m.initial
       when method='penalty' then sum(power(20::float8,(m.initial-p.performance)/100.0)::numeric)
         filter(where method='penalty')
     end as score
   from members m left join results p using(uid) left join duels d using(uid)
   group by m.uid,m.status,m.initial,m.ending,d.bonus
 ), ranked as (
   select uid,rank() over(order by case when method='penalty' then -score else score end desc) as final_rank
   from stats where status='active' and n>=minimum and score is not null
 )
 select coalesce(jsonb_agg(jsonb_build_object('user_id',uid,'status',status,'performance_sum',s,
   'contest_count',n,'growth_basis',case when method='growth' then 'atcoder_algorithm_20261215' end,'average_performance',s::numeric/nullif(n,0),'score',score,'final_rank',final_rank)),'[]')
 from stats left join ranked using(uid)
$$;

create or replace function public.league_snapshot(lid uuid) returns jsonb language sql stable set search_path=public as $$
 select jsonb_build_object(
 'members',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('username',p.atcoder_username,'rating',p.current_rating)
 || case when l.scoring in ('growth','handicap','difference','penalty','finalRating') and p.timeline_at>=l.start_at then
 jsonb_build_object('start_rating',(select (r->>'rating')::integer from jsonb_array_elements(p.rating_timeline) r
 where (r->>'at')::timestamptz<=l.start_at order by (r->>'at')::timestamptz desc limit 1),
 'changes',case when l.scoring in ('growth','finalRating') then coalesce((select jsonb_agg(r order by (r->>'at')::timestamptz)
 from jsonb_array_elements(p.rating_timeline) r where (r->>'at')::timestamptz>l.start_at
 and (r->>'at')::timestamptz<=l.end_at),'[]'::jsonb) end)
 else '{}'::jsonb end
 order by lower(p.atcoder_username)) from league_members m join profiles p on p.id=m.user_id where m.league_id=l.id),'[]'::jsonb),
 'contests',coalesce((select jsonb_agg(to_jsonb(c) order by c.start_at,c.contest_slug) from contests c
 where c.start_at>=l.start_at and c.start_at<l.end_at and c.contest_type=any(l.types)),'[]'::jsonb),
 'performances',coalesce((select jsonb_agg(to_jsonb(p)) from league_members m join performances p using(user_id)
 join contests c using(contest_slug) where m.league_id=l.id and p.is_rated
 and c.start_at>=l.start_at and c.start_at<l.end_at and c.contest_type=any(l.types)),'[]'::jsonb),
 'history',coalesce((select jsonb_agg(to_jsonb(a)||jsonb_build_object('target',t.atcoder_username,'actor',p.atcoder_username) order by a.id)
 from league_audit_logs a join profiles p on p.id=a.actor_user_id join profiles t on t.id=a.target_user_id where a.league_id=l.id),'[]'::jsonb),
 'last_sync',(select case when count(*)=count(p.synced_at) then min(p.synced_at) end from league_members m
 join profiles p on p.id=m.user_id where m.league_id=l.id and m.status='active'))
 from leagues l where l.id=lid
$$;


create or replace function public.freeze_leagues(covered_from timestamptz, covered_to timestamptz)
returns integer language plpgsql set search_path=public as $$
declare l leagues; snap jsonb; ranks jsonb; total integer:=0; frozen_at timestamptz;
begin
 for l in select * from leagues where finalized_at is null and end_at<=covered_to and start_at>=covered_from
 order by id for update skip locked loop
  if exists(select 1 from contests c where c.start_at>=l.start_at and c.start_at<l.end_at
   and c.contest_type=any(l.types) and c.results_confirmed_at is null) then continue; end if;
  if exists(select 1 from league_members m join profiles p on p.id=m.user_id
    where m.league_id=l.id and m.status='active' and
    (p.synced_at is null or p.synced_at < greatest(l.end_at,(select max(c.results_confirmed_at) from contests c
    where c.start_at>=l.start_at and c.start_at<l.end_at and c.contest_type=any(l.types))))) then continue; end if;
  if exists(select 1 from league_members m join contest_rated_members e using(user_id)
   join contests c using(contest_slug) where m.league_id=l.id and m.status='active'
   and c.start_at>=l.start_at and c.start_at<l.end_at and c.contest_type=any(l.types)
   and not exists(select 1 from performances p where p.user_id=m.user_id and p.contest_slug=c.contest_slug
    and p.is_rated and p.fetched_at>=c.results_confirmed_at)) then continue; end if;
  if l.scoring in ('growth','handicap','difference','penalty','finalRating') and exists(
    select 1 from league_members m join profiles p on p.id=m.user_id
    where m.league_id=l.id and m.status='active' and (p.timeline_at is null or p.timeline_at<p.synced_at)
  ) then continue; end if;
  snap:=league_snapshot(l.id);
  ranks:=score_league(snap,l.scoring,l.min_contest_count);
  frozen_at:=clock_timestamp();
  insert into league_final_results values(l.id,snap||jsonb_build_object('rules',to_jsonb(l)-'invite_token_hash'-'password_hash','ranks',ranks),frozen_at);
  update leagues set finalized_at=frozen_at where id=l.id;
  total:=total+1;
  exit when total>=50;
 end loop;
 return total;
end $$;
