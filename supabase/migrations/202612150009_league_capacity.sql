create or replace function public.guard_league() returns trigger language plpgsql set search_path=public as $$
begin
 if tg_op='DELETE' then
  if old.finalized_at is not null or clock_timestamp()>=old.start_at then raise exception 'league_locked'; end if;
  return old;
 end if;
 if old.finalized_at is not null and
  (to_jsonb(new)-'max_members') is distinct from (to_jsonb(old)-'max_members') then
  raise exception 'league_locked';
 end if;
 if clock_timestamp()>=old.start_at and
  (new.name,new.description,new.start_at,new.end_at,new.visibility,new.password_hash,new.min_rating,new.max_rating,new.min_contest_count,new.types,new.scoring,new.owner_id)
  is distinct from (old.name,old.description,old.start_at,old.end_at,old.visibility,old.password_hash,old.min_rating,old.max_rating,old.min_contest_count,old.types,old.scoring,old.owner_id) then
  raise exception 'league_locked';
 end if;
 if clock_timestamp()>=old.end_at and new.invite_token_hash is distinct from old.invite_token_hash then raise exception 'league_locked'; end if;
 return new;
end $$;

create function public.set_league_capacity(uid uuid, lid uuid, capacity integer)
returns void language plpgsql set search_path=public as $$
begin
 if capacity is null or capacity not between 1 and 100 then
  raise exception 'invalid_capacity';
 end if;

 -- Serialize capacity changes with joins, which take the same league row lock.
 perform l.id from leagues l join profiles p on p.id=l.owner_id
 where l.id=lid and p.auth_user_id=uid for update of l;
 if not found then raise exception 'forbidden'; end if;

 if capacity < (select count(*) from league_members where league_id=lid and status='active') then
  raise exception 'capacity';
 end if;
 update leagues set max_members=capacity where id=lid;
end $$;
revoke execute on function public.set_league_capacity(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.set_league_capacity(uuid,uuid,integer) to service_role;
