alter table public.profiles
 drop constraint profiles_atcoder_username_check,
 add constraint profiles_atcoder_username_check check (atcoder_username ~ '^[A-Za-z0-9_]{3,16}$');
