-- Phase 2: Zero Deposit PostgreSQL / Supabase Core Schema
-- Covers: users, profiles, roles, properties, units, leases,
--         parties_on_lease, documents, consents, audit_log, outbox_events

create extension if not exists "pgcrypto";

do $$ begin
  create type public.app_role as enum ('tenant', 'landlord', 'broker', 'ops');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.lease_status as enum ('draft', 'invited', 'pending_consent', 'active', 'claim_review', 'closed');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.unit_status as enum ('vacant', 'invited', 'occupied');
exception when duplicate_object then null;
end $$;

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  clerk_user_id text not null unique,
  email text,
  phone text,
  auth_provider text not null default 'phone_otp',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users(id) on delete cascade,
  full_name text not null,
  city text not null default 'Bengaluru',
  pan_masked text,
  cibil_score integer,
  kyc_status text not null default 'pending',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  role public.app_role not null,
  granted_by uuid references public.users(id),
  created_at timestamptz not null default now(),
  unique (user_id, role)
);

create table if not exists public.properties (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null references public.users(id) on delete restrict,
  broker_id uuid references public.users(id) on delete set null,
  title text not null,
  address_line text not null,
  locality text not null,
  city text not null,
  pincode text not null,
  e_stamp_state text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.units (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  unit_label text not null,
  bhk_type text not null,
  monthly_rent_inr integer not null check (monthly_rent_inr > 0),
  coverage_months integer not null default 6 check (coverage_months between 2 and 10),
  guarantee_limit_inr integer not null check (guarantee_limit_inr > 0),
  monthly_fee_inr integer not null check (monthly_fee_inr > 0),
  status public.unit_status not null default 'vacant',
  created_at timestamptz not null default now()
);

create table if not exists public.leases (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.units(id) on delete restrict,
  property_id uuid not null references public.properties(id) on delete restrict,
  landlord_id uuid not null references public.users(id) on delete restrict,
  broker_id uuid references public.users(id) on delete set null,
  certificate_no text not null unique,
  monthly_rent_inr integer not null,
  guarantee_limit_inr integer not null,
  monthly_fee_inr integer not null,
  term_months integer not null default 11,
  start_date date,
  end_date date,
  status public.lease_status not null default 'invited',
  invite_token_hash text unique,
  invite_expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.parties_on_lease (
  id uuid primary key default gen_random_uuid(),
  lease_id uuid not null references public.leases(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete restrict,
  party_role public.app_role not null,
  kyc_verified boolean not null default false,
  e_signed_at timestamptz,
  joined_at timestamptz not null default now(),
  unique (lease_id, user_id, party_role)
);

create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  lease_id uuid not null references public.leases(id) on delete cascade,
  owner_user_id uuid not null references public.users(id) on delete restrict,
  doc_type text not null,
  title text not null,
  storage_ref text not null,
  checksum_sha256 text not null,
  status text not null default 'verified',
  created_at timestamptz not null default now()
);

create table if not exists public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete restrict,
  lease_id uuid references public.leases(id) on delete cascade,
  purpose text not null,
  dpdp_version text not null default 'DPDP-2023-v1',
  granted boolean not null default true,
  ip_hash text,
  granted_at timestamptz not null default now()
);

create table if not exists public.audit_log (
  id bigserial primary key,
  actor_user_id uuid references public.users(id) on delete set null,
  actor_role text not null,
  table_name text not null,
  record_id text not null,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE', 'INVITE_ACCEPT', 'CONSENT_SIGN', 'CONSENT_REVOKE')),
  before_state jsonb,
  after_state jsonb,
  request_id text,
  created_at timestamptz not null default now()
);

create table if not exists public.outbox_events (
  id uuid primary key default gen_random_uuid(),
  aggregate_type text not null,
  aggregate_id text not null,
  event_type text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'published', 'failed')),
  created_at timestamptz not null default now(),
  processed_at timestamptz
);

create table if not exists public.claims (
  id uuid primary key default gen_random_uuid(),
  lease_id uuid not null references public.leases(id) on delete cascade,
  filed_by_user_id uuid not null references public.users(id),
  title text not null,
  category text not null,
  amount_inr integer not null check (amount_inr >= 500),
  notes text not null,
  status text not null default 'Under 5-Day Tenant Review',
  created_at timestamptz not null default now()
);

create table if not exists public.otp_challenges (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  otp_hash text not null,
  salt text not null,
  provider text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_roles_user_id on public.roles(user_id);
create index if not exists idx_properties_landlord on public.properties(landlord_id);
create index if not exists idx_properties_broker on public.properties(broker_id);
create index if not exists idx_units_property on public.units(property_id);
create index if not exists idx_leases_landlord on public.leases(landlord_id);
create index if not exists idx_leases_broker on public.leases(broker_id);
create index if not exists idx_parties_lease on public.parties_on_lease(lease_id);
create index if not exists idx_parties_user on public.parties_on_lease(user_id);
create index if not exists idx_documents_lease on public.documents(lease_id);
create index if not exists idx_consents_user on public.consents(user_id);
create index if not exists idx_claims_lease on public.claims(lease_id);
create index if not exists idx_otp_challenges_phone on public.otp_challenges(phone, created_at desc);
create index if not exists idx_audit_log_record on public.audit_log(table_name, record_id);
create index if not exists idx_outbox_status on public.outbox_events(status, created_at);
