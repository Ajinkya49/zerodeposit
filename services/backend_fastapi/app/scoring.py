from dataclasses import dataclass
from typing import Optional
from .pricing import MIN_RENT_INR, price_eligibility_offer

EXCLUDED_PROTECTED_PROXY_ATTRIBUTES = [
    "gender",
    "religion",
    "caste",
    "marital_status",
    "age",
    "date_of_birth",
    "pincode",
    "locality",
    "surname",
    "employer_name",
]

USED_SCORING_INPUTS = [
    "monthly_rent_inr",
    "requested_coverage_months",
    "kyc_verified",
    "net_monthly_income_inr",
    "cashflow_stability_months",
    "nach_or_cheque_bounces_6m",
    "bureau_score",
    "is_student_or_new_migrant",
    "cosigner_verified_income_and_bureau",
]


@dataclass(frozen=True)
class CoSignerInput:
    kyc_verified: bool
    net_monthly_income_inr: int
    bureau_score: int
    relation: str


@dataclass(frozen=True)
class EligibilityInput:
    monthly_rent_inr: int
    requested_coverage_months: int
    kyc_verified: bool
    net_monthly_income_inr: int
    cashflow_stability_months: int
    nach_or_cheque_bounces_6m: int
    bureau_score: Optional[int]
    is_student_or_new_migrant: bool = False
    cosigner: Optional[CoSignerInput] = None


def evaluate_eligibility_v1(inp: EligibilityInput) -> dict:
    reasons: list[str] = []

    if inp.monthly_rent_inr < MIN_RENT_INR:
        return _declined(
            reasons=[
                f"Monthly rent ₹{inp.monthly_rent_inr:,} is below the minimum ₹{MIN_RENT_INR:,} policy threshold."
            ],
            bureau_band="ineligible",
            rent_to_income_ratio=0.0,
        )

    if not inp.kyc_verified:
        return _declined(
            reasons=["DigiLocker Aadhaar/PAN eKYC verification is incomplete."],
            bureau_band="unverified",
            rent_to_income_ratio=0.0,
        )

    has_valid_cosigner = bool(
        inp.cosigner
        and inp.cosigner.kyc_verified
        and inp.cosigner.net_monthly_income_inr >= inp.monthly_rent_inr * 2
        and inp.cosigner.bureau_score >= 700
    )

    effective_income = max(0, inp.net_monthly_income_inr)
    if has_valid_cosigner and inp.cosigner:
        effective_income += inp.cosigner.net_monthly_income_inr

    if effective_income <= 0:
        if inp.is_student_or_new_migrant and not has_valid_cosigner:
            return {
                "decision": "cosigner_required",
                "guarantee_limit_inr": 0,
                "monthly_fee_inr": 0,
                "annual_fee_inr": 0,
                "effective_rate_pct": 0.0,
                "bureau_band": "thin_file",
                "rent_to_income_ratio": 9.99,
                "reasons": [
                    "No regular domestic salary inflow detected for student/new-migrant profile. Attach a verified co-signer (income >= 2x rent and bureau >= 700) to unlock eligibility."
                ],
                "fairness_audit": _fairness_block(),
            }
        return _declined(
            reasons=["Verified monthly net income from Account Aggregator is ₹0."],
            bureau_band="insufficient_income",
            rent_to_income_ratio=9.99,
        )

    rent_to_income = round(inp.monthly_rent_inr / effective_income, 2)

    if inp.nach_or_cheque_bounces_6m > 1:
        reasons.append(
            f"Account Aggregator detected {inp.nach_or_cheque_bounces_6m} NACH/ECS or cheque return events in the last 6 months (policy max: 1)."
        )

    if inp.cashflow_stability_months < 3 and not has_valid_cosigner:
        reasons.append(
            f"Cashflow stability is {inp.cashflow_stability_months} months; at least 3 consecutive months of inflows or a verified co-signer is required."
        )

    if rent_to_income > 0.55:
        reasons.append(
            f"Rent-to-income ratio is {int(round(rent_to_income * 100))}% (exceeds 55% maximum affordability ceiling)."
        )
    elif rent_to_income > 0.45 and not has_valid_cosigner:
        return {
            "decision": "cosigner_required",
            "guarantee_limit_inr": 0,
            "monthly_fee_inr": 0,
            "annual_fee_inr": 0,
            "effective_rate_pct": 0.0,
            "bureau_band": _classify_bureau_band(inp.bureau_score, has_valid_cosigner),
            "rent_to_income_ratio": rent_to_income,
            "reasons": [
                f"Rent-to-income ratio is {int(round(rent_to_income * 100))}% (above 45% solo threshold). Add a verified co-signer to reduce combined burden below 45%."
            ],
            "fairness_audit": _fairness_block(),
        }

    score = inp.bureau_score
    if score is None or score <= 0:
        if not has_valid_cosigner:
            return {
                "decision": "cosigner_required",
                "guarantee_limit_inr": 0,
                "monthly_fee_inr": 0,
                "annual_fee_inr": 0,
                "effective_rate_pct": 0.0,
                "bureau_band": "thin_file",
                "rent_to_income_ratio": rent_to_income,
                "reasons": [
                    "No active credit bureau history found (new-to-credit / student / recent migrant). Add a verified co-signer with bureau >= 700."
                ],
                "fairness_audit": _fairness_block(),
            }
    elif score < 650:
        if not has_valid_cosigner or score < 600:
            reasons.append(
                f"Soft credit bureau score ({score}) is below the minimum 650 threshold for guarantee underwriting."
            )

    if reasons:
        return _declined(
            reasons=reasons,
            bureau_band=_classify_bureau_band(inp.bureau_score, has_valid_cosigner),
            rent_to_income_ratio=rent_to_income,
        )

    band = _classify_bureau_band(inp.bureau_score, has_valid_cosigner)
    quote = price_eligibility_offer(
        monthly_rent_inr=inp.monthly_rent_inr,
        coverage_months=inp.requested_coverage_months,
        band=band,
        approved=True,
    )

    approval_reasons = [
        "DigiLocker Aadhaar & PAN identity verified.",
        f"Combined rent-to-income ratio is {int(round(rent_to_income * 100))}% (within policy limit).",
        f"Cashflow history verified ({inp.cashflow_stability_months} months, {inp.nach_or_cheque_bounces_6m} return events).",
    ]
    if has_valid_cosigner and inp.cosigner:
        approval_reasons.append(
            f"Backed by verified {inp.cosigner.relation} co-signer (bureau {inp.cosigner.bureau_score})."
        )
    else:
        approval_reasons.append(f"Soft bureau band classified as '{band}' (score {inp.bureau_score}).")

    if quote.capped_by_policy:
        approval_reasons.append("Guarantee limit capped at ₹6,00,000 policy ceiling.")

    return {
        "decision": "approved",
        "guarantee_limit_inr": quote.guarantee_limit_inr,
        "monthly_fee_inr": quote.monthly_fee_inr,
        "annual_fee_inr": quote.annual_fee_inr,
        "effective_rate_pct": quote.effective_rate_pct,
        "bureau_band": band,
        "rent_to_income_ratio": rent_to_income,
        "reasons": approval_reasons,
        "fairness_audit": _fairness_block(),
    }


def _classify_bureau_band(score: Optional[int], has_valid_cosigner: bool) -> str:
    if (score is None or score <= 0 or score < 680) and has_valid_cosigner:
        return "cosigner_thin"
    if score is not None and score >= 750:
        return "prime"
    return "standard"


def _fairness_block() -> dict:
    return {
        "used_inputs": USED_SCORING_INPUTS,
        "excluded_protected_proxies": EXCLUDED_PROTECTED_PROXY_ATTRIBUTES,
        "requires_counsel_review": True,
    }


def _declined(reasons: list[str], bureau_band: str, rent_to_income_ratio: float) -> dict:
    return {
        "decision": "declined",
        "guarantee_limit_inr": 0,
        "monthly_fee_inr": 0,
        "annual_fee_inr": 0,
        "effective_rate_pct": 0.0,
        "bureau_band": bureau_band,
        "rent_to_income_ratio": rent_to_income_ratio,
        "reasons": reasons,
        "fairness_audit": _fairness_block(),
    }
