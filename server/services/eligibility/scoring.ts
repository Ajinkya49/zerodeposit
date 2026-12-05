import { MIN_RENT_INR, priceEligibilityOffer } from './pricing.ts';

export const EXCLUDED_PROTECTED_PROXY_ATTRIBUTES = [
  'gender',
  'religion',
  'caste',
  'marital_status',
  'age',
  'date_of_birth',
  'pincode',
  'locality',
  'surname',
  'employer_name',
] as const;

export const USED_SCORING_INPUTS = [
  'monthly_rent_inr',
  'requested_coverage_months',
  'kyc_verified',
  'net_monthly_income_inr',
  'cashflow_stability_months',
  'nach_or_cheque_bounces_6m',
  'bureau_score',
  'is_student_or_new_migrant',
  'cosigner_verified_income_and_bureau',
] as const;

export interface CoSignerInput {
  kyc_verified: boolean;
  net_monthly_income_inr: number;
  bureau_score: number;
  relation: string;
}

export interface EligibilityInput {
  monthly_rent_inr: number;
  requested_coverage_months: number;
  kyc_verified: boolean;
  net_monthly_income_inr: number;
  cashflow_stability_months: number;
  nach_or_cheque_bounces_6m: number;
  bureau_score: number | null;
  is_student_or_new_migrant?: boolean;
  cosigner?: CoSignerInput | null;
}

export interface EligibilityDecisionResult {
  decision: 'approved' | 'cosigner_required' | 'declined';
  guarantee_limit_inr: number;
  monthly_fee_inr: number;
  annual_fee_inr: number;
  effective_rate_pct: number;
  bureau_band: string;
  rent_to_income_ratio: number;
  reasons: string[];
  fairness_audit: {
    used_inputs: readonly string[];
    excluded_protected_proxies: readonly string[];
    requires_counsel_review: boolean;
  };
}

/**
 * Strips any protected or proxy fields from an arbitrary payload so downstream
 * rule evaluation operates strictly on allowlisted financial/KYC attributes.
 */
export function sanitizeScoringInput(raw: Record<string, unknown>): EligibilityInput {
  const cosignerRaw = raw.cosigner as Record<string, unknown> | null | undefined;
  const cosigner: CoSignerInput | null = cosignerRaw
    ? {
        kyc_verified: Boolean(cosignerRaw.kyc_verified),
        net_monthly_income_inr: Math.max(0, Math.trunc(Number(cosignerRaw.net_monthly_income_inr || 0))),
        bureau_score: Math.max(0, Math.trunc(Number(cosignerRaw.bureau_score || 0))),
        relation: String(cosignerRaw.relation || 'parent'),
      }
    : null;

  const rawScore = raw.bureau_score;
  const bureauScore =
    rawScore === null || rawScore === undefined ? null : Math.trunc(Number(rawScore));

  return {
    monthly_rent_inr: Math.trunc(Number(raw.monthly_rent_inr || 0)),
    requested_coverage_months: Math.trunc(Number(raw.requested_coverage_months || 6)),
    kyc_verified: Boolean(raw.kyc_verified),
    net_monthly_income_inr: Math.max(0, Math.trunc(Number(raw.net_monthly_income_inr || 0))),
    cashflow_stability_months: Math.max(0, Math.trunc(Number(raw.cashflow_stability_months || 0))),
    nach_or_cheque_bounces_6m: Math.max(0, Math.trunc(Number(raw.nach_or_cheque_bounces_6m || 0))),
    bureau_score: Number.isNaN(bureauScore) ? null : bureauScore,
    is_student_or_new_migrant: Boolean(raw.is_student_or_new_migrant),
    cosigner,
  };
}

function classifyBureauBand(score: number | null, hasValidCosigner: boolean): string {
  if ((score === null || score <= 0 || score < 680) && hasValidCosigner) {
    return 'cosigner_thin';
  }
  if (score !== null && score >= 750) {
    return 'prime';
  }
  return 'standard';
}

function fairnessBlock() {
  return {
    used_inputs: USED_SCORING_INPUTS,
    excluded_protected_proxies: EXCLUDED_PROTECTED_PROXY_ATTRIBUTES,
    requires_counsel_review: true,
  };
}

function declinedResult(
  reasons: string[],
  bureauBand: string,
  rentToIncomeRatio: number
): EligibilityDecisionResult {
  return {
    decision: 'declined',
    guarantee_limit_inr: 0,
    monthly_fee_inr: 0,
    annual_fee_inr: 0,
    effective_rate_pct: 0,
    bureau_band: bureauBand,
    rent_to_income_ratio: rentToIncomeRatio,
    reasons,
    fairness_audit: fairnessBlock(),
  };
}

function formatInrComma(value: number): string {
  return Math.trunc(value).toLocaleString('en-US');
}

export function evaluateEligibilityV1(inp: EligibilityInput): EligibilityDecisionResult {
  const reasons: string[] = [];

  if (inp.monthly_rent_inr < MIN_RENT_INR) {
    return declinedResult(
      [
        `Monthly rent ₹${formatInrComma(inp.monthly_rent_inr)} is below the minimum ₹${formatInrComma(MIN_RENT_INR)} policy threshold.`,
      ],
      'ineligible',
      0
    );
  }

  if (!inp.kyc_verified) {
    return declinedResult(
      ['DigiLocker Aadhaar/PAN eKYC verification is incomplete.'],
      'unverified',
      0
    );
  }

  const hasValidCosigner = Boolean(
    inp.cosigner &&
      inp.cosigner.kyc_verified &&
      inp.cosigner.net_monthly_income_inr >= inp.monthly_rent_inr * 2 &&
      inp.cosigner.bureau_score >= 700
  );

  let effectiveIncome = Math.max(0, inp.net_monthly_income_inr);
  if (hasValidCosigner && inp.cosigner) {
    effectiveIncome += inp.cosigner.net_monthly_income_inr;
  }

  if (effectiveIncome <= 0) {
    if (inp.is_student_or_new_migrant && !hasValidCosigner) {
      return {
        decision: 'cosigner_required',
        guarantee_limit_inr: 0,
        monthly_fee_inr: 0,
        annual_fee_inr: 0,
        effective_rate_pct: 0,
        bureau_band: 'thin_file',
        rent_to_income_ratio: 9.99,
        reasons: [
          'No regular domestic salary inflow detected for student/new-migrant profile. Attach a verified co-signer (income >= 2x rent and bureau >= 700) to unlock eligibility.',
        ],
        fairness_audit: fairnessBlock(),
      };
    }
    return declinedResult(
      ['Verified monthly net income from Account Aggregator is ₹0.'],
      'insufficient_income',
      9.99
    );
  }

  const rentToIncome = Math.round((inp.monthly_rent_inr / effectiveIncome) * 100) / 100;

  if (inp.nach_or_cheque_bounces_6m > 1) {
    reasons.push(
      `Account Aggregator detected ${inp.nach_or_cheque_bounces_6m} NACH/ECS or cheque return events in the last 6 months (policy max: 1).`
    );
  }

  if (inp.cashflow_stability_months < 3 && !hasValidCosigner) {
    reasons.push(
      `Cashflow stability is ${inp.cashflow_stability_months} months; at least 3 consecutive months of inflows or a verified co-signer is required.`
    );
  }

  if (rentToIncome > 0.55) {
    reasons.push(
      `Rent-to-income ratio is ${Math.round(rentToIncome * 100)}% (exceeds 55% maximum affordability ceiling).`
    );
  } else if (rentToIncome > 0.45 && !hasValidCosigner) {
    return {
      decision: 'cosigner_required',
      guarantee_limit_inr: 0,
      monthly_fee_inr: 0,
      annual_fee_inr: 0,
      effective_rate_pct: 0,
      bureau_band: classifyBureauBand(inp.bureau_score, hasValidCosigner),
      rent_to_income_ratio: rentToIncome,
      reasons: [
        `Rent-to-income ratio is ${Math.round(rentToIncome * 100)}% (above 45% solo threshold). Add a verified co-signer to reduce combined burden below 45%.`,
      ],
      fairness_audit: fairnessBlock(),
    };
  }

  const score = inp.bureau_score;
  if (score === null || score <= 0) {
    if (!hasValidCosigner) {
      return {
        decision: 'cosigner_required',
        guarantee_limit_inr: 0,
        monthly_fee_inr: 0,
        annual_fee_inr: 0,
        effective_rate_pct: 0,
        bureau_band: 'thin_file',
        rent_to_income_ratio: rentToIncome,
        reasons: [
          'No active credit bureau history found (new-to-credit / student / recent migrant). Add a verified co-signer with bureau >= 700.',
        ],
        fairness_audit: fairnessBlock(),
      };
    }
  } else if (score < 650) {
    if (!hasValidCosigner || score < 600) {
      reasons.push(
        `Soft credit bureau score (${score}) is below the minimum 650 threshold for guarantee underwriting.`
      );
    }
  }

  if (reasons.length > 0) {
    return declinedResult(
      reasons,
      classifyBureauBand(inp.bureau_score, hasValidCosigner),
      rentToIncome
    );
  }

  const band = classifyBureauBand(inp.bureau_score, hasValidCosigner);
  const quote = priceEligibilityOffer({
    monthlyRentInr: inp.monthly_rent_inr,
    coverageMonths: inp.requested_coverage_months,
    band,
    approved: true,
  });

  const approvalReasons = [
    'DigiLocker Aadhaar & PAN identity verified.',
    `Combined rent-to-income ratio is ${Math.round(rentToIncome * 100)}% (within policy limit).`,
    `Cashflow history verified (${inp.cashflow_stability_months} months, ${inp.nach_or_cheque_bounces_6m} return events).`,
  ];

  if (hasValidCosigner && inp.cosigner) {
    approvalReasons.push(
      `Backed by verified ${inp.cosigner.relation} co-signer (bureau ${inp.cosigner.bureau_score}).`
    );
  } else {
    approvalReasons.push(
      `Soft bureau band classified as '${band}' (score ${inp.bureau_score}).`
    );
  }

  if (quote.capped_by_policy) {
    approvalReasons.push('Guarantee limit capped at ₹6,00,000 policy ceiling.');
  }

  return {
    decision: 'approved',
    guarantee_limit_inr: quote.guarantee_limit_inr,
    monthly_fee_inr: quote.monthly_fee_inr,
    annual_fee_inr: quote.annual_fee_inr,
    effective_rate_pct: quote.effective_rate_pct,
    bureau_band: band,
    rent_to_income_ratio: rentToIncome,
    reasons: approvalReasons,
    fairness_audit: fairnessBlock(),
  };
}
