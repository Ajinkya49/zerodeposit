import { FormEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Copy,
  FileSignature,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { ApiError, apiRequest } from '../lib/apiClient';
import { formatInr } from '../data/rentalOsCatalog';

interface ClauseHighlight {
  clauseId: string;
  title: string;
  riskLevel: 'standard' | 'attention' | 'protected';
  summary: string;
}

interface SmartAgreementResult {
  draftTitle: string;
  eStampDutyEstimateInr: number;
  agreementType: string;
  highlights: ClauseHighlight[];
  draftText: string;
}

interface AiMessage {
  id: string;
  sender: 'user' | 'assistant' | 'notice';
  text: string;
  model?: string;
}

interface AiAssistantPanelProps {
  token: string;
  role: string;
  defaultPropertyTitle?: string;
  defaultCity?: string;
  onToast: (msg: string) => void;
}

const STARTER_PROMPTS = [
  'Summarize my active leases, rent due dates, and open maintenance requests.',
  'How does Zero-Deposit Guarantee protect my exit deposit settlement window?',
  'Check renewal deadlines and standard lock-in terms in Indian Leave & License agreements.',
];

export function AiAssistantPanel({
  token,
  role,
  defaultPropertyTitle = 'Verma Courtyard 2BHK',
  defaultCity = 'Bengaluru',
  onToast,
}: AiAssistantPanelProps) {
  // AI Chat State
  const [assistantMode, setAssistantMode] = useState<'rental_assistant' | 'smart_agreement'>(
    'rental_assistant'
  );
  const [prompt, setPrompt] = useState('');
  const [asking, setAsking] = useState(false);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [messages, setMessages] = useState<AiMessage[]>([
    {
      id: 'welcome',
      sender: 'assistant',
      text: `Ask anything about your ${role} workspace—leases, rent payments, deposit guarantee eligibility, maintenance tickets, or Indian rental agreement clauses. Responses are grounded directly in your live Zero Deposit records.`,
    },
  ]);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => {
        setGeminiConfigured(Boolean(data?.geminiConfigured));
      })
      .catch(() => {
        setGeminiConfigured(false);
      });
  }, []);

  // Smart Agreement Builder State
  const [city, setCity] = useState(defaultCity);
  const [propertyTitle, setPropertyTitle] = useState(defaultPropertyTitle);
  const [monthlyRent, setMonthlyRent] = useState('42000');
  const [depositOption, setDepositOption] = useState<'zero_deposit' | 'reduced_deposit' | 'installment'>(
    'zero_deposit'
  );
  const [termMonths, setTermMonths] = useState('11');
  const [noticeDays, setNoticeDays] = useState('30');
  const [lockInMonths, setLockInMonths] = useState('6');
  const [escalationPct, setEscalationPct] = useState('5');
  const [buildingDraft, setBuildingDraft] = useState(false);
  const [draftResult, setDraftResult] = useState<SmartAgreementResult | null>(null);

  const runWorkspaceBrief = async (textToAsk?: string) => {
    const res = await apiRequest<{
      reply: string;
      model: string;
      mode: 'rental_assistant' | 'smart_agreement';
    }>('/api/ai/workspace-brief', {
      method: 'POST',
      token,
      body: {
        mode: assistantMode,
        prompt: textToAsk || 'Summarize active leases, payments, and maintenance status.',
      },
    });
    return res;
  };

  const sendAiQuery = async (textToAsk: string) => {
    const clean = textToAsk.trim();
    if (clean.length < 3 || asking) return;
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, sender: 'user', text: clean },
    ]);
    setPrompt('');
    setAsking(true);
    try {
      const endpoint =
        geminiConfigured === false ? '/api/ai/workspace-brief' : '/api/ai/assistant';
      const res = await apiRequest<{
        reply: string;
        model: string;
        mode: 'rental_assistant' | 'smart_agreement';
      }>(endpoint, {
        method: 'POST',
        token,
        body: {
          mode: assistantMode,
          prompt: clean,
        },
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          sender: 'assistant',
          text: res.reply,
          model: res.model,
        },
      ]);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'GEMINI_NOT_CONFIGURED') {
        try {
          const brief = await runWorkspaceBrief(clean);
          setGeminiConfigured(false);
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              sender: 'assistant',
              text: brief.reply,
              model: brief.model,
            },
          ]);
        } catch {
          setMessages((prev) => [
            ...prev,
            {
              id: `err-${Date.now()}`,
              sender: 'notice',
              text: 'Unable to generate workspace summary right now.',
            },
          ]);
        }
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            sender: 'notice',
            text: err instanceof Error ? err.message : 'Unable to reach rental assistant.',
          },
        ]);
      }
    } finally {
      setAsking(false);
    }
  };

  const handleChatSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendAiQuery(prompt);
  };

  const handleGenerateDraft = async (e: FormEvent) => {
    e.preventDefault();
    setBuildingDraft(true);
    try {
      const rent = Math.max(5000, Number(monthlyRent || 35000));
      const res = await apiRequest<{ analysis: SmartAgreementResult }>(
        '/api/ai/smart-agreement-draft',
        {
          method: 'POST',
          token,
          body: {
            city,
            propertyTitle,
            monthlyRentInr: rent,
            depositOption,
            guaranteeLimitInr: rent * 6,
            termMonths: Number(termMonths || 11),
            noticeDays: Number(noticeDays || 30),
            lockInMonths: Number(lockInMonths || 6),
            escalationPct: Number(escalationPct || 5),
          },
        }
      );
      setDraftResult(res.analysis);
      onToast('Smart agreement clauses & stamp duty estimate ready.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not build agreement draft.');
    } finally {
      setBuildingDraft(false);
    }
  };

  const handleCopyDraft = () => {
    if (!draftResult || typeof navigator === 'undefined' || !navigator.clipboard) return;
    navigator.clipboard.writeText(draftResult.draftText).then(() => {
      onToast('Agreement draft copied to clipboard.');
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-outline">
      {/* Left: AI Rental Assistant (Gemini Server-Side) */}
      <section className="lg:col-span-6 p-6 flex flex-col justify-between gap-4">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-label text-xs font-semibold text-primary mb-1 flex items-center gap-1.5">
                <Bot className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Competitive Advantage · AI Rental Assistant</span>
              </p>
              <h2 className="font-headline text-xl font-semibold text-on-surface">
                Context-grounded rental intelligence copilot
              </h2>
            </div>

            <div className="flex items-center gap-1 bg-surface-subtle border border-outline rounded p-0.5">
              <button
                type="button"
                onClick={() => setAssistantMode('rental_assistant')}
                className={`px-2.5 py-1 rounded font-label text-xs font-medium cursor-pointer ${
                  assistantMode === 'rental_assistant'
                    ? 'bg-surface text-on-surface shadow-xs'
                    : 'text-on-surface-muted'
                }`}
              >
                Workspace Q&A
              </button>
              <button
                type="button"
                onClick={() => setAssistantMode('smart_agreement')}
                className={`px-2.5 py-1 rounded font-label text-xs font-medium cursor-pointer ${
                  assistantMode === 'smart_agreement'
                    ? 'bg-surface text-on-surface shadow-xs'
                    : 'text-on-surface-muted'
                }`}
              >
                Clause Advisor
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {STARTER_PROMPTS.map((starter) => (
              <button
                key={starter}
                type="button"
                onClick={() => void sendAiQuery(starter)}
                disabled={asking}
                className="text-left px-2.5 py-1.5 rounded border border-outline bg-surface-subtle hover:border-primary/40 font-label text-xs text-on-surface transition-colors cursor-pointer"
              >
                {starter}
              </button>
            ))}
          </div>

          <div className="border border-outline rounded-lg bg-surface-subtle/60 p-4 space-y-3 max-h-[380px] overflow-y-auto">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`p-3 rounded-md text-sm leading-relaxed whitespace-pre-wrap ${
                  m.sender === 'user'
                    ? 'bg-primary text-on-primary ml-8'
                    : m.sender === 'notice'
                      ? 'bg-warning-container text-on-warning-container border border-warning/30'
                      : 'bg-surface border border-outline text-on-surface mr-4'
                }`}
              >
                {m.text}
                {m.model && (
                  <span className="block font-mono text-[10px] text-on-surface-muted mt-1.5">
                    Grounded via {m.model}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>

        <form onSubmit={handleChatSubmit} className="flex items-center gap-2 pt-2">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ask about rent schedules, lock-in clauses, maintenance, or deposits..."
            className="flex-1 h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface"
          />
          <button
            type="submit"
            disabled={asking || prompt.trim().length < 3}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep transition-colors cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{asking ? 'Thinking...' : 'Ask'}</span>
          </button>
        </form>
      </section>

      {/* Right: Smart Agreement Draft Builder & Risk Highlighter */}
      <section className="lg:col-span-6 p-6 space-y-5">
        <div>
          <p className="font-label text-xs font-semibold text-primary mb-1 flex items-center gap-1.5">
            <FileSignature className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Competitive Advantage · Smart Agreement Assistant</span>
          </p>
          <h2 className="font-headline text-xl font-semibold text-on-surface">
            Model Tenancy Act draft & clause risk scanner
          </h2>
        </div>

        <form onSubmit={handleGenerateDraft} className="space-y-3 border border-outline rounded-lg p-4 bg-surface-subtle/50">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-label text-xs font-medium text-on-surface mb-1">
                Property Name
              </label>
              <input
                type="text"
                value={propertyTitle}
                onChange={(e) => setPropertyTitle(e.target.value)}
                className="w-full h-9 px-3 rounded border border-outline bg-surface text-sm"
                required
              />
            </div>
            <div>
              <label className="block font-label text-xs font-medium text-on-surface mb-1">
                City (State Stamp Rules)
              </label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full h-9 px-3 rounded border border-outline bg-surface text-sm"
              >
                <option value="Bengaluru">Bengaluru (Karnataka e-Stamp)</option>
                <option value="Mumbai">Mumbai (Maharashtra e-SBTR)</option>
                <option value="Pune">Pune (Maharashtra e-SBTR)</option>
                <option value="Gurugram">Gurugram (Haryana e-Stamp)</option>
                <option value="Hyderabad">Hyderabad (Telangana e-Stamp)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-label text-xs font-medium text-on-surface mb-1">
                Rent (INR)
              </label>
              <input
                type="number"
                min={5000}
                value={monthlyRent}
                onChange={(e) => setMonthlyRent(e.target.value)}
                className="w-full h-9 px-2.5 rounded border border-outline bg-surface font-mono text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block font-label text-xs font-medium text-on-surface mb-1">
                Term (Mo)
              </label>
              <input
                type="number"
                min={3}
                max={36}
                value={termMonths}
                onChange={(e) => setTermMonths(e.target.value)}
                className="w-full h-9 px-2.5 rounded border border-outline bg-surface font-mono text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block font-label text-xs font-medium text-on-surface mb-1">
                Lock-in (Mo)
              </label>
              <input
                type="number"
                min={0}
                max={12}
                value={lockInMonths}
                onChange={(e) => setLockInMonths(e.target.value)}
                className="w-full h-9 px-2.5 rounded border border-outline bg-surface font-mono text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block font-label text-xs font-medium text-on-surface mb-1">
                Escalation (%)
              </label>
              <input
                type="number"
                min={0}
                max={15}
                value={escalationPct}
                onChange={(e) => setEscalationPct(e.target.value)}
                className="w-full h-9 px-2.5 rounded border border-outline bg-surface font-mono text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-label text-xs font-medium text-on-surface mb-1">
                Deposit Structure
              </label>
              <select
                value={depositOption}
                onChange={(e) =>
                  setDepositOption(
                    e.target.value as 'zero_deposit' | 'reduced_deposit' | 'installment'
                  )
                }
                className="w-full h-9 px-3 rounded border border-outline bg-surface text-sm"
              >
                <option value="zero_deposit">Zero-Deposit Partner Guarantee</option>
                <option value="reduced_deposit">Reduced 1-Mo Cash + Surety</option>
                <option value="installment">Standard / EMI Installment</option>
              </select>
            </div>
            <div>
              <label className="block font-label text-xs font-medium text-on-surface mb-1">
                Notice Period (Days)
              </label>
              <input
                type="number"
                min={15}
                max={90}
                value={noticeDays}
                onChange={(e) => setNoticeDays(e.target.value)}
                className="w-full h-9 px-3 rounded border border-outline bg-surface font-mono text-sm tabular-nums"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={buildingDraft}
            className="w-full h-9 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{buildingDraft ? 'Analyzing clauses...' : 'Generate Smart Agreement Draft'}</span>
          </button>
        </form>

        {draftResult && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-lg border border-outline bg-surface-subtle flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-label text-xs font-semibold text-primary">
                  {draftResult.agreementType}
                </p>
                <p className="font-title text-sm font-semibold text-on-surface">
                  {draftResult.draftTitle}
                </p>
              </div>
              <span className="font-mono text-xs font-semibold text-on-surface tabular-nums">
                Est. Stamp Duty: {formatInr(draftResult.eStampDutyEstimateInr)}
              </span>
            </div>

            <div className="space-y-2">
              {draftResult.highlights.map((h) => (
                <div
                  key={h.clauseId}
                  className="p-3 rounded border border-outline bg-surface flex items-start gap-2.5"
                >
                  {h.riskLevel === 'attention' ? (
                    <AlertTriangle className="w-4 h-4 text-warning mt-0.5 shrink-0" aria-hidden="true" />
                  ) : h.riskLevel === 'protected' ? (
                    <ShieldCheck className="w-4 h-4 text-success mt-0.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-primary mt-0.5 shrink-0" aria-hidden="true" />
                  )}
                  <div>
                    <p className="font-label text-xs font-semibold text-on-surface">
                      {h.clauseId} · {h.title}
                    </p>
                    <p className="font-body text-xs text-on-surface-muted mt-0.5">{h.summary}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="border border-outline rounded-lg bg-surface-subtle p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-semibold text-on-surface-muted">
                  STRUCTURED AGREEMENT DRAFT
                </span>
                <button
                  type="button"
                  onClick={handleCopyDraft}
                  className="inline-flex items-center gap-1 font-label text-xs font-medium text-primary hover:underline cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy Draft</span>
                </button>
              </div>
              <pre className="font-mono text-xs text-on-surface whitespace-pre-wrap leading-relaxed max-h-52 overflow-y-auto">
                {draftResult.draftText}
              </pre>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
