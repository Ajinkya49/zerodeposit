import {
  type EligibilityDecisionResult,
  type EligibilityInput,
  evaluateEligibilityV1,
  sanitizeScoringInput,
} from './scoring.ts';

/**
 * Invokes the rule-based v1 scoring engine. By default runs in-process using
 * exact TypeScript parity with /services/scoring_fastapi/app/scoring.py so tests
 * and preview work with zero external calls. When SCORING_SERVICE_URL is explicitly
 * configured in production, delegates over HTTP to the FastAPI microservice.
 */
export async function scoreEligibility(
  rawInput: EligibilityInput | Record<string, unknown>
): Promise<{ result: EligibilityDecisionResult; engineSource: 'fastapi-http' | 'in-process-v1' }> {
  const cleanInput = sanitizeScoringInput(rawInput as Record<string, unknown>);
  const serviceUrl = process.env.SCORING_SERVICE_URL?.trim();

  if (serviceUrl) {
    const res = await fetch(`${serviceUrl.replace(/\/$/, '')}/v1/score`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cleanInput),
    });
    if (!res.ok) {
      throw new Error(`FastAPI scoring service returned HTTP ${res.status}`);
    }
    const result = (await res.json()) as EligibilityDecisionResult;
    return { result, engineSource: 'fastapi-http' };
  }

  return {
    result: evaluateEligibilityV1(cleanInput),
    engineSource: 'in-process-v1',
  };
}
