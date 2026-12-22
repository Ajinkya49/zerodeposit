export type AppRole = 'tenant' | 'landlord' | 'property_manager' | 'broker' | 'ops';

export interface AuthUserSummary {
  id: string;
  clerk_user_id: string;
  email: string | null;
  phone: string | null;
  auth_provider: string;
}

export interface AuthProfileSummary {
  full_name: string;
  city: string;
  pan_masked: string | null;
  cibil_score: number | null;
  kyc_status: string;
  avatar_url: string | null;
}

export interface AuthSession {
  token: string;
  activeRole: AppRole;
  roles: AppRole[];
  user: AuthUserSummary;
  profile: AuthProfileSummary | null;
}

export interface DltComplianceReport {
  compliant: boolean;
  provider: string;
  countryCode: string;
  entityIdConfigured: boolean;
  templateIdConfigured: boolean;
  senderIdConfigured: boolean;
  reason: string;
  recommendedAlternative: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    token?: string | null;
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const response = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const fallbackMessage =
      response.status === 404
        ? `API route not found (${path}, HTTP 404). Make sure the backend server or Vercel /api function is deployed.`
        : `Request failed (${response.status})`;
    throw new ApiError(
      String(data?.error || fallbackMessage),
      response.status,
      data?.code ? String(data.code) : undefined
    );
  }
  return data as T;
}
