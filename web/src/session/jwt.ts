/** Lectura del JWT del backend, solo para saber cuándo vence (`exp`). La firma la verifica el servidor. */

function base64UrlDecode(parte: string): string {
  const b64 = parte.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(parte.length / 4) * 4, '=');
  const binario = atob(b64);
  const bytes = Uint8Array.from(binario, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** El contenido del token, o null si no tiene forma de JWT. */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const partes = token.split('.');
  if (partes.length !== 3 || !partes[1]) return null;
  try {
    const payload = JSON.parse(base64UrlDecode(partes[1]));
    return payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Cuándo vence el token, en milisegundos desde 1970; null si no lo dice. */
export function jwtExpiry(token: string): number | null {
  const exp = decodeJwtPayload(token)?.exp;
  return typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : null;
}

/**
 * ¿Sigue sirviendo el token? Se da por vencido un minuto antes, para no mandar una petición que el servidor
 * rechazaría a mitad de camino.
 */
export function tokenVigente(exp: number | null, ahora: number = Date.now(), margenMs = 60_000): boolean {
  return exp === null || exp - margenMs > ahora;
}
