-- Only for test-db.sh's disposable database. Mock Supabase's base schemas,
-- roles and JWT extraction, then exercise the actual migration under RLS.
create role anon;
create role authenticated;
create role supabase_auth_admin;
create schema auth;
create table auth.users(
  id uuid primary key, email text, email_confirmed_at timestamptz,
  deleted_at timestamptz, banned_until timestamptz, is_anonymous boolean default false
);
create table auth.sessions(id uuid primary key, user_id uuid);
create function auth.jwt() returns jsonb language sql stable as $$
  select current_setting('request.jwt.claims', true)::jsonb;
$$;
create function auth.uid() returns uuid language sql stable as $$
  select (auth.jwt()->>'sub')::uuid;
$$;
create schema storage;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint);
create table storage.objects(bucket_id text, name text, primary key(bucket_id,name));
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant select,insert,update,delete on storage.objects to anon, authenticated;
alter default privileges in schema public grant all on tables to authenticated, anon;
alter default privileges in schema public grant execute on functions to authenticated, anon;

\ir schema.sql

-- Assert a statement either raises a specific denial or is filtered by RLS.
create function pg_temp.denied(command text) returns void language plpgsql as $$
declare affected bigint;
begin
  execute command;
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'Unexpected access: %', command; end if;
exception when insufficient_privilege or check_violation then null;
end;
$$;
create function pg_temp.login(n int, method text default 'otp') returns void language sql as $$
  select set_config('request.jwt.claims',
    jsonb_build_object('sub', id, 'email', email, 'session_id', id,
      'amr', jsonb_build_array(jsonb_build_object('method',method)))::text, false)
  from auth.users where id = md5(n::text)::uuid;
$$;
insert into auth.users(id, email, email_confirmed_at)
select md5(n::text)::uuid, 'person' || n || '@example.test', now()
from generate_series(1,5) n;
insert into auth.sessions select id,id from auth.users;
insert into public.rooms(id,title) values
  (md5('a')::uuid,'Room A'), (md5('b')::uuid,'Room B');
insert into public.members values
  (md5('a')::uuid,'person1@example.test','owner'),
  (md5('b')::uuid,'person2@example.test','owner');
insert into public.items(id,room_id,title,kind,published) values
  (md5('other')::uuid, md5('b')::uuid,'Other task','task',true);

do $$
begin
  assert exists(select from storage.buckets where id='files' and not public and file_size_limit=52428800);
end;
$$;
set role anon;
do $$
begin
  perform pg_temp.denied('select * from public.rooms');
  perform pg_temp.denied('select * from public.members');
  perform pg_temp.denied('select * from public.items');
  perform pg_temp.denied('select public.set_done(md5(''other'')::uuid,true)');
end;
$$;
set role supabase_auth_admin;
do $$
begin
  assert public.allow_invited_signups('{"user":{"email":"PERSON1@example.test"}}') = '{}'::jsonb;
  assert public.allow_invited_signups('{"user":{"email":"person5@example.test"}}') ? 'error';
end;
$$;
reset role;
do $$ begin perform pg_temp.login(1); end; $$;
set role authenticated;
do $$
declare room uuid := md5('a')::uuid;
begin
  assert (select count(*)=1 from public.rooms);
  assert (select count(*)=0 from public.items);
  update public.rooms set welcome='New intro' where id=room;
  assert (select welcome='New intro' from public.rooms);
  insert into public.members values (room,'person3@example.test','viewer'),
    (room,'person4@example.test','viewer');
  update public.members set role='contributor' where email='person4@example.test';
  perform pg_temp.denied('update public.members set role=''owner'' where email=''person3@example.test''');
  perform pg_temp.denied('delete from public.members where role=''owner''');
  perform pg_temp.denied('insert into public.members values(md5(''b'')::uuid,''other@example.test'',''viewer'')');
  perform pg_temp.denied('insert into public.items(room_id,title,kind) values(md5(''b'')::uuid,''Bad'',''task'')');
  perform pg_temp.denied('truncate public.items');
  perform pg_temp.denied('select public.allow_invited_signups(''{}'')');
  insert into public.items(id,room_id,title,kind,published,archived) values
    (md5('open')::uuid,room,'Visible task','task',false,false),
    (md5('draft')::uuid,room,'Draft','task',false,false),
    (md5('old')::uuid,room,'Archived','task',true,false),
    (md5('evidence')::uuid,room,'Evidence','material',true,false);
  update public.items set published=true where id=md5('open')::uuid;
  update public.items set archived=true where id=md5('old')::uuid;
  assert (select count(*)=4 from public.items);
  perform pg_temp.denied('delete from public.items');
  insert into storage.objects values ('files',room||'/'||md5('file')::uuid||'.pdf');
  perform pg_temp.denied('insert into storage.objects values(''files'',md5(''b'')::uuid||''/''||md5(''file'')::uuid||''.pdf'')');
  perform pg_temp.denied('insert into storage.objects values(''files'',md5(''a'')::uuid||''/../file.pdf'')');
  perform pg_temp.denied('select * from storage.objects');
  perform pg_temp.denied('update storage.objects set name=''replacement''');
  perform pg_temp.denied('delete from storage.objects');
  update public.items set data=jsonb_build_object('file',room||'/'||md5('file')::uuid||'.pdf')
    where kind='material';
  perform pg_temp.denied('update public.items set data=jsonb_build_object(''file'',md5(''b'')::uuid||''/''||md5(''file'')::uuid||''.pdf'') where kind=''material''');
end;
$$;

reset role;
do $$ begin perform pg_temp.login(3); end; $$;
set role authenticated;
do $$
begin
  assert (select count(*)=1 from public.members);
  assert (select count(*)=2 from public.items);
  assert exists(select from public.items where data->>'file' is not null);
  perform pg_temp.denied('select * from storage.objects');
  perform pg_temp.denied('insert into storage.objects values(''files'',md5(''a'')::uuid||''/''||md5(''new'')::uuid||''.pdf'')');
  perform pg_temp.denied('select public.set_done(md5(''open'')::uuid,true)');
  perform pg_temp.denied('update public.members set role=''owner''');
  perform pg_temp.denied('update public.items set published=false');
  perform pg_temp.denied('update public.rooms set title=''Changed''');
end;
$$;

reset role;
do $$ begin perform pg_temp.login(4); end; $$;
set role authenticated;
do $$
declare target text;
begin
  assert (public.set_done(md5('open')::uuid,true)).done;
  assert not (public.set_done(md5('open')::uuid,false)).done;
  foreach target in array array['other','draft','old','evidence','missing'] loop
    perform pg_temp.denied(format('select public.set_done(md5(%L)::uuid,true)',target));
  end loop;
  perform pg_temp.denied('update public.items set done=true');
end;
$$;

-- A password-only session does not provide the required email challenge.
reset role;
do $$ begin perform pg_temp.login(1, 'password'); end; $$;
set role authenticated;
do $$ begin assert not exists(select from public.rooms); end; $$;

-- No membership, even with a verified email.
reset role;
do $$ begin perform pg_temp.login(5); end; $$;
set role authenticated;
do $$
begin
  assert not exists(select from public.rooms);
  assert not exists(select from public.items);
  perform pg_temp.denied('insert into public.members values(md5(''a'')::uuid,''person5@example.test'',''viewer'')');
end;
$$;

-- Same JWT after changes to server-side account state or membership.
reset role;
do $$ begin perform pg_temp.login(4); end; $$;
update auth.users set email_confirmed_at=null where id=auth.uid();
set role authenticated;
do $$ begin assert not exists(select from public.items); end; $$;
reset role;
update auth.users set email_confirmed_at=now(), email='person1@example.test' where id=auth.uid();
set role authenticated;
do $$ begin assert not exists(select from public.items); end; $$;
reset role;
update auth.users set email='person4@example.test' where id=auth.uid();
delete from auth.sessions where user_id=auth.uid();
set role authenticated;
do $$ begin assert not exists(select from public.items); end; $$;
reset role;
insert into auth.sessions values(auth.uid(),auth.uid());
do $$ begin perform pg_temp.login(1); end; $$;
set role authenticated;
delete from public.members where email='person4@example.test';
reset role;
do $$ begin perform pg_temp.login(4); end; $$;
set role authenticated;
do $$
begin
  assert not exists(select from public.items);
  assert not exists(select from public.members);
  assert not exists(select from public.rooms);
  perform pg_temp.denied('select public.set_done(md5(''open'')::uuid,true)');
end;
$$;
\echo 'Room database policy tests passed'
