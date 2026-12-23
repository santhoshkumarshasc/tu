-- Tamil Ulagam SMP — Voting Database Schema for Supabase (PostgreSQL)
-- Run this script once in your Supabase Dashboard -> SQL Editor.
-- Note: Only HMAC-hashed voter identifiers are stored (never raw IP addresses or emails).

create table if not exists public.poll_votes (
  poll_id text not null check (poll_id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  vote_id text not null check (vote_id ~ '^v_[a-zA-Z0-9_-]{6,64}$'),
  option_id text not null check (option_id ~ '^[a-zA-Z0-9_-]{1,32}$'),
  updated_at timestamptz not null default now(),
  primary key (poll_id, vote_id)
);

create index if not exists idx_poll_votes_poll_id on public.poll_votes (poll_id);
create index if not exists idx_poll_votes_poll_option on public.poll_votes (poll_id, option_id);

create table if not exists public.poll_vote_aliases (
  poll_id text not null check (poll_id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  identity_key text not null check (identity_key ~ '^(ip|ck|uid|dc):[a-f0-9]{64}$'),
  vote_id text not null check (vote_id ~ '^v_[a-zA-Z0-9_-]{6,64}$'),
  updated_at timestamptz not null default now(),
  primary key (poll_id, identity_key)
);

create index if not exists idx_poll_vote_aliases_vote_id on public.poll_vote_aliases (poll_id, vote_id);

create table if not exists public.poll_vote_history (
  id text primary key check (char_length(id) <= 64),
  poll_id text not null check (poll_id ~ '^[a-zA-Z0-9_-]{1,128}$'),
  option_id text not null check (option_id ~ '^[a-zA-Z0-9_-]{1,32}$'),
  previous_option_id text check (previous_option_id is null or previous_option_id ~ '^[a-zA-Z0-9_-]{1,32}$'),
  action text not null check (action in ('cast', 'switched')),
  voter_kind text not null check (voter_kind in ('google', 'discord', 'web')),
  voter_label text not null check (char_length(voter_label) <= 40),
  voted_at timestamptz not null default now()
);

create index if not exists idx_poll_vote_history_poll_time on public.poll_vote_history (poll_id, voted_at desc);

-- Enable Row Level Security (RLS) on all voting tables.
alter table public.poll_votes enable row level security;
alter table public.poll_vote_aliases enable row level security;
alter table public.poll_vote_history enable row level security;

-- NOTE:
-- Recommended for production: set SUPABASE_SECRET_KEY in your server environment
-- (Settings -> Secrets) so only your backend server bypasses RLS, and omit the
-- anon policies below.
--
-- If you only configure NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (anon/publishable key),
-- uncomment and run the policies below so your server can read/write votes via REST:
/*
drop policy if exists "poll_votes_select" on public.poll_votes;
create policy "poll_votes_select" on public.poll_votes for select using (true);
drop policy if exists "poll_votes_insert" on public.poll_votes for insert with check (true);
drop policy if exists "poll_votes_update" on public.poll_votes for update using (true) with check (true);
drop policy if exists "poll_votes_delete" on public.poll_votes for delete using (true);

drop policy if exists "poll_vote_aliases_select" on public.poll_vote_aliases;
create policy "poll_vote_aliases_select" on public.poll_vote_aliases for select using (true);
drop policy if exists "poll_vote_aliases_insert" on public.poll_vote_aliases for insert with check (true);
drop policy if exists "poll_vote_aliases_update" on public.poll_vote_aliases for update using (true) with check (true);
drop policy if exists "poll_vote_aliases_delete" on public.poll_vote_aliases for delete using (true);

drop policy if exists "poll_vote_history_select" on public.poll_vote_history;
create policy "poll_vote_history_select" on public.poll_vote_history for select using (true);
drop policy if exists "poll_vote_history_insert" on public.poll_vote_history for insert with check (true);
drop policy if exists "poll_vote_history_delete" on public.poll_vote_history for delete using (true);
*/
