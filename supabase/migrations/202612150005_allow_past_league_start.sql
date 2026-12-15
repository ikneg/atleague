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
