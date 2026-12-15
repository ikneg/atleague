create function public.cache_performances(uid uuid, entries jsonb, observed timestamptz)
returns void language sql set search_path=public as $$
 insert into performances(user_id,contest_slug,performance,contest_rank,old_rating,new_rating,is_rated,fetched_at)
 select uid,e.contest_slug,e.performance,e.contest_rank,e.old_rating,e.new_rating,e.is_rated,observed
 from jsonb_to_recordset(entries) e(contest_slug text,performance integer,contest_rank integer,old_rating integer,new_rating integer,is_rated boolean)
 on conflict(user_id,contest_slug) do update set performance=excluded.performance,contest_rank=excluded.contest_rank,
 old_rating=excluded.old_rating,new_rating=excluded.new_rating,is_rated=excluded.is_rated,fetched_at=excluded.fetched_at
 where performances.fetched_at <= excluded.fetched_at;
$$;
revoke execute on function public.cache_performances(uuid,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.cache_performances(uuid,jsonb,timestamptz) to service_role;

create or replace function public.store_history(uid uuid, entries jsonb, rating integer, observed timestamptz)
returns void language plpgsql set search_path=public as $$
begin
 perform cache_performances(uid,entries,observed);
 update profiles set current_rating=case when rating_updated_at<=observed then rating else current_rating end,
  rating_updated_at=greatest(rating_updated_at,observed),synced_at=greatest(synced_at,observed) where id=uid;
 update sync_queue set due_at=greatest(date_trunc('hour',observed)+interval '1 hour',clock_timestamp()) where user_id=uid;
end $$;
