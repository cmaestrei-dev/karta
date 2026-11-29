/**
 * Traducción de las respuestas de error de la API a mensajes para el viajero.
 *
 * Todo es puro (sin fetch ni React) para poder probarlo: recibe el código HTTP, el cuerpo ya leído y las
 * cabeceras, y devuelve un ApiError con un `kind` que la interfaz usa para decidir qué hacer
 * (pedir sesión, mostrar los errores de cada campo, esperar N segundos...).
 */

export type ApiErrorKind =
  | 'network' // sin conexión, DNS, CORS o tiempo agotado
  | 'unauthorized' // 401: sin sesión, token vencido o credenciales incorrectas
  | 'forbidden' // 403
  | 'policy_required' // 403 porque falta aceptar la política de datos vigente
  | 'not_found' // 404
  | 'unsupported' // 405: el servidor todavía no tiene esa acción
  | 'conflict' // 409
  | 'validation' // 422
  | 'rate_limited' // 429
  | 'server' // 5xx
  | 'unknown';

export type FieldErrors = Record<string, string>;

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number;
  readonly fieldErrors: FieldErrors;
  /** Segundos que pide esperar el servidor (cabecera Retry-After), solo en 429. */
  readonly retryAfter: number | null;

  constructor(
    kind: ApiErrorKind,
    message: string,
    status = 0,
    fieldErrors: FieldErrors = {},
    retryAfter: number | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.fieldErrors = fieldErrors;
    this.retryAfter = retryAfter;
  }
}

export const MENSAJES = {
  network: 'Sin conexión con Karta. Revisa tu internet e inténtalo de nuevo.',
  timeout: 'La conexión está muy lenta y no hubo respuesta. Inténtalo de nuevo.',
  unauthorized: 'Tu sesión expiró. Vuelve a entrar para seguir.',
  forbidden: 'No tienes permiso para hacer esto.',
  not_found: 'No lo encontramos: puede que ya no exista.',
  unsupported: 'El servidor todavía no permite esta acción.',
  conflict: 'Eso ya estaba hecho.',
  validation: 'Revisa los datos marcados.',
  server: 'Karta tuvo un problema. Inténtalo en un momento.',
  unavailable: 'El servicio no está disponible ahora. Inténtalo en un momento.',
  unknown: 'Ocurrió un error inesperado.',
} as const;

/**
 * Lee Retry-After: segundos («30») o una fecha HTTP. Devuelve segundos enteros ≥ 1, o null si no viene o no se
 * entiende.
 */
export function parseRetryAfter(value: string | null | undefined, now: number = Date.now()): number | null {
  if (value == null) return null;
  const texto = value.trim();
  if (!texto) return null;
  if (/^\d+$/.test(texto)) return Math.max(1, parseInt(texto, 10));
  const fecha = Date.parse(texto);
  if (Number.isNaN(fecha)) return null;
  return Math.max(1, Math.ceil((fecha - now) / 1000));
}

/** «45 s», «2 min»: cuánto esperar, en palabras cortas. */
export function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  return `${Math.ceil(seconds / 60)} min`;
}

export function rateLimitMessage(seconds: number | null): string {
  return seconds == null
    ? 'Demasiados intentos seguidos. Espera un momento e intenta de nuevo.'
    : `Demasiados intentos, intenta en ${formatWait(seconds)}.`;
}

/** Un error de validación de FastAPI/Pydantic: {type, loc, msg, ctx}. */
export interface ValidationItem {
  type?: string;
  loc?: (string | number)[];
  msg?: string;
  ctx?: Record<string, unknown>;
}

/** ["body", "email"] → "email"; ["body", "origen", "lat"] → "origen.lat"; ["query", "q"] → "q". */
export function fieldFromLoc(loc: (string | number)[] | undefined): string {
  if (!loc || loc.length === 0) return '_';
  const partes = ['body', 'query', 'path', 'header'].includes(String(loc[0])) ? loc.slice(1) : loc;
  return partes.length ? partes.map(String).join('.') : '_';
}

const PREFIJO_VALUE_ERROR = /^(Value error|Assertion failed),\s*/i;
const PARECE_ESPANOL = /[áéíóúñ¿«]|^(Fuera|Los|Las|La|El|Indica|Falta|Ya|No)\b/;

/** Mensaje en español para un error de validación de Pydantic (los mensajes propios del backend ya vienen en español). */
export function translateValidationItem(item: ValidationItem): string {
  const campo = fieldFromLoc(item.loc);
  const ctx = item.ctx ?? {};
  switch (item.type) {
    case 'missing':
      return 'Este dato es obligatorio.';
    case 'string_too_short': {
      const min = Number(ctx.min_length ?? 1);
      return min <= 1 ? 'Este dato es obligatorio.' : `Debe tener al menos ${min} caracteres.`;
    }
    case 'string_too_long':
      return ctx.max_length != null ? `Debe tener máximo ${String(ctx.max_length)} caracteres.` : 'Es demasiado largo.';
    case 'too_long':
      return 'Hay demasiados datos.';
    case 'enum':
    case 'literal_error':
      return campo === 'acepta_terminos' ? 'Debes aceptar la política de datos.' : 'Elige una de las opciones.';
    case 'greater_than_equal':
    case 'less_than_equal':
    case 'greater_than':
    case 'less_than':
      return 'El valor está fuera del rango permitido.';
    case 'value_error': {
      const msg = item.msg ?? '';
      if (campo === 'email' || /email address/i.test(msg)) return 'Escribe un correo válido, como nombre@correo.com.';
      const limpio = msg.replace(PREFIJO_VALUE_ERROR, '');
      return PARECE_ESPANOL.test(limpio) ? limpio : 'Dato no válido.';
    }
    default: {
      // Los mensajes de Pydantic vienen en inglés; los del dominio de Karta, en español.
      const limpio = (item.msg ?? '').replace(PREFIJO_VALUE_ERROR, '');
      return PARECE_ESPANOL.test(limpio) ? limpio : 'Dato no válido.';
    }
  }
}

/** Errores por campo a partir del `detail` en lista de un 422. Si un campo tiene varios, gana el primero. */
export function validationFieldErrors(detail: ValidationItem[]): FieldErrors {
  const errores: FieldErrors = {};
  for (const item of detail) {
    const campo = fieldFromLoc(item.loc);
    if (!(campo in errores)) errores[campo] = translateValidationItem(item);
  }
  return errores;
}

const PIDE_POLITICA = /pol[ií]tica/i;

function detailText(body: unknown): string | null {
  if (body && typeof body === 'object' && 'detail' in body) {
    const detail = (body as { detail: unknown }).detail;
    if (typeof detail === 'string' && detail.trim()) return detail.trim();
  }
  return null;
}

/** El ApiError que corresponde a una respuesta HTTP no exitosa. */
export function mapHttpError(
  status: number,
  body: unknown,
  headers: { get(name: string): string | null } | null = null,
  now: number = Date.now(),
): ApiError {
  const texto = detailText(body);
  if (status === 401) return new ApiError('unauthorized', texto ?? MENSAJES.unauthorized, status);
  if (status === 403) {
    if (texto && PIDE_POLITICA.test(texto)) return new ApiError('policy_required', texto, status);
    return new ApiError('forbidden', texto ?? MENSAJES.forbidden, status);
  }
  if (status === 404) {
    return new ApiError('not_found', texto && texto !== 'Not Found' ? texto : MENSAJES.not_found, status);
  }
  if (status === 405) return new ApiError('unsupported', MENSAJES.unsupported, status);
  if (status === 409) return new ApiError('conflict', texto ?? MENSAJES.conflict, status);
  if (status === 422 || status === 400) {
    const detail = body && typeof body === 'object' ? (body as { detail?: unknown }).detail : undefined;
    if (Array.isArray(detail)) {
      const campos = validationFieldErrors(detail as ValidationItem[]);
      const mensajes = Object.values(campos);
      return new ApiError('validation', mensajes.length === 1 ? mensajes[0] : MENSAJES.validation, status, campos);
    }
    return new ApiError('validation', texto ?? MENSAJES.validation, status);
  }
  if (status === 429) {
    const segundos = parseRetryAfter(headers?.get('Retry-After') ?? null, now);
    return new ApiError('rate_limited', rateLimitMessage(segundos), status, {}, segundos);
  }
  if (status === 503) return new ApiError('server', MENSAJES.unavailable, status);
  if (status >= 500) return new ApiError('server', MENSAJES.server, status);
  return new ApiError('unknown', texto ?? MENSAJES.unknown, status);
}

/** Error de red (fetch lanzó) o tiempo agotado. */
export function networkError(timeout = false): ApiError {
  return new ApiError('network', timeout ? MENSAJES.timeout : MENSAJES.network);
}

/** Mensaje mostrable de cualquier error (ApiError o lo que sea). */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return MENSAJES.unknown;
}

export function isApiError(error: unknown, kind?: ApiErrorKind): error is ApiError {
  return error instanceof ApiError && (kind === undefined || error.kind === kind);
}
