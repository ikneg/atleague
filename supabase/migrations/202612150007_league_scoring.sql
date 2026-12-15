alter table public.leagues add column scoring text not null default 'average'
 check (scoring in ('average','exponential','top5','growth','points','handicap','difference','penalty'));

create or replace function public.guard_league() returns trigger language plpgsql set search_path=public as $$
begin
 if old.finalized_at is not null then raise exception 'league_locked'; end if;
 if tg_op='DELETE' then
  if clock_timestamp()>=old.start_at then raise exception 'league_locked'; end if;
  return old;
 end if;
 if clock_timestamp()>=old.start_at and
  (new.name,new.description,new.start_at,new.end_at,new.visibility,new.password_hash,new.min_rating,new.max_rating,new.min_contest_count,new.max_members,new.types,new.scoring,new.owner_id)
  is distinct from (old.name,old.description,old.start_at,old.end_at,old.visibility,old.password_hash,old.min_rating,old.max_rating,old.min_contest_count,old.max_members,old.types,old.scoring,old.owner_id) then
  raise exception 'league_locked';
 end if;
 if clock_timestamp()>=old.end_at and new.invite_token_hash is distinct from old.invite_token_hash then raise exception 'league_locked'; end if;
 return new;
end $$;
create or replace function public.league_list(uid uuid, filters jsonb, offset_rows integer, own boolean default false)
returns jsonb language sql stable set search_path=public as $$
 select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) from (
 select l.id,l.name,l.owner_id=(select id from profiles where auth_user_id=uid) as owned,l.start_at,l.end_at,l.types,l.scoring,l.min_rating,l.max_rating,l.max_members,league_state(l) as state,
 (select count(*) from league_members m where m.league_id=l.id and status='active') as participants
 from leagues l
 where (case when own then l.owner_id=(select id from profiles where auth_user_id=uid) or exists(select 1 from league_members m join profiles p on p.id=m.user_id where m.league_id=l.id and p.auth_user_id=uid and m.self_joined)
 else l.visibility='public' end)
 and strpos(lower(l.name),lower(coalesce(filters->>'name','')))>0
 and (filters->>'state' is null or league_state(l)=filters->>'state')
 and (filters->>'type' is null or filters->>'type'=any(l.types))
 and (filters->>'from' is null or l.end_at>(filters->>'from')::timestamptz)
 and (filters->>'until' is null or l.start_at<(filters->>'until')::timestamptz)
 and (filters->>'rating' is null or (coalesce(l.min_rating,0)<=(filters->>'rating')::integer
 and (l.max_rating is null or l.max_rating>=(filters->>'rating')::integer)))
 and (filters->>'members' is null or (select count(*) from league_members m where m.league_id=l.id and status='active') >= (filters->>'members')::integer)
 order by l.start_at desc,l.id offset greatest(offset_rows,0) limit 21
 ) q
$$;
create or replace function public.manage_league(uid uuid, lid uuid, operation text, payload jsonb)
returns uuid language plpgsql set search_path=public as $$
declare l leagues; p profiles; m league_members; target uuid; token text; rating integer;
begin
 select * into p from profiles where auth_user_id=uid for update;
 if not found then raise exception 'verification_required'; end if;
 uid:=p.id;
 if operation='create' then
  if (select count(*) from leagues where owner_id=uid)>=10 then raise exception 'league_limit'; end if;
 else
  select * into l from leagues where id=lid for update;
  if not found then raise exception 'league_unavailable'; end if;
  if operation not in ('join','withdraw') and l.owner_id<>uid then raise exception 'forbidden'; end if;
 end if;
 if operation in ('create','edit') then
  if payload->>'visibility'='private' then
   if octet_length(coalesce(payload->>'password','')) not between 8 and 72 then raise exception 'invalid_password'; end if;
   token:=extensions.crypt(payload->>'password',extensions.gen_salt('bf',10));
  end if;
  if operation='create' then
   insert into leagues(owner_id,name,description,start_at,end_at,visibility,password_hash,min_rating,max_rating,min_contest_count,max_members,scoring,types)
   values(uid,payload->>'name',payload->>'description',(payload->>'start')::timestamptz,(payload->>'end')::timestamptz,
   payload->>'visibility',token,(payload->>'minRating')::integer,(payload->>'maxRating')::integer,
   (payload->>'minimum')::integer,(payload->>'capacity')::integer,coalesce(payload->>'scoring','average'),array(select jsonb_array_elements_text(payload->'types')))
   returning id into lid;
  else
   update leagues set name=payload->>'name',description=payload->>'description',start_at=(payload->>'start')::timestamptz,
   end_at=(payload->>'end')::timestamptz,visibility=payload->>'visibility',password_hash=token,
   invite_token_hash=case when visibility=payload->>'visibility' then invite_token_hash end,
   min_rating=(payload->>'minRating')::integer,max_rating=(payload->>'maxRating')::integer,
   min_contest_count=(payload->>'minimum')::integer,max_members=(payload->>'capacity')::integer,
   scoring=coalesce(payload->>'scoring',scoring),types=array(select jsonb_array_elements_text(payload->'types'))
   where id=lid and (select count(*) from league_members where league_id=lid and status='active') <= (payload->>'capacity')::integer;
   if not found then raise exception 'capacity'; end if;
  end if;
 elsif operation='delete' then
  delete from leagues where id=lid;
 elsif operation='invite' then
  if l.visibility='public' then raise exception 'invalid_visibility'; end if;
  update leagues set invite_token_hash=hash_token(payload->>'token') where id=lid;
 else
  if clock_timestamp()>=l.end_at or l.finalized_at is not null then raise exception 'league_locked'; end if;
  target:=case when operation='remove' then (payload->>'target')::uuid else uid end;
  if operation='add' then
   insert into profiles(atcoder_username,current_rating) values(payload->>'username',(payload->>'rating')::integer)
   on conflict(lower(atcoder_username)) do nothing;
   select id into target from profiles where lower(atcoder_username)=lower(payload->>'username');
  end if;
  select * into m from league_members where league_id=lid and user_id=target;
  if operation in ('join','add') then
   if m.status='active' and (operation='add' or m.self_joined) then return lid; end if;
   if m.status='removed' or (operation='add' and m.status='withdrawn') then raise exception 'removed'; end if;
   if l.visibility<>'public' and l.owner_id<>uid and
    (l.invite_token_hash is null or l.invite_token_hash is distinct from hash_token(payload->>'token')) then raise exception 'invalid_invite'; end if;
   if l.visibility='private' and l.owner_id<>uid and
    (octet_length(coalesce(payload->>'password','')) not between 8 and 72 or
     extensions.crypt(payload->>'password',l.password_hash) is distinct from l.password_hash) then raise exception 'invalid_password'; end if;
   if m.status='active' then
    update league_members set self_joined=true where league_id=lid and user_id=target;
    return lid;
   end if;
   rating:=(payload->>'rating')::integer;
   update profiles set current_rating=rating,rating_updated_at=clock_timestamp() where id=target;
   if (l.min_rating is not null and (rating is null or rating<l.min_rating)) or
      (l.max_rating is not null and (rating is null or rating>l.max_rating)) then raise exception 'rating'; end if;
   if (select count(*) from league_members where league_id=lid and status='active')>=l.max_members then raise exception 'capacity'; end if;
   insert into league_members(league_id,user_id,rating_at_join,self_joined) values(lid,target,rating,operation='join')
   on conflict(league_id,user_id) do update set status='active',self_joined=true;
   if operation='add' then
    insert into league_audit_logs(league_id,actor_user_id,target_user_id,action) values(lid,uid,target,'add');
   end if;
   if m.status='withdrawn' then
    insert into league_audit_logs(league_id,actor_user_id,target_user_id,action) values(lid,uid,uid,'rejoin');
   end if;
  elsif operation='withdraw' and clock_timestamp()>=l.start_at and m.status='active' then
   update league_members set status='withdrawn',withdrawn_at=clock_timestamp() where league_id=lid and user_id=uid;
   insert into league_audit_logs(league_id,actor_user_id,target_user_id,action) values(lid,uid,uid,'withdraw');
  elsif operation='remove' and m.status in ('active','withdrawn') and length(trim(payload->>'reason')) between 1 and 1000 then
   update league_members set status='removed',removed_at=clock_timestamp() where league_id=lid and user_id=target;
   insert into league_audit_logs(league_id,actor_user_id,target_user_id,action,reason)
   values(lid,uid,target,'remove',trim(payload->>'reason'));
  else raise exception 'invalid_operation';
  end if;
 end if;
 return lid;
end $$;

-- Full rating changes let retroactive leagues use the same baseline for late joiners.
alter table public.profiles add column rating_timeline jsonb, add column timeline_at timestamptz;
create function public.cache_ratings(uid uuid, timeline jsonb, observed timestamptz)
returns void language sql set search_path=public as $$
 update profiles set rating_timeline=timeline,timeline_at=observed
 where id=uid and (timeline_at is null or timeline_at<=observed)
 and jsonb_typeof(timeline)='array'
 and (jsonb_array_length(timeline)>0 or coalesce(current_rating,0)=0)
$$;
revoke execute on function public.cache_ratings(uuid,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.cache_ratings(uuid,jsonb,timestamptz) to service_role;

create or replace function public.league_snapshot(lid uuid) returns jsonb language sql stable set search_path=public as $$
 select jsonb_build_object(
 'members',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('username',p.atcoder_username,'rating',p.current_rating)
 || case when l.scoring in ('growth','handicap','difference','penalty') and p.timeline_at>=l.start_at then
 jsonb_build_object('start_rating',(select (r->>'rating')::integer from jsonb_array_elements(p.rating_timeline) r
 where (r->>'at')::timestamptz<=l.start_at order by (r->>'at')::timestamptz desc limit 1),
 'changes',case when l.scoring='growth' then coalesce((select jsonb_agg(r order by (r->>'at')::timestamptz)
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

-- Score the immutable snapshot. Keep the same tie and eligibility rules as lib/model.ts.
create function public.score_league(snap jsonb, method text, minimum integer)
returns jsonb language sql immutable set search_path=public as $$
 with members as (
   select m->>'user_id' as uid,m->>'status' as status,(m->>'start_rating')::int as initial,
     coalesce((m->'changes'->-1->>'rating')::int,(m->>'start_rating')::int) as ending
   from jsonb_array_elements(snap->'members') m
 ), positions as (
   select uid,rank() over(order by initial desc) as before_rank,rank() over(order by ending desc) as after_rank
   from members where status='active' and initial is not null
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
       when method='exponential' then round(avg(100*power(2::numeric,(p.performance-1200)/400.0))
         filter(where method='exponential'),9)
       when method='growth' then pos.before_rank::numeric/pos.after_rank
       when method='points' then count(p.performance)+coalesce(d.bonus,0)
       when method='handicap' and m.initial is not null then round(coalesce(d.bonus,0),9)
       when method='difference' then avg(p.performance)-m.initial
       when method='penalty' then sum(power(20::float8,(m.initial-p.performance)/100.0)::numeric)
         filter(where method='penalty')
     end as score
   from members m left join results p using(uid) left join positions pos using(uid) left join duels d using(uid)
   group by m.uid,m.status,m.initial,pos.before_rank,pos.after_rank,d.bonus
 ), ranked as (
   select uid,rank() over(order by case when method='penalty' then -score else score end desc) as final_rank
   from stats where status='active' and n>=minimum and score is not null
 )
 select coalesce(jsonb_agg(jsonb_build_object('user_id',uid,'status',status,'performance_sum',s,
   'contest_count',n,'average_performance',s::numeric/nullif(n,0),'score',score,'final_rank',final_rank)),'[]')
 from stats left join ranked using(uid)
$$;
revoke execute on function public.score_league(jsonb,text,integer) from public,anon,authenticated;
grant execute on function public.score_league(jsonb,text,integer) to service_role;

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
  if l.scoring in ('growth','handicap','difference','penalty') and exists(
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
