-- Phase 2: Seed Data for Tenant, Landlord, Broker, and Ops personas

insert into public.users (id, clerk_user_id, email, phone, auth_provider) values
  ('11111111-1111-1111-1111-111111111111', 'user_clerk_rohan', 'rohan@example.in', '+919845011111', 'phone_otp'),
  ('22222222-2222-2222-2222-222222222222', 'user_clerk_vikram', 'vikram@example.in', '+919820022222', 'google'),
  ('33333333-3333-3333-3333-333333333333', 'user_clerk_ananya', 'ananya@example.in', '+919811033333', 'phone_otp'),
  ('44444444-4444-4444-4444-444444444444', 'user_clerk_kabir', 'kabir.broker@example.in', '+919880044444', 'google'),
  ('55555555-5555-5555-5555-555555555555', 'user_clerk_meera_ops', 'ops@zerodeposit.in', '+919900055555', 'google')
on conflict (id) do nothing;

insert into public.profiles (user_id, full_name, city, pan_masked, cibil_score, kyc_status) values
  ('11111111-1111-1111-1111-111111111111', 'Rohan Kulkarni', 'Bengaluru', 'ABCDE1234F', 782, 'verified'),
  ('22222222-2222-2222-2222-222222222222', 'Vikram Mehta', 'Bengaluru', 'VWXYZ5678K', 804, 'verified'),
  ('33333333-3333-3333-3333-333333333333', 'Ananya Deshmukh', 'Mumbai', 'PQRST9012M', 794, 'verified'),
  ('44444444-4444-4444-4444-444444444444', 'Kabir Sharma', 'Bengaluru', 'LMNOP3456R', 760, 'verified'),
  ('55555555-5555-5555-5555-555555555555', 'Meera Nair', 'Bengaluru', 'OPSZD0001A', 810, 'verified')
on conflict (user_id) do nothing;

insert into public.roles (user_id, role) values
  ('11111111-1111-1111-1111-111111111111', 'tenant'),
  ('22222222-2222-2222-2222-222222222222', 'landlord'),
  ('33333333-3333-3333-3333-333333333333', 'tenant'),
  ('44444444-4444-4444-4444-444444444444', 'broker'),
  ('55555555-5555-5555-5555-555555555555', 'ops')
on conflict (user_id, role) do nothing;

insert into public.properties (id, landlord_id, broker_id, title, address_line, locality, city, pincode, e_stamp_state) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '22222222-2222-2222-2222-222222222222', '44444444-4444-4444-4444-444444444444', 'Indiranagar 2BHK · 100 Feet Road', '42, 100 Feet Road, HAL 2nd Stage', 'Indiranagar', 'Bengaluru', '560038', 'Karnataka e-Stamp'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', '22222222-2222-2222-2222-222222222222', null, 'Lower Parel 2BHK · Senapati Bapat Marg', '1804, Peninsula Towers, Senapati Bapat Marg', 'Lower Parel', 'Mumbai', '400013', 'Maharashtra e-SBTR')
on conflict (id) do nothing;

insert into public.units (id, property_id, unit_label, bhk_type, monthly_rent_inr, coverage_months, guarantee_limit_inr, monthly_fee_inr, status) values
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Apt 302', '2BHK', 30000, 6, 180000, 1250, 'occupied'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'Flat 1804', '2BHK', 60000, 5, 300000, 1950, 'occupied')
on conflict (id) do nothing;

insert into public.leases (id, unit_id, property_id, landlord_id, broker_id, certificate_no, monthly_rent_inr, guarantee_limit_inr, monthly_fee_inr, term_months, start_date, end_date, status) values
  ('cccccccc-cccc-cccc-cccc-ccccccccccc1', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', '22222222-2222-2222-2222-222222222222', '44444444-4444-4444-4444-444444444444', 'ZD-BLR-2026-0194', 30000, 180000, 1250, 11, '2025-12-15', '2026-11-15', 'active'),
  ('cccccccc-cccc-cccc-cccc-ccccccccccc2', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', '22222222-2222-2222-2222-222222222222', null, 'ZD-MUM-2026-0412', 60000, 300000, 1950, 11, '2026-02-01', '2027-01-01', 'active')
on conflict (id) do nothing;

insert into public.parties_on_lease (lease_id, user_id, party_role, kyc_verified, e_signed_at) values
  ('cccccccc-cccc-cccc-cccc-ccccccccccc1', '11111111-1111-1111-1111-111111111111', 'tenant', true, '2025-12-15T10:15:00Z'),
  ('cccccccc-cccc-cccc-cccc-ccccccccccc1', '22222222-2222-2222-2222-222222222222', 'landlord', true, '2025-12-15T10:20:00Z'),
  ('cccccccc-cccc-cccc-cccc-ccccccccccc1', '44444444-4444-4444-4444-444444444444', 'broker', true, null),
  ('cccccccc-cccc-cccc-cccc-ccccccccccc2', '33333333-3333-3333-3333-333333333333', 'tenant', true, '2026-02-01T09:30:00Z'),
  ('cccccccc-cccc-cccc-cccc-ccccccccccc2', '22222222-2222-2222-2222-222222222222', 'landlord', true, '2026-02-01T09:45:00Z')
on conflict (lease_id, user_id, party_role) do nothing;
