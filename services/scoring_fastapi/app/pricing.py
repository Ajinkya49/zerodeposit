from dataclasses import dataclass

MIN_RENT_INR = 5_000
MAX_COVERAGE_MONTHS = 10
MIN_COVERAGE_MONTHS = 2
POLICY_GUARANTEE_CAP_INR = 600_000
MIN_MONTHLY_FEE_INR = 350

BAND_MONTHLY_RATES = {
    "prime": 0.0065,          # 0.65% of guarantee limit per month
    "standard": 0.0085,       # 0.85% of guarantee limit per month
    "cosigner_thin": 0.0078,  # 0.78% when backed by verified co-signer
}


@dataclass(frozen=True)
class PricingQuote:
    guarantee_limit_inr: int
    monthly_fee_inr: int
    annual_fee_inr: int
    effective_rate_pct: float
    capped_by_policy: bool


def calculate_guarantee_limit(monthly_rent_inr: int, coverage_months: int) -> tuple[int, bool]:
    if monthly_rent_inr <= 0 or coverage_months <= 0:
        return 0, False
    bounded_months = max(MIN_COVERAGE_MONTHS, min(MAX_COVERAGE_MONTHS, int(coverage_months)))
    raw_limit = int(round(monthly_rent_inr * bounded_months))
    if raw_limit > POLICY_GUARANTEE_CAP_INR:
        return POLICY_GUARANTEE_CAP_INR, True
    return max(0, raw_limit), False


def calculate_monthly_fee(guarantee_limit_inr: int, band: str) -> int:
    if guarantee_limit_inr <= 0:
        return 0
    rate = BAND_MONTHLY_RATES.get(band, BAND_MONTHLY_RATES["standard"])
    raw_fee = int(round(guarantee_limit_inr * rate))
    return max(MIN_MONTHLY_FEE_INR, raw_fee)


def price_eligibility_offer(
    monthly_rent_inr: int, coverage_months: int, band: str, approved: bool
) -> PricingQuote:
    if not approved:
        return PricingQuote(
            guarantee_limit_inr=0,
            monthly_fee_inr=0,
            annual_fee_inr=0,
            effective_rate_pct=0.0,
            capped_by_policy=False,
        )
    limit_inr, capped = calculate_guarantee_limit(monthly_rent_inr, coverage_months)
    monthly_fee = calculate_monthly_fee(limit_inr, band)
    rate_pct = round((monthly_fee / limit_inr) * 100, 2) if limit_inr > 0 else 0.0
    return PricingQuote(
        guarantee_limit_inr=limit_inr,
        monthly_fee_inr=monthly_fee,
        annual_fee_inr=monthly_fee * 12,
        effective_rate_pct=rate_pct,
        capped_by_policy=capped,
    )
