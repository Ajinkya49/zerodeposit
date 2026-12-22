import { GoogleGenAI } from '@google/genai';

export class AiNotConfiguredError extends Error {
  readonly statusCode = 503;
  readonly code = 'GEMINI_NOT_CONFIGURED';
  constructor(message: string) {
    super(message);
    this.name = 'AiNotConfiguredError';
  }
}

export class AiUpstreamError extends Error {
  readonly statusCode = 502;
  readonly code = 'AI_UPSTREAM_ERROR';
  constructor(message: string) {
    super(message);
    this.name = 'AiUpstreamError';
  }
}

function resolveGeminiApiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY' || key.length < 10) {
    return null;
  }
  return key;
}

export function isGeminiConfigured(): boolean {
  return resolveGeminiApiKey() !== null;
}

export async function runRentalOsAiAssistant(params: {
  mode: 'rental_assistant' | 'smart_agreement';
  prompt: string;
  contextSummary: string;
  role: string;
}): Promise<{
  reply: string;
  model: string;
  mode: 'rental_assistant' | 'smart_agreement';
}> {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    throw new AiNotConfiguredError(
      'GEMINI_API_KEY is not configured. Add a valid Gemini API key in AI Studio Settings > Secrets to enable live AI responses.'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const systemInstruction =
    params.mode === 'smart_agreement'
      ? `You are Zero Deposit's Smart Agreement Assistant specializing in Indian residential Leave & License agreements, State Stamp Act rules (Maharashtra e-SBTR, Karnataka e-Stamp, Delhi/Haryana Stamp), Model Tenancy Act 2021, and regulated NBFC security deposit guarantees.
Always output clear, structured Indian legal-ops guidance (note: inform users that final stamp duty & e-sign execution should be reviewed with counsel). Cite specific clause areas when reviewing terms (Lock-in, Notice Period, Rent Escalation, Security Deposit / NBFC Guarantee Substitution, Wear & Tear vs Damage, Force Majeure).`
      : `You are Zero Deposit's AI Rental Assistant helping tenants, landlords, property managers, and operations teams navigate India's rental lifecycle.
Be concise, practical, factual, and strictly grounded in the provided workspace context. Never fabricate lease numbers, fees, or inspection dates not present in the context. Note transparently that deposit guarantees and installments are provided solely through regulated NBFC/insurance partners.`;

  const fullInput = [
    `Active Workspace Role: ${params.role}`,
    `Grounded Zero Deposit Context:\n${params.contextSummary}`,
    `User Request:\n${params.prompt.trim()}`,
  ].join('\n\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: fullInput,
      system_instruction: systemInstruction,
      store: false,
    });

    const text =
      (interaction as { output_text?: string; outputs?: Array<{ text?: string }> }).output_text ||
      (interaction as { outputs?: Array<{ text?: string }> }).outputs
        ?.map((o) => o.text || '')
        .join('\n')
        .trim() ||
      '';

    if (!text) {
      throw new AiUpstreamError('AI model returned an empty response.');
    }

    return {
      reply: text,
      model: 'gemini-helium',
      mode: params.mode,
    };
  } catch (err) {
    if (err instanceof AiNotConfiguredError || err instanceof AiUpstreamError) {
      throw err;
    }
    const detail = err instanceof Error ? err.message : 'Upstream Gemini request failed.';
    throw new AiUpstreamError(`Gemini API request failed: ${detail}`);
  }
}

export interface ClauseHighlight {
  clauseId: string;
  title: string;
  riskLevel: 'standard' | 'attention' | 'protected';
  summary: string;
}

export function buildSmartAgreementAnalysis(input: {
  city: string;
  propertyTitle: string;
  monthlyRentInr: number;
  depositOption: string;
  guaranteeLimitInr: number;
  termMonths: number;
  noticeDays: number;
  lockInMonths: number;
  escalationPct: number;
}): {
  draftTitle: string;
  eStampDutyEstimateInr: number;
  agreementType: string;
  highlights: ClauseHighlight[];
  draftText: string;
} {
  const isMumbaiOrPune = /mumbai|pune|maharashtra/i.test(input.city);
  const agreementType = isMumbaiOrPune
    ? 'Maharashtra Leave & License Agreement (e-SBTR Registration Ready)'
    : 'Model Tenancy Act Compliant Residential Rental Agreement (State e-Stamp)';
  const eStampDutyEstimateInr = isMumbaiOrPune
    ? Math.max(1000, Math.round(input.monthlyRentInr * input.termMonths * 0.0025))
    : 500;

  const depositClause =
    input.depositOption === 'zero_deposit'
      ? `Clause 4 (Zero-Deposit Partner Guarantee): Cash security deposit is waived (Rs. 0). Regulated NBFC Partner issues Certificate #PENDING up to Rs. ${input.guaranteeLimitInr.toLocaleString('en-IN')}.`
      : input.depositOption === 'reduced_deposit'
        ? `Clause 4 (Reduced Deposit + Surety): Tenant pays 1 month refundable deposit (Rs. ${input.monthlyRentInr.toLocaleString('en-IN')}) plus Partner Surety Guarantee covering remaining coverage.`
        : `Clause 4 (Standard / Installment Deposit): Security deposit governed by 2-month cap under Model Tenancy Act guidelines.`;

  const highlights: ClauseHighlight[] = [
    {
      clauseId: 'Clause 4',
      title: 'Deposit Protection & Regulated Partner Terms',
      riskLevel: 'protected',
      summary: depositClause,
    },
    {
      clauseId: 'Clause 7.1',
      title: `Lock-In (${input.lockInMonths} mo) & Notice Period (${input.noticeDays} days)`,
      riskLevel: input.lockInMonths > 6 ? 'attention' : 'standard',
      summary:
        input.lockInMonths > 6
          ? `Lock-in exceeds 6 months; early exit may forfeit 1 month equivalent unless mutually waived.`
          : `Balanced ${input.lockInMonths}-month lock-in with mutual ${input.noticeDays}-day written notice via Zero Deposit.`,
    },
    {
      clauseId: 'Clause 8.2',
      title: 'Move-Out Inspection & 5-Day Dispute Window',
      riskLevel: 'protected',
      summary:
        'Normal wear & tear (nail holes, natural paint fade) excluded from deductions. Timestamped Move-In Digital Passport governs comparison.',
    },
    {
      clauseId: 'Clause 9.4',
      title: `Annual Escalation (${input.escalationPct}%) & Renewal Alert`,
      riskLevel: input.escalationPct > 8 ? 'attention' : 'standard',
      summary:
        input.escalationPct > 8
          ? `Escalation of ${input.escalationPct}% exceeds standard 5%–8% metro benchmark; consider negotiating to 5% on 11-month renewal.`
          : `Standard ${input.escalationPct}% annual escalation triggered only upon renewal mutually signed 30 days prior to expiry.`,
    },
  ];

  const draftText = [
    `${agreementType.toUpperCase()}`,
    `Property: ${input.propertyTitle} (${input.city})`,
    `Term: ${input.termMonths} Months · Stamp Instrument Est.: Rs. ${eStampDutyEstimateInr.toLocaleString('en-IN')}`,
    ``,
    `1. MONTHLY LICENSE FEE / RENT: Rs. ${input.monthlyRentInr.toLocaleString('en-IN')} payable on or before the 5th of each calendar month via Zero Deposit UPI AutoPay / NACH.`,
    `2. ${depositClause}`,
    `3. LOCK-IN & NOTICE: Mutual lock-in of ${input.lockInMonths} months. Post lock-in, either party may serve ${input.noticeDays} days notice digitally.`,
    `4. DIGITAL PASSPORT & INSPECTION: Joint Move-In Digital Passport photo/video baseline attached on commencement date controls exit settlement.`,
    `5. RENEWAL & ESCALATION: Automated reminder issued 45 days prior to expiry; renewal rent escalation capped at ${input.escalationPct}%.`,
    `6. DPDP ACT 2023 COMPLIANCE: Tenant eKYC, PAN, and AA cashflow records remain consent-gated and automatically purgable upon termination.`,
  ].join('\n');

  return {
    draftTitle: `${input.propertyTitle} · ${input.termMonths}-Month Draft`,
    eStampDutyEstimateInr,
    agreementType,
    highlights,
    draftText,
  };
}
