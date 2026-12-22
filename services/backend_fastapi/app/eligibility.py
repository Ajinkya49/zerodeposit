from datetime import datetime, timezone

ELIGIBILITY_CONSENT_PURPOSES = [
    {
        "code": "digilocker_ekyc",
        "label": "DigiLocker eKYC (Aadhaar & PAN verification via Mock Setu DigiLocker adapter)",
        "retentionPolicy": "Delete pulled KYC payload immediately on consent revocation",
        "providerType": "digilocker",
    },
    {
        "code": "account_aggregator_cashflow",
        "label": "Account Aggregator 6-month Cashflow & NACH Return Check (Sahamati / Finvu Mock AA)",
        "retentionPolicy": "Delete FIP cashflow snapshot and lock assessment on consent revocation",
        "providerType": "account_aggregator",
    },
    {
        "code": "credit_bureau_soft_pull",
        "label": "Soft Credit Bureau Score & Thin-File Check (Mock CIBIL/Experian Soft Inquiry)",
        "retentionPolicy": "Delete bureau report payload and lock active quote on consent revocation",
        "providerType": "credit_bureau",
    },
]

MOCK_APPLICANT_PRESETS = {
    "salaried_prime": {
        "label": "Salaried Prime (Bengaluru Tech)",
        "description": "Verified eKYC, ₹95,000/mo net inflow for 12 months, 0 NACH returns, bureau 782.",
        "kyc_verified": True,
        "net_monthly_income_inr": 95_000,
        "cashflow_stability_months": 12,
        "nach_or_cheque_bounces_6m": 0,
        "bureau_score": 782,
        "is_student_or_new_migrant": False,
    },
    "student_thin_file": {
        "label": "Student / PG Thin-File (Co-Signer Eligible)",
        "description": "Verified eKYC, ₹0 salaried inflow, no credit history — unlocks via parent/guardian co-signer.",
        "kyc_verified": True,
        "net_monthly_income_inr": 0,
        "cashflow_stability_months": 0,
        "nach_or_cheque_bounces_6m": 0,
        "bureau_score": None,
        "is_student_or_new_migrant": True,
    },
    "new_migrant_low_history": {
        "label": "New Migrant to India / First Job (Tight RTI)",
        "description": "Verified eKYC, ₹52,000/mo stipend, 2 months history, no domestic bureau yet.",
        "kyc_verified": True,
        "net_monthly_income_inr": 52_000,
        "cashflow_stability_months": 2,
        "nach_or_cheque_bounces_6m": 0,
        "bureau_score": None,
        "is_student_or_new_migrant": True,
    },
    "high_rti_over_limit": {
        "label": "High Rent Burden (>55% RTI Decline)",
        "description": "Verified eKYC, ₹50,000/mo income vs high rent -> triggers transparent RTI decline reason.",
        "kyc_verified": True,
        "net_monthly_income_inr": 50_000,
        "cashflow_stability_months": 9,
        "nach_or_cheque_bounces_6m": 0,
        "bureau_score": 735,
        "is_student_or_new_migrant": False,
    },
    "bounced_nach": {
        "label": "Frequent NACH / Cheque Bounces (Decline)",
        "description": "Verified eKYC, ₹85,000/mo income, 3 NACH/ECS return events in last 6 months.",
        "kyc_verified": True,
        "net_monthly_income_inr": 85_000,
        "cashflow_stability_months": 8,
        "nach_or_cheque_bounces_6m": 3,
        "bureau_score": 740,
        "is_student_or_new_migrant": False,
    },
    "low_bureau": {
        "label": "Low Credit Bureau Band (<650 Decline)",
        "description": "Verified eKYC, ₹85,000/mo income, bureau score 610 below 650 policy floor.",
        "kyc_verified": True,
        "net_monthly_income_inr": 85_000,
        "cashflow_stability_months": 8,
        "nach_or_cheque_bounces_6m": 0,
        "bureau_score": 610,
        "is_student_or_new_migrant": False,
    },
    "unverified_kyc": {
        "label": "Incomplete DigiLocker eKYC (Decline)",
        "description": "DigiLocker PAN/Aadhaar fetch incomplete or timed out.",
        "kyc_verified": False,
        "net_monthly_income_inr": 85_000,
        "cashflow_stability_months": 8,
        "nach_or_cheque_bounces_6m": 0,
        "bureau_score": 760,
        "is_student_or_new_migrant": False,
    },
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def pull_mock_digilocker(preset: str, user_id: str) -> dict:
    fixture = MOCK_APPLICANT_PRESETS.get(preset, MOCK_APPLICANT_PRESETS["salaried_prime"])
    return {
        "adapterName": "MockDigiLockerProvider",
        "mode": "mock",
        "externalNetworkCallMade": False,
        "kycVerified": fixture["kyc_verified"],
        "panVerified": fixture["kyc_verified"],
        "aadhaarVerified": fixture["kyc_verified"],
        "referenceId": f"mock-dl-{user_id[-6:]}",
        "fetchedAt": _now_iso(),
    }


def pull_mock_account_aggregator(preset: str, user_id: str) -> dict:
    fixture = MOCK_APPLICANT_PRESETS.get(preset, MOCK_APPLICANT_PRESETS["salaried_prime"])
    return {
        "adapterName": "MockAccountAggregatorProvider",
        "mode": "mock",
        "externalNetworkCallMade": False,
        "fipHandle": "mock-aa-hdfc-salaried@finvu",
        "netMonthlyIncomeInr": fixture["net_monthly_income_inr"],
        "cashflowStabilityMonths": fixture["cashflow_stability_months"],
        "nachOrChequeBounces6m": fixture["nach_or_cheque_bounces_6m"],
        "isStudentOrNewMigrant": fixture["is_student_or_new_migrant"],
        "referenceId": f"mock-aa-{user_id[-6:]}",
        "fetchedAt": _now_iso(),
    }


def pull_mock_credit_bureau(preset: str, user_id: str) -> dict:
    fixture = MOCK_APPLICANT_PRESETS.get(preset, MOCK_APPLICANT_PRESETS["salaried_prime"])
    return {
        "adapterName": "MockCreditBureauProvider",
        "mode": "mock",
        "externalNetworkCallMade": False,
        "bureauName": "MockCIBILSoftPull",
        "bureauScore": fixture["bureau_score"],
        "thinFileFlag": fixture["bureau_score"] is None,
        "inquiryType": "soft_pull_no_score_impact",
        "referenceId": f"mock-cb-{user_id[-6:]}",
        "fetchedAt": _now_iso(),
    }
