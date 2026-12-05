-- Waitlist & callback leads captured from landing page and partner forms

create table if not exists public.waitlist_leads (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  city text not null,
  role text not null,
  mode text not null default 'waitlist' check (mode in ('waitlist', 'talk', 'partner')),
  created_at timestamptz not null default now()
);

create index if not exists idx_waitlist_email on public.waitlist_leads(email);

alter table public.waitlist_leads enable row level security;

drop policy if exists waitlist_insert_public on public.waitlist_leads;
create policy waitlist_insert_public on public.waitlist_leads
  for insert with check (true);

drop policy if exists waitlist_select_ops on public.waitlist_leads;
create policy waitlist_select_ops on public.waitlist_leads
  for select using (public.has_app_role('ops'));
