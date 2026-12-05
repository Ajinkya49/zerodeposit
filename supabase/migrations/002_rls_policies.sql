-- Phase 2: Clerk -> Supabase JWT Bridge Helpers & Strict Row-Level Security (RLS)

create or replace function public.current_clerk_id()
returns text
language sql
stable
as $$
  select nullif(auth.jwt() ->> 'sub', '');
$$;

create or replace function public.current_app_user_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.users where clerk_user_id = public.current_clerk_id() limit 1;
$$;

create or replace function public.has_app_role(target_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.roles r
    where r.user_id = public.current_app_user_id()
      and r.role = target_role
  );
$$;

create or replace function public.is_lease_party(target_lease_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.parties_on_lease pol
    where pol.lease_id = target_lease_id
      and pol.user_id = public.current_app_user_id()
  )
  or exists (
    select 1
    from public.leases l
    where l.id = target_lease_id
      and (l.landlord_id = public.current_app_user_id() or l.broker_id = public.current_app_user_id())
  );
$$;

-- Enable RLS across every table
alter table public.users enable row level security;
alter table public.profiles enable row level security;
alter table public.roles enable row level security;
alter table public.properties enable row level security;
alter table public.units enable row level security;
alter table public.leases enable row level security;
alter table public.parties_on_lease enable row level security;
alter table public.documents enable row level security;
alter table public.consents enable row level security;
alter table public.audit_log enable row level security;
alter table public.outbox_events enable row level security;
alter table public.claims enable row level security;
alter table public.otp_challenges enable row level security;

-- 1. users: self or ops
drop policy if exists users_select_self_or_ops on public.users;
create policy users_select_self_or_ops on public.users
  for select using (id = public.current_app_user_id() or public.has_app_role('ops'));

-- 2. profiles: self or co-party on shared lease or ops
drop policy if exists profiles_select_scoped on public.profiles;
create policy profiles_select_scoped on public.profiles
  for select using (
    user_id = public.current_app_user_id()
    or public.has_app_role('ops')
    or exists (
      select 1 from public.parties_on_lease p1
      join public.parties_on_lease p2 on p1.lease_id = p2.lease_id
      where p1.user_id = public.current_app_user_id()
        and p2.user_id = profiles.user_id
    )
  );
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update using (user_id = public.current_app_user_id());

-- 3. roles: self or ops
drop policy if exists roles_select_self_or_ops on public.roles;
create policy roles_select_self_or_ops on public.roles
  for select using (user_id = public.current_app_user_id() or public.has_app_role('ops'));

-- 4. properties: landlord owner, assigned broker, tenant on an active lease of property, or ops
drop policy if exists properties_select_scoped on public.properties;
create policy properties_select_scoped on public.properties
  for select using (
    landlord_id = public.current_app_user_id()
    or broker_id = public.current_app_user_id()
    or public.has_app_role('ops')
    or exists (
      select 1 from public.leases l
      join public.parties_on_lease pol on pol.lease_id = l.id
      where l.property_id = properties.id
        and pol.user_id = public.current_app_user_id()
    )
  );
drop policy if exists properties_insert_landlord on public.properties;
create policy properties_insert_landlord on public.properties
  for insert with check (
    landlord_id = public.current_app_user_id()
    and (public.has_app_role('landlord') or public.has_app_role('ops'))
  );
drop policy if exists properties_update_landlord on public.properties;
create policy properties_update_landlord on public.properties
  for update using (landlord_id = public.current_app_user_id() or public.has_app_role('ops'));

-- 5. units: scoped via parent property
drop policy if exists units_select_scoped on public.units;
create policy units_select_scoped on public.units
  for select using (
    public.has_app_role('ops')
    or exists (
      select 1 from public.properties p
      where p.id = units.property_id
        and (p.landlord_id = public.current_app_user_id() or p.broker_id = public.current_app_user_id())
    )
    or exists (
      select 1 from public.leases l
      join public.parties_on_lease pol on pol.lease_id = l.id
      where l.unit_id = units.id
        and pol.user_id = public.current_app_user_id()
    )
  );
drop policy if exists units_insert_landlord on public.units;
create policy units_insert_landlord on public.units
  for insert with check (
    exists (
      select 1 from public.properties p
      where p.id = units.property_id
        and p.landlord_id = public.current_app_user_id()
    )
  );
drop policy if exists units_update_landlord on public.units;
create policy units_update_landlord on public.units
  for update using (
    exists (
      select 1 from public.properties p
      where p.id = units.property_id
        and (p.landlord_id = public.current_app_user_id() or public.has_app_role('ops'))
    )
  );

-- 6. leases: only parties on lease, landlord, assigned broker, or ops
drop policy if exists leases_select_scoped on public.leases;
create policy leases_select_scoped on public.leases
  for select using (
    public.is_lease_party(id) or public.has_app_role('ops')
  );
drop policy if exists leases_insert_landlord on public.leases;
create policy leases_insert_landlord on public.leases
  for insert with check (
    landlord_id = public.current_app_user_id()
    and (public.has_app_role('landlord') or public.has_app_role('ops'))
  );
drop policy if exists leases_update_scoped on public.leases;
create policy leases_update_scoped on public.leases
  for update using (
    public.is_lease_party(id) or public.has_app_role('ops')
  );

-- 7. parties_on_lease: lease parties or ops
drop policy if exists parties_select_scoped on public.parties_on_lease;
create policy parties_select_scoped on public.parties_on_lease
  for select using (
    public.is_lease_party(lease_id) or public.has_app_role('ops')
  );
drop policy if exists parties_insert_landlord_or_ops on public.parties_on_lease;
create policy parties_insert_landlord_or_ops on public.parties_on_lease
  for insert with check (
    public.has_app_role('ops')
    or exists (
      select 1 from public.leases l
      where l.id = lease_id
        and l.landlord_id = public.current_app_user_id()
    )
  );

-- 8. documents: lease parties or ops
drop policy if exists documents_select_scoped on public.documents;
create policy documents_select_scoped on public.documents
  for select using (
    public.is_lease_party(lease_id) or public.has_app_role('ops')
  );
drop policy if exists documents_insert_scoped on public.documents;
create policy documents_insert_scoped on public.documents
  for insert with check (
    owner_user_id = public.current_app_user_id()
    and public.is_lease_party(lease_id)
  );

-- 9. consents: owner user or ops (never another tenant)
drop policy if exists consents_select_self_or_ops on public.consents;
create policy consents_select_self_or_ops on public.consents
  for select using (user_id = public.current_app_user_id() or public.has_app_role('ops'));
drop policy if exists consents_insert_self on public.consents;
create policy consents_insert_self on public.consents
  for insert with check (user_id = public.current_app_user_id());

-- 10. audit_log: ops can view all; actors can view their own actions; no client update/delete
drop policy if exists audit_log_select_scoped on public.audit_log;
create policy audit_log_select_scoped on public.audit_log
  for select using (
    public.has_app_role('ops') or actor_user_id = public.current_app_user_id()
  );

-- 11. outbox_events: strictly ops / service_role
drop policy if exists outbox_select_ops on public.outbox_events;
create policy outbox_select_ops on public.outbox_events
  for select using (public.has_app_role('ops'));

-- 12. claims: lease parties or ops
drop policy if exists claims_select_scoped on public.claims;
create policy claims_select_scoped on public.claims
  for select using (
    public.is_lease_party(lease_id) or public.has_app_role('ops')
  );
drop policy if exists claims_insert_scoped on public.claims;
create policy claims_insert_scoped on public.claims
  for insert with check (
    filed_by_user_id = public.current_app_user_id()
    and (public.is_lease_party(lease_id) or public.has_app_role('ops'))
  );

-- 13. otp_challenges: strictly ops / service_role (never readable by end users)
drop policy if exists otp_challenges_ops_only on public.otp_challenges;
create policy otp_challenges_ops_only on public.otp_challenges
  for select using (public.has_app_role('ops'));
