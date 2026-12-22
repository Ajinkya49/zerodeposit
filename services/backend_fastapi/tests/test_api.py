from app.auth import (
    check_clerk_default_dlt_compliance,
    hash_otp_code,
    mint_supabase_jwt,
    normalize_indian_phone,
    verify_otp_hash,
    verify_supabase_jwt,
)
from app.scoring import CoSignerInput, EligibilityInput, evaluate_eligibility_v1


def test_indian_phone_normalization_and_dlt_check():
    assert normalize_indian_phone("9845011111") == "+919845011111"
    assert normalize_indian_phone("+91 98450-11111") == "+919845011111"
    report = check_clerk_default_dlt_compliance("+919845011111")
    assert report["compliant"] is False


def test_otp_scrypt_hashing_and_jwt_bridge():
    salt = "deadbeefcafebabe"
    hashed = hash_otp_code("482910", salt)
    assert verify_otp_hash("482910", salt, hashed) is True
    assert verify_otp_hash("000000", salt, hashed) is False

    token = mint_supabase_jwt(
        clerk_user_id="user_clerk_vikram",
        app_user_id="11111111-1111-1111-1111-111111111111",
        app_role="landlord",
        app_roles=["landlord"],
        email="vikram@example.in",
    )
    claims = verify_supabase_jwt(token)
    assert claims is not None
    assert claims["app_role"] == "landlord"
    assert claims["role"] == "authenticated"


def test_eligibility_scoring_and_cosigner_unlock():
    approved = evaluate_eligibility_v1(
        EligibilityInput(
            monthly_rent_inr=30_000,
            requested_coverage_months=6,
            kyc_verified=True,
            net_monthly_income_inr=95_000,
            cashflow_stability_months=12,
            nach_or_cheque_bounces_6m=0,
            bureau_score=782,
        )
    )
    assert approved["decision"] == "approved"
    assert approved["guarantee_limit_inr"] == 180_000

    thin = evaluate_eligibility_v1(
        EligibilityInput(
            monthly_rent_inr=25_000,
            requested_coverage_months=4,
            kyc_verified=True,
            net_monthly_income_inr=0,
            cashflow_stability_months=0,
            nach_or_cheque_bounces_6m=0,
            bureau_score=None,
            is_student_or_new_migrant=True,
        )
    )
    assert thin["decision"] == "cosigner_required"

    unlocked = evaluate_eligibility_v1(
        EligibilityInput(
            monthly_rent_inr=25_000,
            requested_coverage_months=4,
            kyc_verified=True,
            net_monthly_income_inr=0,
            cashflow_stability_months=0,
            nach_or_cheque_bounces_6m=0,
            bureau_score=None,
            is_student_or_new_migrant=True,
            cosigner=CoSignerInput(
                kyc_verified=True,
                net_monthly_income_inr=75_000,
                bureau_score=768,
                relation="parent",
            ),
        )
    )
    assert unlocked["decision"] == "approved"
