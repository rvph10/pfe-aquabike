const baseUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:5000';

// Mirrors the API's problem details: `code` is stable, `message` can be shown to the user.
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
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

type Problem = { code?: string; title?: string };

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
