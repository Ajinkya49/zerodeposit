-- Phase 3: Purpose-bound Consent Ledger, Revocation Lifecycle, Mock Data Pulls & Eligibility Assessments

alter table public.consents
  add column if not exists purpose_code text not null default 'lease_guarantee_underwriting',
  add column if not exists revoked_at timestamptz,
  add column if not exists retention_policy text not null default 'delete_or_lock_on_revocation';

create table if not exists public.eligibility_data_pulls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  consent_id uuid not null references public.consents(id) on delete cascade,
  provider_type text not null check (provider_type in ('digilocker', 'account_aggregator', 'credit_bureau')),
  adapter_name text not null,
  payload_json jsonb,
  status text not null default 'active' check (status in ('active', 'deleted_on_revocation')),
  pulled_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.eligibility_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  profile_preset text not null,
  monthly_rent_inr integer not null check (monthly_rent_inr > 0),
  coverage_months integer not null check (coverage_months between 2 and 10),
  decision text not null check (decision in ('approved', 'cosigner_required', 'declined')),
  guarantee_limit_inr integer not null check (guarantee_limit_inr >= 0 and guarantee_limit_inr <= 600000),
  monthly_fee_inr integer not null check (monthly_fee_inr >= 0),
  annual_fee_inr integer not null check (annual_fee_inr >= 0),
  effective_rate_pct numeric(5,2) not null default 0,
  bureau_band text not null,
  rent_to_income_ratio numeric(6,2) not null,
  reasons_json jsonb not null,
  fairness_audit_json jsonb not null,
  cosigner_used boolean not null default false,
  provider_summary_json jsonb,
  status text not null default 'active' check (status in ('active', 'locked_consent_revoked')),
  locked_reason text,
  locked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_eligibility_pulls_user on public.eligibility_data_pulls(user_id);
create index if not exists idx_eligibility_assessments_user on public.eligibility_assessments(user_id);

alter table public.eligibility_data_pulls enable row level security;
alter table public.eligibility_assessments enable row level security;

alter table public.audit_log
  drop constraint if exists audit_log_action_check;

alter table public.audit_log
  add constraint audit_log_action_check
  check (action in ('INSERT', 'UPDATE', 'DELETE', 'INVITE_ACCEPT', 'CONSENT_SIGN', 'CONSENT_REVOKE'));

drop policy if exists consents_update_self_revoke on public.consents;
create policy consents_update_self_revoke on public.consents
  for update using (user_id = public.current_app_user_id() or public.has_app_role('ops'));

drop policy if exists pulls_select_self_or_ops on public.eligibility_data_pulls;
create policy pulls_select_self_or_ops on public.eligibility_data_pulls
  for select using (user_id = public.current_app_user_id() or public.has_app_role('ops'));

drop policy if exists pulls_insert_self on public.eligibility_data_pulls;
create policy pulls_insert_self on public.eligibility_data_pulls
  for insert with check (user_id = public.current_app_user_id());

drop policy if exists pulls_update_self_revoke on public.eligibility_data_pulls;
create policy pulls_update_self_revoke on public.eligibility_data_pulls
  for update using (user_id = public.current_app_user_id() or public.has_app_role('ops'));

drop policy if exists assessments_select_self_or_ops on public.eligibility_assessments;
create policy assessments_select_self_or_ops on public.eligibility_assessments
  for select using (user_id = public.current_app_user_id() or public.has_app_role('ops'));

drop policy if exists assessments_insert_self on public.eligibility_assessments;
create policy assessments_insert_self on public.eligibility_assessments
  for insert with check (user_id = public.current_app_user_id());

drop policy if exists assessments_update_self_revoke on public.eligibility_assessments;
create policy assessments_update_self_revoke on public.eligibility_assessments
  for update using (user_id = public.current_app_user_id() or public.has_app_role('ops'));
