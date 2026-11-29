/**
 * Cliente HTTP tipado de la API de Karta: un envoltorio de fetch que
 *  - arma la URL con la base configurable y los parámetros de consulta,
 *  - añade `Authorization: Bearer <token>` cuando la ruta lo necesita,
 *  - corta las peticiones que tardan demasiado (mala señal),
 *  - convierte toda respuesta de error en un ApiError con mensaje en español (ver errors.ts),
 *  - y avisa a la sesión cuando un token enviado ya no sirve (401), para que la limpie y vuelva a pedirla.
 */
import { ApiError, mapHttpError, networkError } from './errors';

/** none: nunca manda token · optional: lo manda si hay · required: sin token falla sin llamar al servidor. */
export type AuthMode = 'none' | 'optional' | 'required';

export type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  query?: Record<string, QueryValue>;
  body?: unknown;
  auth?: AuthMode;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ApiClientConfig {
  baseUrl: string;
  /** El token vigente, o null si no hay sesión o ya venció. */
  getToken: () => string | null;
  /** Se llama cuando el servidor rechaza (401) un token que sí se envió: la sesión expiró. */
  onUnauthorized?: () => void;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface ApiClient {
  request<T>(path: string, options?: RequestOptions): Promise<T>;
}

/** /incidents/ + {lat: 1, q: undefined} → /incidents/?lat=1 (omite los vacíos). */
export function buildUrl(baseUrl: string, path: string, query?: Record<string, QueryValue>): string {
  const limpio = path.startsWith('/') ? path : `/${path}`;
  let url = `${baseUrl}${limpio}`;
  if (query) {
    const params = new URLSearchParams();
    for (const [clave, valor] of Object.entries(query)) {
      if (valor === undefined || valor === null || valor === '') continue;
      params.append(clave, String(valor));
    }
    const qs = params.toString();
    if (qs) url += `${url.includes('?') ? '&' : '?'}${qs}`;
  }
  return url;
}

async function readBody(response: Response): Promise<unknown> {
  const texto = await response.text();
  if (!texto) return null;
  try {
    return JSON.parse(texto);
  } catch {
    return texto;
  }
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

export function createApiClient(config: ApiClientConfig): ApiClient {
  const fetchImpl = config.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const defaultTimeout = config.timeoutMs ?? 15_000;

  async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const { method = 'GET', query, body, auth = 'none', signal } = options;
    const headers: Record<string, string> = { Accept: 'application/json' };
    const token = auth === 'none' ? null : config.getToken();
    if (auth === 'required' && !token) {
      throw new ApiError('unauthorized', 'Necesitas una sesión para hacer esto.', 401);
    }
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    // El tiempo límite se combina con la cancelación que pida la pantalla (p. ej. una búsqueda vieja).
    const timeoutController = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      timeoutController.abort();
    }, options.timeoutMs ?? defaultTimeout);
    const onAbort = () => timeoutController.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    let response: Response;
    try {
      response = await fetchImpl(buildUrl(config.baseUrl, path, query), {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: timeoutController.signal,
      });
    } catch (error) {
      if (signal?.aborted) throw error instanceof Error ? error : new DOMException('Cancelada', 'AbortError');
      if (timedOut || isAbort(error)) throw networkError(true);
      throw networkError();
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }

    if (response.ok) {
      if (response.status === 204) return undefined as T;
      return (await readBody(response)) as T;
    }
    const error = mapHttpError(response.status, await readBody(response), response.headers);
    if (error.kind === 'unauthorized' && token) config.onUnauthorized?.();
    throw error;
  }

  return { request };
}
