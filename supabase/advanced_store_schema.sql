-- Tamil Ulagam SMP — Advanced Server Data Store Mirror Schema for Supabase (PostgreSQL)
-- Optional: Run this in Supabase Dashboard -> SQL Editor if you want all server data stores
-- (login users, synced leaderboard, verification roster summary, poll alerts) mirrored to Supabase.

create table if not exists public.portal_store_snapshots (
  store_key text primary key check (store_key ~ '^[a-z0-9_-]{2,64}$'),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.portal_store_snapshots enable row level security;

-- Recommended: Set SUPABASE_SECRET_KEY in .env.supabase (or Settings -> Secrets)
-- so only your backend server accesses portal_store_snapshots.
-- If you only use SUPABASE_PUBLISHABLE_KEY, uncomment the policies below:
/*
drop policy if exists "portal_store_snapshots_select" on public.portal_store_snapshots;
create policy "portal_store_snapshots_select" on public.portal_store_snapshots for select using (true);
drop policy if exists "portal_store_snapshots_insert" on public.portal_store_snapshots;
create policy "portal_store_snapshots_insert" on public.portal_store_snapshots for insert with check (true);
drop policy if exists "portal_store_snapshots_update" on public.portal_store_snapshots;
create policy "portal_store_snapshots_update" on public.portal_store_snapshots for update using (true) with check (true);
*/
