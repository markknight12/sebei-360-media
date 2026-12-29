-- SEBEI 360 MEDIA PostgreSQL/Supabase migration schema
-- Run in a Supabase SQL editor after enabling Row Level Security.
create extension if not exists pgcrypto;

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  username text not null unique,
  display_name text not null,
  avatar_url text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.users(id) on delete cascade,
  recipient_id uuid not null references public.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);

create table if not exists public.cloud_files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 180),
  mime_type text not null default 'application/octet-stream',
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  storage_name text not null,
  created_at timestamptz not null default now()
);

alter table public.direct_messages enable row level security;
alter table public.cloud_files enable row level security;

create policy "Users read their direct messages"
on public.direct_messages for select
to authenticated
using (auth.uid() = sender_id or auth.uid() = recipient_id);

create policy "Users send direct messages"
on public.direct_messages for insert
to authenticated
with check (auth.uid() = sender_id);

create policy "Users update their received messages"
on public.direct_messages for update
to authenticated
using (auth.uid() = recipient_id)
with check (auth.uid() = recipient_id);

create policy "Users manage their cloud files"
on public.cloud_files for all
to authenticated
using (auth.uid() = owner_id)
with check (auth.uid() = owner_id);
