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
Always output clear, structured Indian legal-ops guidance (note: inform users that final stamp duty & e-sign execution should be reviewed with counsel). Cite specific clause areas when reviewing terms (Lock-in, Notice Period, Rent Escalation, Security Deposit / NBFC Guarantee Substitution, Wear & Tear vs Damage, Force Majeure).
Format your response in clean plain text using simple bullet symbols (•) and line breaks—never use raw Markdown syntax like **bold**, *italics*, backticks, or # headings.`
      : `You are Zero Deposit's AI Rental Assistant helping tenants, landlords, property managers, and operations teams navigate India's rental lifecycle.
Be concise, practical, factual, and strictly grounded in the provided workspace context. Never fabricate lease numbers, fees, or inspection dates not present in the context. Note transparently that deposit guarantees and installments are provided solely through regulated NBFC/insurance partners.
Format your response in clean plain text using simple bullet symbols (•) and line breaks—never use raw Markdown syntax like **bold**, *italics*, backticks, or # headings.`;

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

export function buildGroundedWorkspaceBrief(params: {
  mode: 'rental_assistant' | 'smart_agreement';
  prompt?: string;
  contextSummary: string;
  role: string;
}): {
  reply: string;
  model: string;
  mode: 'rental_assistant' | 'smart_agreement';
} {
  let ctx: {
    role?: string;
    propertiesCount?: number;
    properties?: Array<{ title?: string; city?: string; e_stamp_state?: string }>;
    leases?: Array<{
      certificate_no?: string;
      property_title?: string;
      monthly_rent_inr?: number;
      guarantee_limit_inr?: number;
      end_date?: string | null;
      status?: string;
    }>;
    upcomingOrOverduePayments?: Array<{
      billing_month?: string;
      amount_inr?: number;
      status?: string;
      due_date?: string;
    }>;
    openMaintenanceCount?: number;
    financeApplicationsCount?: number;
  } = {};

  try {
    ctx = JSON.parse(params.contextSummary);
  } catch {
    ctx = {};
  }

  const leases = ctx.leases || [];
  const payments = ctx.upcomingOrOverduePayments || [];
  const properties = ctx.properties || [];
  const q = (params.prompt || '').toLowerCase();

  if (params.mode === 'smart_agreement' || /clause|lock-in|stamp|agreement|renewal|exit|settlement/i.test(q)) {
    const firstLease = leases[0];
    const firstProp = properties[0];
    const stateLabel = firstProp?.e_stamp_state || 'State e-Stamp / Maharashtra e-SBTR';
    return {
      reply: [
        `Zero Deposit Clause & Exit Brief (${params.role.toUpperCase()} Workspace)`,
        firstLease
          ? `• Active Lease Reference: #${firstLease.certificate_no} — ${firstLease.property_title} (₹${Number(firstLease.monthly_rent_inr || 0).toLocaleString('en-IN')}/mo · Cover ₹${Number(firstLease.guarantee_limit_inr || 0).toLocaleString('en-IN')}${firstLease.end_date ? ` · Ends ${firstLease.end_date}` : ''}).`
          : `• Active Portfolio: ${properties.length} property record(s) under ${stateLabel}.`,
        `• Lock-In & Notice Standard: Keep residential lock-in at ≤ 6 months with reciprocal 30-day digital notice under Model Tenancy Act 2021 rules.`,
        `• Zero-Deposit Exit Settlement Protection: Regulated NBFC guarantees exclude normal wear & tear (natural paint fade, nail marks) and enforce a 5-day counter-evidence window backed by the Move-In Digital Passport.`,
        `• Renewal Notice: Trigger rent escalation review (benchmark 5%–8% YoY) at least 45 days before expiry (${firstLease?.end_date || 'lease end'}). Use the Smart Agreement Builder on the right for a full state-stamped draft.`,
      ].join('\n'),
      model: 'zero-deposit-workspace-audit',
      mode: params.mode,
    };
  }

  const leaseLines = leases.length
    ? leases.map(
        (l) =>
          `  - #${l.certificate_no} (${l.property_title}): ₹${Number(l.monthly_rent_inr || 0).toLocaleString('en-IN')}/mo · Guarantee Cover ₹${Number(l.guarantee_limit_inr || 0).toLocaleString('en-IN')} · Status: ${l.status}${l.end_date ? ` · Ends ${l.end_date}` : ''}`
      )
    : ['  - No active leases scoped to this role yet.'];

  const paymentLines = payments.length
    ? payments.map(
        (p) =>
          `  - ${p.billing_month}: ₹${Number(p.amount_inr || 0).toLocaleString('en-IN')} (${String(p.status || 'due').toUpperCase()}, due ${p.due_date})`
      )
    : ['  - No pending or overdue rent invoices right now.'];

  return {
    reply: [
      `Grounded Workspace Brief (${params.role.toUpperCase()})`,
      `• Visible Properties: ${ctx.propertiesCount ?? properties.length}`,
      `• Scoped Leases (${leases.length}):`,
      ...leaseLines,
      `• Upcoming / Overdue Rent Invoices (${payments.length}):`,
      ...paymentLines,
      `• Open Maintenance Requests: ${ctx.openMaintenanceCount ?? 0} · Deposit Finance Records: ${ctx.financeApplicationsCount ?? 0}`,
      `• Compliance Note: Deposit guarantees & installments are arranged strictly via regulated NBFC/insurance partners under DPDP Act 2023 consent gating.`,
    ].join('\n'),
    model: 'zero-deposit-workspace-audit',
    mode: params.mode,
  };
}
