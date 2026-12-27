-- ============================================================================
-- KZG 会员站 v1 Supabase 数据库结构与 RLS 策略
-- 适用于 PostgreSQL / Supabase SQL Editor 直接执行
-- 原则：三张表全部启用 RLS；匿名用户无任何读写权限；用户仅能访问自己的行
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. profiles（用户资料表）
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (display_name is null or char_length(trim(display_name)) <= 30),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

revoke all on table public.profiles from anon;
grant select, update on table public.profiles to authenticated;

drop policy if exists "read own profile" on public.profiles;
create policy "read own profile"
on public.profiles
for select
to authenticated
using (id = auth.uid());

drop policy if exists "update own profile" on public.profiles;
create policy "update own profile"
on public.profiles
for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

-- 注册新用户时自动创建 profile 行
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id)
  values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row
execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 2. leads（开通意向登记表）
-- ----------------------------------------------------------------------------
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 30),
  email text not null check (char_length(trim(email)) between 3 and 254),
  wechat text not null check (char_length(trim(wechat)) between 1 and 64),
  tier text not null check (tier in ('half_year', 'annual')),
  interests text[] not null default '{}' check (interests <@ array['macro', 'industry', 'global']::text[]),
  message text check (message is null or char_length(message) <= 200),
  source text check (source is null or char_length(source) <= 64),
  consent_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new', 'contacted', 'closed')),
  created_at timestamptz not null default now(),
  unique (user_id, tier)
);

create index if not exists leads_user_id_created_at_idx
  on public.leads (user_id, created_at desc);

alter table public.leads enable row level security;

revoke all on table public.leads from anon;
grant select, insert on table public.leads to authenticated;

drop policy if exists "read own leads" on public.leads;
create policy "read own leads"
on public.leads
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "insert own leads" on public.leads;
create policy "insert own leads"
on public.leads
for insert
to authenticated
with check (user_id = auth.uid() and status = 'new');

-- 不开放前端 update / delete 策略，状态变更由运营在 Supabase 后台执行

-- ----------------------------------------------------------------------------
-- 3. posts（专享区内容表）
-- 专享正文仅存表并由 RLS 鉴权，不写入前端静态源码
-- ----------------------------------------------------------------------------
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 120),
  summary text not null check (char_length(trim(summary)) between 1 and 400),
  body text not null,
  category text not null check (category in ('macro', 'industry', 'global')),
  access_level text not null check (access_level in ('registered', 'lead')),
  is_published boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists posts_published_idx
  on public.posts (is_published, published_at desc);

alter table public.posts enable row level security;

revoke all on table public.posts from anon;
grant select on table public.posts to authenticated;

drop policy if exists "read allowed posts" on public.posts;
create policy "read allowed posts"
on public.posts
for select
to authenticated
using (
  is_published
  and (
    access_level = 'registered'
    or exists (
      select 1
      from public.leads
      where leads.user_id = auth.uid()
    )
  )
);
