export const MIN_RENT_INR = 5_000;
export const MAX_COVERAGE_MONTHS = 10;
export const MIN_COVERAGE_MONTHS = 2;
export const POLICY_GUARANTEE_CAP_INR = 600_000;
export const MIN_MONTHLY_FEE_INR = 350;

export const BAND_MONTHLY_RATES: Record<string, number> = {
  prime: 0.0065,
  standard: 0.0085,
  cosigner_thin: 0.0078,
};

export interface PricingQuote {
  guarantee_limit_inr: number;
  monthly_fee_inr: number;
  annual_fee_inr: number;
  effective_rate_pct: number;
  capped_by_policy: boolean;
}

export function calculateGuaranteeLimit(
  monthlyRentInr: number,
  coverageMonths: number
): { limitInr: number; cappedByPolicy: boolean } {
  if (!Number.isFinite(monthlyRentInr) || !Number.isFinite(coverageMonths)) {
    return { limitInr: 0, cappedByPolicy: false };
  }
  if (monthlyRentInr <= 0 || coverageMonths <= 0) {
    return { limitInr: 0, cappedByPolicy: false };
  }
  const boundedMonths = Math.max(
    MIN_COVERAGE_MONTHS,
    Math.min(MAX_COVERAGE_MONTHS, Math.trunc(coverageMonths))
  );
  const rawLimit = Math.round(monthlyRentInr * boundedMonths);
  if (rawLimit > POLICY_GUARANTEE_CAP_INR) {
    return { limitInr: POLICY_GUARANTEE_CAP_INR, cappedByPolicy: true };
  }
  return { limitInr: Math.max(0, rawLimit), cappedByPolicy: false };
}

export function calculateMonthlyFee(guaranteeLimitInr: number, band: string): number {
  if (!Number.isFinite(guaranteeLimitInr) || guaranteeLimitInr <= 0) {
    return 0;
  }
  const rate = BAND_MONTHLY_RATES[band] ?? BAND_MONTHLY_RATES.standard;
  const rawFee = Math.round(guaranteeLimitInr * rate);
  return Math.max(MIN_MONTHLY_FEE_INR, rawFee);
}

export function priceEligibilityOffer(params: {
  monthlyRentInr: number;
  coverageMonths: number;
  band: string;
  approved: boolean;
}): PricingQuote {
  if (!params.approved) {
    return {
      guarantee_limit_inr: 0,
      monthly_fee_inr: 0,
      annual_fee_inr: 0,
      effective_rate_pct: 0,
      capped_by_policy: false,
    };
  }
  const { limitInr, cappedByPolicy } = calculateGuaranteeLimit(
    params.monthlyRentInr,
    params.coverageMonths
  );
  const monthlyFee = calculateMonthlyFee(limitInr, params.band);
  const ratePct =
    limitInr > 0 ? Math.round((monthlyFee / limitInr) * 100 * 100) / 100 : 0;

  return {
    guarantee_limit_inr: limitInr,
    monthly_fee_inr: monthlyFee,
    annual_fee_inr: monthlyFee * 12,
    effective_rate_pct: ratePct,
    capped_by_policy: cappedByPolicy,
  };
}
