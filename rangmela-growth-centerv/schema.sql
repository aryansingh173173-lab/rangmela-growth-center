-- Rangmela Growth Center: Supabase / Postgres schema
-- Paste this whole file into Supabase → SQL Editor → Run. Safe to run more than once.

create table if not exists campaigns (
  id text primary key,
  name text not null,
  channel text,
  audience text,
  objective text,
  owner text,
  planned_start timestamptz,
  planned_end timestamptz,
  budget_inr numeric,
  status text default 'active',
  notes text default '',
  source text,
  updated_at timestamptz default now()
);

create table if not exists targets (
  id text primary key,
  effective_at timestamptz,
  identified_goal int,
  registration_goal int,
  visitors_goal int,
  budget_inr numeric,
  version text
);

create table if not exists daily_marketing (
  id text primary key,
  campaign_id text references campaigns(id) on delete cascade,
  date date,
  impressions int default 0,
  clicks int default 0,
  reach int default 0,
  sessions int default 0,
  reg_starts int default 0,
  spend_inr numeric default 0,
  platform text
);

create table if not exists people (
  id text primary key,
  person_type text,
  first_seen_at timestamptz,
  first_touch text,
  campaign_id text
);

create table if not exists registrations (
  id text primary key,
  person_id text,
  campaign_id text,
  registered_at timestamptz
);

create table if not exists reg_history (
  id text primary key,
  registration_id text,
  person_id text,
  effective_at timestamptz,
  status text
);

create table if not exists checkins (
  id text primary key,
  person_id text,
  registration_id text,
  campaign_id text,
  occurred_at timestamptz,
  result text,
  verification text,
  source text
);

create table if not exists engagement_daily (
  campaign_id text,
  date date,
  event_type text,
  events int,
  people int,
  primary key (campaign_id, date, event_type)
);

create table if not exists tasks (
  id text primary key,
  title text not null,
  owner text,
  due date,
  status text default 'todo',
  priority text default 'medium',
  campaign_id text,
  notes text default '',
  source text default 'manual',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists activity_log (
  id text primary key,
  at timestamptz default now(),
  kind text,
  detail text
);

-- Prototype access rule: no login, so the public (anon) key can read and write.
-- Fine for a demo; a real deployment would add Supabase Auth and per-role policies.
do $$
declare t text;
begin
  foreach t in array array['campaigns','targets','daily_marketing','people','registrations','reg_history','checkins','engagement_daily','tasks','activity_log'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists demo_all on %I', t);
    execute format('create policy demo_all on %I for all to anon, authenticated using (true) with check (true)', t);
  end loop;
end $$;

-- Let the public API roles use these tables (Supabase usually does this automatically; this makes it explicit).
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;

-- v2: per-visitor sandbox workspaces for the 2027 command center (simulated scenario, tasks, edits).
-- The 2025 historical data is served read-only from data/seed.json and is never written by the app.
create table if not exists workspaces (id text primary key, doc jsonb not null, updated_at timestamptz default now());
alter table workspaces enable row level security;
drop policy if exists ws_all on workspaces;
create policy ws_all on workspaces for all to anon, authenticated using (true) with check (true);
grant select, insert, update on workspaces to anon, authenticated;
-- historical mirror tables become read-only for the public key
do $$ declare t text; begin
  foreach t in array array['campaigns','targets','daily_marketing','people','registrations','reg_history','checkins','engagement_daily'] loop
    execute format('drop policy if exists demo_all on %I', t);
    execute format('drop policy if exists read_only on %I', t);
    execute format('create policy read_only on %I for select to anon, authenticated using (true)', t);
  end loop;
end $$;
