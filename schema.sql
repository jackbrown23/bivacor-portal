-- Run once on a fresh Supabase project as postgres. No customer data or
-- initial access grants live here. See README for the one-time owner setup.
begin;
create schema room_private;
revoke all on schema room_private from public, anon, authenticated;
grant usage on schema room_private to authenticated;

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> ''),
  welcome text not null default ''
);

create table public.members (
  room_id uuid not null references public.rooms,
  email text not null check (email = lower(btrim(email)) and email like '%@%'),
  role text not null check (role in ('owner', 'viewer', 'contributor')),
  primary key (room_id, email)
);
create index members_by_email on public.members (email);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms,
  kind text not null check (kind in ('material', 'task', 'requirement', 'meeting')),
  title text not null check (btrim(title) <> ''),
  data jsonb not null default '{}' check (jsonb_typeof(data) = 'object'),
  published boolean not null default false,
  archived boolean not null default false,
  done boolean not null default false,
  updated_at timestamptz not null default now(),
  -- Keep the signing endpoint's object path bound to this room.
  check (data->>'file' is null or (
    kind = 'material' and data->>'file' ~
      ('^' || room_id::text || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.][a-z0-9]{1,12}$')
  ))
);
create index items_by_room on public.items (room_id, updated_at desc);

create function room_private.stamp_item() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and
     (new.id, new.room_id, new.kind) is distinct from (old.id, old.room_id, old.kind)
  then
    raise exception 'An item cannot change room, identifier or type';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
create trigger stamp before insert or update on public.items
for each row execute function room_private.stamp_item();

-- Enable this Before User Created hook in Authentication. A membership
-- permits the email sign-in process, but is never proof of identity.
create function public.allow_invited_signups(event jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when exists (
    select from public.members where email = lower(event->'user'->>'email')
  ) then '{}'::jsonb
  else '{"error":{"http_code":403,"message":"Unable to create account"}}'::jsonb end;
$$;
revoke all on function public.allow_invited_signups from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.allow_invited_signups to supabase_auth_admin;

-- Do not trust a browser-supplied email, mutable metadata, or a stale
-- token from before an email change, session removal, or access revocation.
create function room_private.verified_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(u.email)
  from auth.users u join auth.sessions s on s.user_id = u.id
  where u.id = auth.uid()
    and s.id::text = auth.jwt()->>'session_id'
    -- Require an email challenge, including for accounts with a password.
    and (auth.jwt()->'amr' @> '[{"method":"otp"}]'::jsonb
      or auth.jwt()->'amr' @> '[{"method":"magiclink"}]'::jsonb)
    and lower(u.email) = lower(auth.jwt()->>'email')
    and u.email_confirmed_at is not null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now())
    and not u.is_anonymous;
$$;

-- Read membership outside the members policy to avoid recursive RLS.
create function room_private.room_role(target uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.members
  where room_id = target and email = room_private.verified_email();
$$;
revoke all on all functions in schema room_private from public, anon, authenticated;
grant execute on function room_private.verified_email(), room_private.room_role(uuid)
  to authenticated;

alter table public.rooms enable row level security;
alter table public.members enable row level security;
alter table public.items enable row level security;

-- Remove Supabase default grants, including TRUNCATE (which bypasses RLS).
revoke all on public.rooms, public.members, public.items from public, anon, authenticated;
grant select on public.rooms, public.members, public.items to authenticated;
grant update(title, welcome) on public.rooms to authenticated;
grant insert, update, delete on public.members to authenticated;
grant insert, update on public.items to authenticated;

create policy read_room on public.rooms for select to authenticated
  using (room_private.room_role(id) is not null);
create policy edit_room on public.rooms for update to authenticated
  using (room_private.room_role(id) = 'owner');

create policy read_members on public.members for select to authenticated
  using (email = (select room_private.verified_email()) or room_private.room_role(room_id) = 'owner');
-- Only SQL setup may add, promote, demote or remove owners.
create policy manage_buyers on public.members for all to authenticated
  using (role <> 'owner' and room_private.room_role(room_id) = 'owner')
  with check (role <> 'owner' and room_private.room_role(room_id) = 'owner');

create policy read_items on public.items for select to authenticated
  using (room_private.room_role(room_id) = 'owner'
    or (published and not archived and room_private.room_role(room_id) in ('viewer', 'contributor')));
create policy add_item on public.items for insert to authenticated
  with check (room_private.room_role(room_id) = 'owner');
create policy edit_item on public.items for update to authenticated
  using (room_private.room_role(room_id) = 'owner');

-- Buyers never receive direct UPDATE access. Scope the single permitted
-- mutation and its response to a currently visible task.
create function public.set_done(item_id uuid, value boolean) returns public.items
language plpgsql security definer set search_path = '' as $$
declare
  result public.items;
begin
  update public.items set done = value
  where id = item_id and kind = 'task' and published and not archived
    and room_private.room_role(room_id) in ('owner', 'contributor')
  returning * into result;
  if not found then
    raise exception 'Task unavailable' using errcode = '42501';
  end if;
  return result;
end;
$$;
revoke all on function public.set_done from public, anon, authenticated;
grant execute on function public.set_done to authenticated;

insert into storage.buckets(id, name, public, file_size_limit)
values ('files', 'files', false, 52428800);

-- Upload only. No overwrite, delete, list, download or client signing
-- policy. The server signs short-lived links after a user-scoped item read.
create policy upload_room_file on storage.objects for insert to authenticated
  with check (
    bucket_id = 'files'
    and name ~ '^[^/]+/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.][a-z0-9]{1,12}$'
    and exists (
      select from public.rooms r
      where r.id::text = split_part(name, '/', 1) and room_private.room_role(r.id) = 'owner'
    )
  );
commit;
