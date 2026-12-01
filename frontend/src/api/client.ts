const baseUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:5000';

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

export async function api<T>(path: string, { method = 'GET', body, signal }: RequestOptions = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(baseUrl + path, {
      method,
      signal,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network_error', 'Impossible de joindre le serveur. Vérifiez votre connexion.');
  }

  if (!response.ok) {
    const problem: Problem | null = await response.json().catch(() => null);
    throw new ApiError(
      response.status,
      problem?.code ?? 'unknown_error',
      problem?.title ?? 'Une erreur est survenue. Réessayez.',
    );
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
