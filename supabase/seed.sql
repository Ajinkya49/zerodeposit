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

insert into public.documents (id, lease_id, owner_user_id, doc_type, title, storage_ref, checksum_sha256, status) values
  ('dddddddd-dddd-dddd-dddd-ddddddddddd1', 'cccccccc-cccc-cccc-cccc-ccccccccccc1', '22222222-2222-2222-2222-222222222222', 'e_stamp_agreement', 'Karnataka Leave & License Agreement (₹500 e-Stamp)', 'vault://leases/cccccccc-cccc-cccc-cccc-ccccccccccc1/agreement.pdf', 'a8f4c12e9d0b44e1938f12c90e842c11', 'executed'),
  ('dddddddd-dddd-dddd-dddd-ddddddddddd2', 'cccccccc-cccc-cccc-cccc-ccccccccccc1', '11111111-1111-1111-1111-111111111111', 'nbfc_guarantee_bond', 'NBFC Guarantee Certificate #ZD-BLR-2026-0194', 'vault://leases/cccccccc-cccc-cccc-cccc-ccccccccccc1/certificate.pdf', 'b7d1e83a1f9c2208914a55e82d910f44', 'active'),
  ('dddddddd-dddd-dddd-dddd-ddddddddddd3', 'cccccccc-cccc-cccc-cccc-ccccccccccc2', '22222222-2222-2222-2222-222222222222', 'e_stamp_agreement', 'Maharashtra Leave & License Agreement (₹1,100 e-SBTR)', 'vault://leases/cccccccc-cccc-cccc-cccc-ccccccccccc2/agreement.pdf', 'c2f9a31b4e8d7710293c44d10a229b88', 'executed')
on conflict (id) do nothing;

insert into public.consents (id, user_id, lease_id, purpose, dpdp_version, granted) values
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee1', '11111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-ccccccccccc1', 'DigiLocker eKYC, Account Aggregator & NBFC Guarantee Underwriting', 'DPDP-2023-v1', true),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee2', '33333333-3333-3333-3333-333333333333', 'cccccccc-cccc-cccc-cccc-ccccccccccc2', 'DigiLocker eKYC, Account Aggregator & NBFC Guarantee Underwriting', 'DPDP-2023-v1', true)
on conflict (id) do nothing;

insert into public.claims (id, lease_id, filed_by_user_id, title, category, amount_inr, notes, status) values
  ('ffffffff-ffff-ffff-ffff-fffffffffff1', 'cccccccc-cccc-cccc-cccc-ccccccccccc1', '22222222-2222-2222-2222-222222222222', 'Repainting & Deep Clean', 'Physical damage beyond wear & tear', 8500, 'Side-by-side move-in vs move-out photo diff attached. Tenant has 5 business days to accept or submit counter-evidence.', 'Under 5-Day Tenant Review')
on conflict (id) do nothing;

insert into public.outbox_events (id, aggregate_type, aggregate_id, event_type, payload, status) values
  ('99999999-9999-9999-9999-999999999991', 'lease', 'cccccccc-cccc-cccc-cccc-ccccccccccc1', 'GuaranteeActivated', '{"certificateNo":"ZD-BLR-2026-0194","guaranteeLimitInr":180000}'::jsonb, 'published')
on conflict (id) do nothing;
