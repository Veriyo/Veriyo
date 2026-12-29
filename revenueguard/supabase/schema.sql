-- RevenueGuard MVP. Additive-only schema in Veriyo's existing Supabase project.
-- Never modifies existing Veriyo tables.
create table if not exists public.revenueguard_sites (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  url text not null check (char_length(url) between 8 and 300),
  created_at timestamptz not null default now(),
  unique (id, owner_id)
);
create index if not exists rg_sites_owner_idx on public.revenueguard_sites(owner_id, created_at desc);

create table if not exists public.revenueguard_scans (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null,
  owner_id uuid not null,
  status text not null default 'running' check (status in ('running','complete','failed')),
  score integer check (score between 0 and 100),
  report jsonb not null default '{}'::jsonb,
  error text,
  created_at timestamptz not null default now(),
  constraint rg_scans_site_owner_fk foreign key (site_id,owner_id) references public.revenueguard_sites(id,owner_id) on delete cascade,
  unique (id, owner_id)
);
create index if not exists rg_scans_owner_idx on public.revenueguard_scans(owner_id, created_at desc);
create index if not exists rg_scans_site_idx on public.revenueguard_scans(site_id, created_at desc);

create table if not exists public.revenueguard_tasks (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null,
  owner_id uuid not null,
  scan_id uuid,
  title text not null check (char_length(title) between 1 and 240),
  priority text not null default 'medium' check (priority in ('critical','high','medium','low')),
  status text not null default 'open' check (status in ('open','in_progress','resolved')),
  detail text not null default '',
  created_at timestamptz not null default now(),
  constraint rg_tasks_site_owner_fk foreign key (site_id,owner_id) references public.revenueguard_sites(id,owner_id) on delete cascade,
  constraint rg_tasks_scan_owner_fk foreign key (scan_id,owner_id) references public.revenueguard_scans(id,owner_id) on delete set null (scan_id)
);
create index if not exists rg_tasks_owner_idx on public.revenueguard_tasks(owner_id, status, created_at desc);

create table if not exists public.revenueguard_prospects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_name text not null check (char_length(business_name) between 1 and 120),
  website text not null default '',
  contact text not null default '',
  status text not null default 'new' check (status in ('new','contacted','interested','client','closed')),
  notes text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists rg_prospects_owner_idx on public.revenueguard_prospects(owner_id, created_at desc);

alter table public.revenueguard_sites enable row level security;
alter table public.revenueguard_scans enable row level security;
alter table public.revenueguard_tasks enable row level security;
alter table public.revenueguard_prospects enable row level security;

create policy "rg_sites_owner" on public.revenueguard_sites for all to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id);
create policy "rg_scans_owner" on public.revenueguard_scans for all to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id);
create policy "rg_tasks_owner" on public.revenueguard_tasks for all to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id);
create policy "rg_prospects_owner" on public.revenueguard_prospects for all to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id);

revoke all on public.revenueguard_sites, public.revenueguard_scans,
  public.revenueguard_tasks, public.revenueguard_prospects from anon, public;
grant select, insert, update, delete on public.revenueguard_sites, public.revenueguard_scans,
  public.revenueguard_tasks, public.revenueguard_prospects to authenticated;
