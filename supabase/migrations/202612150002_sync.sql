create function public.claim_sync() returns boolean language plpgsql set search_path=public as $$
begin
 update sync_state set lease_until=clock_timestamp()+interval '3 minutes' where lease_until<=clock_timestamp();
 if not found then return false; end if;
 delete from sync_queue q where not exists(select 1 from league_members m join leagues l on l.id=m.league_id where m.user_id=q.user_id and m.status='active' and l.start_at<=now() and l.finalized_at is null);
 update sync_logs set status='interrupted',finished_at=clock_timestamp() where status='running';
 insert into sync_queue(user_id)
 select distinct m.user_id from league_members m join leagues l on l.id=m.league_id
 where l.start_at<=now() and l.finalized_at is null and m.status='active' on conflict do nothing;
 return true;
end $$;

create function public.store_history(uid uuid, entries jsonb, rating integer, observed timestamptz)
returns void language plpgsql set search_path=public as $$
begin
 insert into performances(user_id,contest_slug,performance,contest_rank,old_rating,new_rating,is_rated,fetched_at)
 select uid,e.contest_slug,e.performance,e.contest_rank,e.old_rating,e.new_rating,e.is_rated,observed
 from jsonb_to_recordset(entries) e(contest_slug text,performance integer,contest_rank integer,old_rating integer,new_rating integer,is_rated boolean)
 on conflict(user_id,contest_slug) do update set performance=excluded.performance,contest_rank=excluded.contest_rank,
 old_rating=excluded.old_rating,new_rating=excluded.new_rating,is_rated=excluded.is_rated,fetched_at=excluded.fetched_at;
 update profiles set current_rating=case when rating_updated_at<=observed then rating else current_rating end,rating_updated_at=greatest(rating_updated_at,observed),synced_at=observed where id=uid;
 update sync_queue set due_at=greatest(date_trunc('hour',observed)+interval '1 hour',clock_timestamp()) where user_id=uid;
end $$;

create function public.freeze_leagues(covered_from timestamptz, covered_to timestamptz)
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
  snap:=league_snapshot(l.id);
  with stats as (
   select m->>'user_id' as user_id,m->>'status' as status,count(p) as n,coalesce(sum((p->>'performance')::bigint),0) as s
   from jsonb_array_elements(snap->'members') m left join jsonb_array_elements(snap->'performances') p
   on p->>'user_id'=m->>'user_id' group by 1,2
  )
  select coalesce(jsonb_agg(jsonb_build_object('user_id',a.user_id,'status',a.status,'performance_sum',a.s,
   'contest_count',a.n,'average_performance',a.s::numeric/nullif(a.n,0),'final_rank',
   case when a.status='active' and a.n>=l.min_contest_count then
    1+(select count(*) from stats b where b.status='active' and b.n>=l.min_contest_count and b.s*a.n>a.s*b.n) end)),'[]')
  into ranks from stats a;
  frozen_at:=clock_timestamp();
  insert into league_final_results values(l.id,snap||jsonb_build_object('rules',to_jsonb(l)-'invite_token_hash'-'password_hash','ranks',ranks),frozen_at);
  update leagues set finalized_at=frozen_at where id=l.id;
  total:=total+1;
  exit when total>=50;
 end loop;
 return total;
end $$;

revoke execute on function public.claim_sync(),public.store_history(uuid,jsonb,integer,timestamptz),public.freeze_leagues(timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.claim_sync(),public.store_history(uuid,jsonb,integer,timestamptz),public.freeze_leagues(timestamptz,timestamptz) to service_role;

alter table public.sync_state add column catalog_from timestamptz, add column catalog_page integer not null default 2,
 add column catalog_floor timestamptz;
alter table public.contests add column results_checked_at timestamptz;
create function public.contests_to_confirm() returns setof public.contests language sql stable set search_path=public as $$
 select c.* from contests c where c.results_confirmed_at is null and c.end_at<=now() and exists(
 select 1 from leagues l where l.finalized_at is null and l.end_at<=now()
 and c.start_at>=l.start_at and c.start_at<l.end_at and c.contest_type=any(l.types))
 order by c.results_checked_at nulls first,c.end_at limit 5
$$;
revoke execute on function public.contests_to_confirm() from public,anon,authenticated;
grant execute on function public.contests_to_confirm() to service_role;

create table public.contest_rated_members (
 contest_slug text references public.contests on delete cascade,
 user_id uuid references public.profiles, primary key(contest_slug,user_id)
);
alter table public.contest_rated_members enable row level security;
revoke all on public.contest_rated_members from anon,authenticated;
grant select,insert,update,delete on public.contest_rated_members to service_role;

create function public.confirm_contest(slug text, usernames text[]) returns void language plpgsql set search_path=public as $$
begin
 insert into contest_rated_members(contest_slug,user_id)
 select slug,id from profiles where lower(atcoder_username)=any(usernames) on conflict do nothing;
 update contests set results_confirmed_at=clock_timestamp() where contest_slug=slug and results_confirmed_at is null;
end $$;
revoke execute on function public.confirm_contest(text,text[]) from public,anon,authenticated;
grant execute on function public.confirm_contest(text,text[]) to service_role;
