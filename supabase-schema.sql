-- ============================================================================
-- Optional Supabase Schema for ZA Tax, Bonus & Bond Scenario Lab (Free Tier)
-- Paste into Supabase -> SQL Editor -> Run
-- ============================================================================

-- 1. Track anonymous funnel clicks (page_view, tab_view, unlock_clicked, pdf_exported)
create table if not exists public.simulator_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  event_name text not null,
  page_path text,
  meta jsonb default '{}'::jsonb
);

alter table public.simulator_events enable row level security;

create policy "Allow public insert on simulator_events"
  on public.simulator_events
  for insert
  to anon
  with check (true);

-- 2. Store valid Paystack unlock codes
create table if not exists public.simulator_codes (
  code text primary key,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  notes text
);

alter table public.simulator_codes enable row level security;

create policy "Allow public select active codes"
  on public.simulator_codes
  for select
  to anon
  using (is_active = true);

-- Seed initial launch codes (add more anytime after Paystack payments)
insert into public.simulator_codes (code, is_active, notes)
values
  ('SARS2027', true, 'Launch code 1'),
  ('VERIYO99', true, 'Launch code 2')
on conflict (code) do nothing;
