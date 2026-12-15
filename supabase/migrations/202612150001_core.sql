create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table public.profiles (
 id uuid primary key default gen_random_uuid(), auth_user_id uuid unique references auth.users,
 atcoder_username text not null check (atcoder_username ~ '^[A-Za-z0-9]{3,16}$'),
 atcoder_verified_at timestamptz,
 check ((auth_user_id is null) = (atcoder_verified_at is null)),
 current_rating integer check (current_rating >= 0),
 rating_updated_at timestamptz not null default now(),
 synced_at timestamptz
);
create unique index profiles_atcoder_identity on public.profiles(lower(atcoder_username));
create table public.leagues (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.profiles,
 name text not null check (length(trim(name)) between 1 and 100),
 description text not null check (length(description)<=5000),
 start_at timestamptz not null, end_at timestamptz not null,
 visibility text not null check (visibility in ('public','unlisted','private')),
 password_hash text, invite_token_hash text,
 min_rating integer check(min_rating>=0), max_rating integer check(max_rating>=0),
 min_contest_count integer not null check(min_contest_count>0),
 max_members integer not null check(max_members between 1 and 100),
 types text[] not null check(cardinality(types) between 1 and 3 and types <@ array['ABC','ARC','AGC']),
 finalized_at timestamptz, created_at timestamptz not null default now(),
 check (end_at>start_at and (max_rating is null or min_rating is null or min_rating<=max_rating)),
 check ((visibility='private')=(password_hash is not null))
);
create index leagues_owner on public.leagues(owner_id);
create index leagues_public_start on public.leagues(start_at,id) where visibility='public';
create table public.league_members (
 league_id uuid references public.leagues on delete cascade, user_id uuid references public.profiles,
 joined_at timestamptz not null default now(), rating_at_join integer,
 self_joined boolean not null default true,
 status text not null default 'active' check(status in ('active','withdrawn','removed')),
 withdrawn_at timestamptz, removed_at timestamptz, primary key(league_id,user_id)
);
create index league_members_user on public.league_members(user_id);
create table public.contests (
 contest_slug text primary key check(contest_slug ~ '^[a-z0-9][a-z0-9_-]{0,79}$'),
 contest_name text not null, contest_type text not null check(contest_type in ('ABC','ARC','AGC')),
 start_at timestamptz not null, end_at timestamptz not null check(end_at>start_at),
 results_confirmed_at timestamptz
);
create index contests_start on public.contests(start_at);
create table public.performances (
 user_id uuid references public.profiles, contest_slug text references public.contests,
 performance integer not null, contest_rank integer not null check(contest_rank>0),
 old_rating integer not null, new_rating integer not null, is_rated boolean not null,
 fetched_at timestamptz not null default now(), primary key(user_id,contest_slug)
);
create table public.verification_tokens (
 id uuid primary key default gen_random_uuid(), user_id uuid not null unique references auth.users,
 atcoder_username text not null, token_hash text not null,
 created_at timestamptz not null default now(), expires_at timestamptz not null,
 consumed_at timestamptz, last_attempt_at timestamptz
);
create table public.league_audit_logs (
 id bigint generated always as identity primary key, league_id uuid not null references public.leagues on delete cascade,
 actor_user_id uuid not null references public.profiles, target_user_id uuid not null references public.profiles,
 action text not null check(action in ('withdraw','remove','rejoin','add')), reason text, created_at timestamptz not null default now()
);
create index league_audit_league on public.league_audit_logs(league_id,id);
create table public.league_final_results (
 league_id uuid primary key references public.leagues, snapshot jsonb not null, finalized_at timestamptz not null
);
create table public.sync_logs (
 id bigint generated always as identity primary key, started_at timestamptz not null default now(),
 finished_at timestamptz, status text not null default 'running', processed_users integer not null default 0,
 failed_users integer not null default 0, error_summary text
);
create table public.sync_queue (
 user_id uuid primary key references public.profiles, due_at timestamptz not null default now()
);
create index sync_queue_due on public.sync_queue(due_at);
create table public.sync_state (
 singleton boolean primary key default true check(singleton), lease_until timestamptz not null default '-infinity',
 catalog_at timestamptz
);
insert into public.sync_state default values;
do $$
declare t text;
begin
 foreach t in array array['profiles','leagues','league_members','contests','performances','verification_tokens',
 'league_audit_logs','league_final_results','sync_logs','sync_queue','sync_state'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon, authenticated',t);
 end loop;
end $$;

create function public.hash_token(value text) returns text language sql immutable strict set search_path='' as $$
 select encode(extensions.digest(value,'sha256'),'hex')
$$;

create function public.guard_league() returns trigger language plpgsql set search_path=public as $$
begin
 if old.finalized_at is not null then raise exception 'league_locked'; end if;
 if tg_op='DELETE' then
  if clock_timestamp()>=old.start_at then raise exception 'league_locked'; end if;
  return old;
 end if;
 if clock_timestamp()>=old.start_at and
  (new.name,new.description,new.start_at,new.end_at,new.visibility,new.password_hash,new.min_rating,new.max_rating,new.min_contest_count,new.max_members,new.types,new.owner_id)
  is distinct from (old.name,old.description,old.start_at,old.end_at,old.visibility,old.password_hash,old.min_rating,old.max_rating,old.min_contest_count,old.max_members,old.types,old.owner_id) then
  raise exception 'league_locked';
 end if;
 if clock_timestamp()>=old.end_at and new.invite_token_hash is distinct from old.invite_token_hash then raise exception 'league_locked'; end if;
 return new;
end $$;
create trigger guard_league before update or delete on public.leagues for each row execute function public.guard_league();

create function public.issue_verification(uid uuid, username text, code text) returns boolean language plpgsql set search_path=public as $$
begin
 if exists(select 1 from profiles where auth_user_id=uid) then return false; end if;
 insert into verification_tokens(user_id,atcoder_username,token_hash,expires_at)
 values(uid,username,hash_token(code),clock_timestamp()+interval '30 minutes')
 on conflict(user_id) do update set id=gen_random_uuid(),atcoder_username=excluded.atcoder_username,
 token_hash=excluded.token_hash,created_at=clock_timestamp(),expires_at=excluded.expires_at,consumed_at=null
 where verification_tokens.created_at<=clock_timestamp()-interval '1 minute';
 return found;
end $$;

create function public.claim_verification(uid uuid) returns setof public.verification_tokens language sql set search_path=public as $$
 update verification_tokens set last_attempt_at=clock_timestamp()
 where user_id=uid and consumed_at is null and expires_at>clock_timestamp()
 and (last_attempt_at is null or last_attempt_at<=clock_timestamp()-interval '30 seconds') returning *
$$;

create function public.complete_verification(uid uuid, token_id uuid, proof_hash text, username text, rating integer)
returns boolean language plpgsql set search_path=public as $$
begin
 update verification_tokens set consumed_at=clock_timestamp()
 where id=token_id and user_id=uid and consumed_at is null and expires_at>clock_timestamp()
 and token_hash=proof_hash and lower(atcoder_username)=lower(username);
 if not found then return false; end if;
 insert into profiles(auth_user_id,atcoder_username,current_rating,atcoder_verified_at)
 values(uid,username,rating,clock_timestamp())
 on conflict(lower(atcoder_username)) do update set auth_user_id=excluded.auth_user_id,
 atcoder_verified_at=excluded.atcoder_verified_at,current_rating=excluded.current_rating,rating_updated_at=clock_timestamp()
 where profiles.auth_user_id is null;
 if not found then raise exception 'already_linked'; end if;
 return true;
end $$;

create function public.manage_league(uid uuid, lid uuid, operation text, payload jsonb)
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
  if (payload->>'start')::timestamptz<=clock_timestamp() then raise exception 'invalid_start'; end if;
  if operation='create' then
   insert into leagues(owner_id,name,description,start_at,end_at,visibility,password_hash,min_rating,max_rating,min_contest_count,max_members,types)
   values(uid,payload->>'name',payload->>'description',(payload->>'start')::timestamptz,(payload->>'end')::timestamptz,
   payload->>'visibility',token,(payload->>'minRating')::integer,(payload->>'maxRating')::integer,
   (payload->>'minimum')::integer,(payload->>'capacity')::integer,array(select jsonb_array_elements_text(payload->'types')))
   returning id into lid;
  else
   update leagues set name=payload->>'name',description=payload->>'description',start_at=(payload->>'start')::timestamptz,
   end_at=(payload->>'end')::timestamptz,visibility=payload->>'visibility',password_hash=token,
   invite_token_hash=case when visibility=payload->>'visibility' then invite_token_hash end,
   min_rating=(payload->>'minRating')::integer,max_rating=(payload->>'maxRating')::integer,
   min_contest_count=(payload->>'minimum')::integer,max_members=(payload->>'capacity')::integer,
   types=array(select jsonb_array_elements_text(payload->'types'))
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

create function public.league_state(l public.leagues) returns text language sql stable set search_path=public as $$
 select case when l.finalized_at is not null then 'finished' when now()>=l.end_at then 'pending'
 when now()>=l.start_at then 'running' else 'upcoming' end
$$;

create function public.league_list(uid uuid, filters jsonb, offset_rows integer, own boolean default false)
returns jsonb language sql stable set search_path=public as $$
 select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) from (
 select l.id,l.name,l.owner_id=(select id from profiles where auth_user_id=uid) as owned,l.start_at,l.end_at,l.types,l.min_rating,l.max_rating,l.max_members,league_state(l) as state,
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

create function public.league_snapshot(lid uuid) returns jsonb language sql stable set search_path=public as $$
 select jsonb_build_object(
 'members',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('username',p.atcoder_username,'rating',p.current_rating)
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

create function public.league_detail(uid uuid, lid uuid, token text) returns jsonb language plpgsql stable set search_path=public as $$
declare l leagues; membership text; access_data boolean; result jsonb; metadata jsonb;
begin
 uid:=(select id from profiles where auth_user_id=uid);
 select * into l from leagues where id=lid;
 if not found then return null; end if;
 select status into membership from league_members where league_id=lid and user_id=uid and self_joined;
 if l.visibility<>'public' and uid is distinct from l.owner_id and coalesce(membership,'')<>'active' and
 (l.invite_token_hash is null or l.invite_token_hash is distinct from hash_token(token)) then return null; end if;
 access_data:=l.visibility<>'private' or uid is not distinct from l.owner_id or coalesce(membership,'')='active';
 metadata:=to_jsonb(l)-'password_hash'-'invite_token_hash';
 if access_data then
  if l.finalized_at is null then result:=league_snapshot(lid);
  else select snapshot into result from league_final_results where league_id=lid; end if;
 end if;
 return jsonb_build_object('league',metadata,'data',result,'state',league_state(l),'membership',membership,
 'owner',(select atcoder_username from profiles where id=l.owner_id),
 'is_owner',uid is not distinct from l.owner_id,
 'participants',(select count(*) from league_members where league_id=lid and status='active'));
end $$;

revoke execute on function public.hash_token(text), public.guard_league(), public.issue_verification(uuid,text,text),
 public.claim_verification(uuid), public.complete_verification(uuid,uuid,text,text,integer),
 public.manage_league(uuid,uuid,text,jsonb), public.league_state(public.leagues),
 public.league_list(uuid,jsonb,integer,boolean), public.league_snapshot(uuid), public.league_detail(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.hash_token(text), public.guard_league(), public.issue_verification(uuid,text,text),
 public.claim_verification(uuid), public.complete_verification(uuid,uuid,text,text,integer),
 public.manage_league(uuid,uuid,text,jsonb), public.league_state(public.leagues),
 public.league_list(uuid,jsonb,integer,boolean), public.league_snapshot(uuid), public.league_detail(uuid,uuid,text) to service_role;

alter table public.profiles add column last_join_attempt timestamptz;
create function public.reserve_join(uid uuid) returns boolean language plpgsql set search_path=public as $$
begin
 update profiles set last_join_attempt=clock_timestamp() where auth_user_id=uid
 and (last_join_attempt is null or last_join_attempt<=clock_timestamp()-interval '10 seconds');
 return found;
end $$;
revoke execute on function public.reserve_join(uuid) from public,anon,authenticated;
grant execute on function public.reserve_join(uuid) to service_role;

grant select, insert, update, delete on public.profiles, public.leagues, public.league_members, public.contests,
 public.performances, public.verification_tokens, public.league_audit_logs, public.league_final_results,
 public.sync_logs, public.sync_queue, public.sync_state to service_role;
grant usage,select on sequence public.league_audit_logs_id_seq, public.sync_logs_id_seq to service_role;
