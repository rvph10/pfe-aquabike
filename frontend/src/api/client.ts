import { Platform } from 'react-native';

const baseUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:5000';
const isWeb = Platform.OS === 'web';

// Mirror of ErrorCodes in the backend, plus the two codes only the app can produce.
export type ErrorCode =
  | 'validation_failed'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'server_error'
  | 'database_unavailable'
  | 'request_failed'
  | 'code_invalid'
  | 'code_expired'
  | 'account_disabled'
  | 'suspension_overlap'
  | 'profile_locked'
  | 'session_closed'
  | 'closure_started'
  | 'session_full'
  | 'already_booked'
  | 'no_credit'
  | 'cancellation_closed'
  | 'email_taken'
  | 'formula_unavailable'
  | 'formula_sold'
  | 'formula_on_sale'
  | 'trial_already_used'
  | 'name_taken'
  | 'slot_taken'
  | 'activity_incomplete'
  | 'already_waiting'
  | 'session_not_full'
  | 'offer_closed'
  | 'suspension_decided'
  | 'card_not_started'
  | 'network_error'
  | 'unknown_error';

// `code` decides what the app does; `message` is shown to the user.
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
};

type Problem = { code?: ErrorCode; title?: string };

type AuthHooks = {
  accessToken: () => string | null;
  refresh: () => Promise<string | null>;
};

let auth: AuthHooks | null = null;

export function setAuthHooks(hooks: AuthHooks | null) {
  auth = hooks;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return parse<T>(await authorized(path, options));
}

// A file only signed-in staff may read, such as a medical certificate.
export async function apiBlob(path: string, options: RequestOptions = {}): Promise<Blob> {
  const response = await authorized(path, options);
  if (!response.ok) await parse(response);
  return response.blob();
}

// A session's .ics file. Public: the browser, or the phone's own browser, opens it without signing in.
export function agendaUrl(seanceId: number): string {
  return `${baseUrl}/seances/${seanceId}/agenda.ics`;
}

async function authorized(path: string, options: RequestOptions): Promise<Response> {
  const response = await send(path, options, auth?.accessToken() ?? null);

  // Access tokens last 15 minutes: refresh once and replay the request.
  if (response.status === 401 && auth !== null && !path.startsWith('/auth/')) {
    const token = await auth.refresh();
    if (token !== null) return send(path, options, token);
  }
  return response;
}

async function send(path: string, { method = 'GET', body, signal }: RequestOptions, token: string | null) {
  const isForm = body instanceof FormData;
  const headers: Record<string, string> = {};
  // fetch sets the multipart Content-Type itself, with the boundary.
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (token !== null) headers.Authorization = `Bearer ${token}`;
  // On the web the API keeps the session in an HttpOnly cookie and only reads it with this header.
  if (isWeb) headers['X-Client'] = 'web';

  try {
    return await fetch(baseUrl + path, {
      method,
      signal,
      headers,
      body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
      credentials: isWeb && path.startsWith('/auth/') ? 'include' : 'omit',
    });
  } catch {
    throw new ApiError(0, 'network_error', 'Impossible de joindre le serveur. Vérifiez votre connexion.');
  }
}

async function parse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const problem: Problem | null = await response.json().catch(() => null);
    throw new ApiError(
      response.status,
      problem?.code ?? 'unknown_error',
      problem?.title ?? 'Une erreur est survenue. Réessayez.',
    );
  }

  if (response.status === 202 || response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
