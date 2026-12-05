# Fairness, Explainability & Legal Counsel Review Register (Phase 3)

## 1. Scoring Inputs Allowlist (Rule-Based v1)
The v1 eligibility engine only consumes explicit financial, verification, and affordability attributes:
1. `monthly_rent_inr` — Contractual monthly rent requested on the lease.
2. `requested_coverage_months` — Guarantee cover duration (2–10 months, subject to policy cap ₹6,00,000).
3. `kyc_verified` — Boolean result from DigiLocker Aadhaar/PAN verification.
4. `net_monthly_income_inr` — Verified average monthly net inflows from Account Aggregator (or combined with verified co-signer).
5. `cashflow_stability_months` — Number of consecutive months of consistent inflows in AA bank statement pull.
6. `nach_or_cheque_bounces_6m` — Count of NACH/ECS/cheque return events in the past 6 months.
7. `bureau_score` — Soft-inquiry credit bureau score (`>= 750` Prime, `680–749` Standard, `-1/None` New-to-Credit).
8. `is_student_or_new_migrant` + `cosigner` — Enables parent/guardian co-signer underwriting without penalizing thin-file applicants.

## 2. Excluded Protected Attributes & Proxies
The scoring engine strips and refuses to ingest:
- **Direct protected traits**: Gender, religion, caste, marital status, age/DOB.
- **Geographic / Socio-economic proxies**: Residential PIN code, locality/ward name, hometown state, surname, or employer brand tiering.
- Invariant tests verify that altering any protected or proxy attribute produces byte-for-byte identical eligibility decisions, guarantee limits, and monthly fees.

## 3. NEEDS COUNSEL — Automated Decisioning Rules Register
Before launching automated underwriting in production, legal & compliance counsel must sign off on:
- **NEEDS COUNSEL [REG-01]**: *Adverse Action & Decline Explainability* — Confirm decline reason strings satisfy RBI Fair Practices Code and CICRA (Credit Information Companies Regulation Act) disclosure norms when bureau bands or NACH returns trigger declines.
- **NEEDS COUNSEL [REG-02]**: *Account Aggregator Purpose & Retention* — Confirm AA FIU consent artifact phrasing (`DPDP-2023-v1`) and immediate raw payload purge + assessment locking upon tenant consent revocation meet ReBIT AA specifications and DPDP Act 2023 Section 6(4).
- **NEEDS COUNSEL [REG-03]**: *Student / New Migrant Co-Signer Liability* — Review co-signer guarantee enforceability under Indian Contract Act, 1872 (Section 126–147) and e-Stamp requirements for co-signed addenda.
- **NEEDS COUNSEL [REG-04]**: *NBFC / Insurer Underwriting Boundary* — Confirm rule-based threshold cutoffs (45% / 55% rent-to-income, 650 bureau floor, ₹6,00,000 cap) are approved by the regulated NBFC/insurer underwriting partner's credit committee.
