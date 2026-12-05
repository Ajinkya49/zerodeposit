export type ConsentPurposeCode =
  | 'digilocker_ekyc'
  | 'account_aggregator_cashflow'
  | 'credit_bureau_soft_pull';

export const ELIGIBILITY_CONSENT_PURPOSES: {
  code: ConsentPurposeCode;
  label: string;
  retentionPolicy: string;
  providerType: 'digilocker' | 'account_aggregator' | 'credit_bureau';
}[] = [
  {
    code: 'digilocker_ekyc',
    label: 'DigiLocker eKYC (Aadhaar & PAN verification via Mock Setu DigiLocker adapter)',
    retentionPolicy: 'Delete pulled KYC payload immediately on consent revocation',
    providerType: 'digilocker',
  },
  {
    code: 'account_aggregator_cashflow',
    label: 'Account Aggregator 6-month Cashflow & NACH Return Check (Sahamati / Finvu Mock AA)',
    retentionPolicy: 'Delete FIP cashflow snapshot and lock assessment on consent revocation',
    providerType: 'account_aggregator',
  },
  {
    code: 'credit_bureau_soft_pull',
    label: 'Soft Credit Bureau Score & Thin-File Check (Mock CIBIL/Experian Soft Inquiry)',
    retentionPolicy: 'Delete bureau report payload and lock active quote on consent revocation',
    providerType: 'credit_bureau',
  },
];

export type ApplicantPresetKey =
  | 'salaried_prime'
  | 'student_thin_file'
  | 'new_migrant_low_history'
  | 'high_rti_over_limit'
  | 'bounced_nach'
  | 'low_bureau'
  | 'unverified_kyc';

export interface DigiLockerMockResult {
  adapterName: 'MockDigiLockerProvider';
  mode: 'mock';
  externalNetworkCallMade: false;
  kycVerified: boolean;
  panVerified: boolean;
  aadhaarVerified: boolean;
  referenceId: string;
  fetchedAt: string;
}

export interface AccountAggregatorMockResult {
  adapterName: 'MockAccountAggregatorProvider';
  mode: 'mock';
  externalNetworkCallMade: false;
  fipHandle: string;
  netMonthlyIncomeInr: number;
  cashflowStabilityMonths: number;
  nachOrChequeBounces6m: number;
  isStudentOrNewMigrant: boolean;
  referenceId: string;
  fetchedAt: string;
}

export interface CreditBureauMockResult {
  adapterName: 'MockCreditBureauProvider';
  mode: 'mock';
  externalNetworkCallMade: false;
  bureauName: 'MockCIBILSoftPull';
  bureauScore: number | null;
  thinFileFlag: boolean;
  inquiryType: 'soft_pull_no_score_impact';
  referenceId: string;
  fetchedAt: string;
}

export interface IKycProvider {
  readonly adapterName: string;
  pullEkyc(preset: ApplicantPresetKey, userId: string): DigiLockerMockResult;
}

export interface IAccountAggregatorProvider {
  readonly adapterName: string;
  pullCashflow(preset: ApplicantPresetKey, userId: string): AccountAggregatorMockResult;
}

export interface ICreditBureauProvider {
  readonly adapterName: string;
  pullSoftScore(preset: ApplicantPresetKey, userId: string): CreditBureauMockResult;
}

interface MockProfileFixture {
  label: string;
  description: string;
  kycVerified: boolean;
  netMonthlyIncomeInr: number;
  cashflowStabilityMonths: number;
  nachOrChequeBounces6m: number;
  bureauScore: number | null;
  isStudentOrNewMigrant: boolean;
}

export const MOCK_APPLICANT_PRESETS: Record<ApplicantPresetKey, MockProfileFixture> = {
  salaried_prime: {
    label: 'Salaried Prime (Bengaluru Tech)',
    description: 'Verified eKYC, ₹95,000/mo net inflow for 12 months, 0 NACH returns, bureau 782.',
    kycVerified: true,
    netMonthlyIncomeInr: 95_000,
    cashflowStabilityMonths: 12,
    nachOrChequeBounces6m: 0,
    bureauScore: 782,
    isStudentOrNewMigrant: false,
  },
  student_thin_file: {
    label: 'Student / PG Thin-File (Co-Signer Eligible)',
    description: 'Verified eKYC, ₹0 salaried inflow, no credit history — unlocks via parent/guardian co-signer.',
    kycVerified: true,
    netMonthlyIncomeInr: 0,
    cashflowStabilityMonths: 0,
    nachOrChequeBounces6m: 0,
    bureauScore: null,
    isStudent_or_new_migrant: true,
    isStudentOrNewMigrant: true,
  } as MockProfileFixture,
  new_migrant_low_history: {
    label: 'New Migrant to India / First Job (Tight RTI)',
    description: 'Verified eKYC, ₹52,000/mo stipend, 2 months history, no domestic bureau yet.',
    kycVerified: true,
    netMonthlyIncomeInr: 52_000,
    cashflowStabilityMonths: 2,
    nachOrChequeBounces6m: 0,
    bureauScore: null,
    isStudentOrNewMigrant: true,
  },
  high_rti_over_limit: {
    label: 'High Rent Burden (>55% RTI Decline)',
    description: 'Verified eKYC, ₹50,000/mo income vs high rent -> triggers transparent RTI decline reason.',
    kycVerified: true,
    netMonthlyIncomeInr: 50_000,
    cashflowStabilityMonths: 9,
    nachOrChequeBounces6m: 0,
    bureauScore: 735,
    isStudentOrNewMigrant: false,
  },
  bounced_nach: {
    label: 'Frequent NACH / Cheque Bounces (Decline)',
    description: 'Verified eKYC, ₹85,000/mo income, 3 NACH/ECS return events in last 6 months.',
    kycVerified: true,
    netMonthlyIncomeInr: 85_000,
    cashflowStabilityMonths: 8,
    nachOrChequeBounces6m: 3,
    bureauScore: 740,
    isStudentOrNewMigrant: false,
  },
  low_bureau: {
    label: 'Low Credit Bureau Band (<650 Decline)',
    description: 'Verified eKYC, ₹85,000/mo income, bureau score 610 below 650 policy floor.',
    kycVerified: true,
    netMonthlyIncomeInr: 85_000,
    cashflowStabilityMonths: 8,
    nachOrChequeBounces6m: 0,
    bureauScore: 610,
    isStudentOrNewMigrant: false,
  },
  unverified_kyc: {
    label: 'Incomplete DigiLocker eKYC (Decline)',
    description: 'DigiLocker PAN/Aadhaar fetch incomplete or timed out.',
    kycVerified: false,
    netMonthlyIncomeInr: 85_000,
    cashflowStabilityMonths: 8,
    nachOrChequeBounces6m: 0,
    bureauScore: 760,
    isStudentOrNewMigrant: false,
  },
};

export class MockDigiLockerProvider implements IKycProvider {
  readonly adapterName = 'MockDigiLockerProvider';

  pullEkyc(preset: ApplicantPresetKey, userId: string): DigiLockerMockResult {
    const fixture = MOCK_APPLICANT_PRESETS[preset] ?? MOCK_APPLICANT_PRESETS.salaried_prime;
    return {
      adapterName: 'MockDigiLockerProvider',
      mode: 'mock',
      externalNetworkCallMade: false,
      kycVerified: fixture.kycVerified,
      panVerified: fixture.kycVerified,
      aadhaarVerified: fixture.kycVerified,
      referenceId: `mock-dl-${userId.slice(-6)}-${Date.now()}`,
      fetchedAt: new Date().toISOString(),
    };
  }
}

export class MockAccountAggregatorProvider implements IAccountAggregatorProvider {
  readonly adapterName = 'MockAccountAggregatorProvider';

  pullCashflow(preset: ApplicantPresetKey, userId: string): AccountAggregatorMockResult {
    const fixture = MOCK_APPLICANT_PRESETS[preset] ?? MOCK_APPLICANT_PRESETS.salaried_prime;
    return {
      adapterName: 'MockAccountAggregatorProvider',
      mode: 'mock',
      externalNetworkCallMade: false,
      fipHandle: 'mock-aa-hdfc-salaried@finvu',
      netMonthlyIncomeInr: fixture.netMonthlyIncomeInr,
      cashflowStabilityMonths: fixture.cashflowStabilityMonths,
      nachOrChequeBounces6m: fixture.nachOrChequeBounces6m,
      isStudentOrNewMigrant: fixture.isStudentOrNewMigrant,
      referenceId: `mock-aa-${userId.slice(-6)}-${Date.now()}`,
      fetchedAt: new Date().toISOString(),
    };
  }
}

export class MockCreditBureauProvider implements ICreditBureauProvider {
  readonly adapterName = 'MockCreditBureauProvider';

  pullSoftScore(preset: ApplicantPresetKey, userId: string): CreditBureauMockResult {
    const fixture = MOCK_APPLICANT_PRESETS[preset] ?? MOCK_APPLICANT_PRESETS.salaried_prime;
    return {
      adapterName: 'MockCreditBureauProvider',
      mode: 'mock',
      externalNetworkCallMade: false,
      bureauName: 'MockCIBILSoftPull',
      bureauScore: fixture.bureauScore,
      thinFileFlag: fixture.bureauScore === null,
      inquiryType: 'soft_pull_no_score_impact',
      referenceId: `mock-cb-${userId.slice(-6)}-${Date.now()}`,
      fetchedAt: new Date().toISOString(),
    };
  }
}
