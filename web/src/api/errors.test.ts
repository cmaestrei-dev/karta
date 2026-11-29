import { describe, expect, it } from 'vitest';
import {
  ApiError,
  fieldFromLoc,
  formatWait,
  mapHttpError,
  networkError,
  parseRetryAfter,
  translateValidationItem,
} from './errors';

const cabeceras = (h: Record<string, string>) => ({ get: (n: string) => h[n] ?? h[n.toLowerCase()] ?? null });

describe('mapHttpError', () => {
  it('401 usa el mensaje del backend (login) o el de sesión expirada', () => {
    const login = mapHttpError(401, { detail: 'Correo o contraseña incorrectos.' });
    expect(login.kind).toBe('unauthorized');
    expect(login.message).toBe('Correo o contraseña incorrectos.');
    expect(mapHttpError(401, null).message).toMatch(/sesión expiró/);
  });

  it('403 distingue la política de datos pendiente de un permiso negado', () => {
    const politica = mapHttpError(403, {
      detail: 'Antes de seguir, acepta la política de datos vigente (versión 1.1).',
    });
    expect(politica.kind).toBe('policy_required');
    const propio = mapHttpError(403, { detail: 'No puedes validar tu propio reporte.' });
    expect(propio.kind).toBe('forbidden');
    expect(propio.message).toBe('No puedes validar tu propio reporte.');
  });

  it('404 genérico de FastAPI se traduce; el del dominio se respeta', () => {
    expect(mapHttpError(404, { detail: 'Not Found' }).message).toMatch(/No lo encontramos/);
    expect(mapHttpError(404, { detail: 'Ese reporte ya no está vigente.' }).message).toBe('Ese reporte ya no está vigente.');
  });

  it('405 avisa que el servidor aún no tiene la acción (PATCH/DELETE nuevos)', () => {
    expect(mapHttpError(405, { detail: 'Method Not Allowed' }).kind).toBe('unsupported');
  });

  it('409 conserva el mensaje del backend', () => {
    const e = mapHttpError(409, { detail: 'El correo ya está registrado.' });
    expect(e.kind).toBe('conflict');
    expect(e.message).toBe('El correo ya está registrado.');
  });

  it('422 con lista de FastAPI devuelve un mensaje por campo, en español', () => {
    const e = mapHttpError(422, {
      detail: [
        { type: 'value_error', loc: ['body', 'email'], msg: 'value is not a valid email address: An email address must have an @-sign.' },
        { type: 'string_too_short', loc: ['body', 'password'], msg: 'String should have at least 8 characters', ctx: { min_length: 8 } },
        { type: 'string_too_short', loc: ['body', 'nombre'], msg: 'String should have at least 1 character', ctx: { min_length: 1 } },
        { type: 'enum', loc: ['body', 'tipo_viajero'], msg: "Input should be 'Residente' or 'Turista'" },
        { type: 'literal_error', loc: ['body', 'acepta_terminos'], msg: 'Input should be True' },
      ],
    });
    expect(e.kind).toBe('validation');
    expect(e.fieldErrors).toEqual({
      email: 'Escribe un correo válido, como nombre@correo.com.',
      password: 'Debe tener al menos 8 caracteres.',
      nombre: 'Este dato es obligatorio.',
      tipo_viajero: 'Elige una de las opciones.',
      acepta_terminos: 'Debes aceptar la política de datos.',
    });
    expect(e.message).toBe('Revisa los datos marcados.');
  });

  it('422 de un solo campo usa ese mensaje; quita el prefijo «Value error,» del dominio', () => {
    const e = mapHttpError(422, {
      detail: [
        {
          type: 'value_error',
          loc: ['body', 'origen'],
          msg: 'Value error, Fuera del área de cobertura: Karta funciona en Cartagena de Indias.',
        },
      ],
    });
    expect(e.fieldErrors.origen).toBe('Fuera del área de cobertura: Karta funciona en Cartagena de Indias.');
    expect(e.message).toBe(e.fieldErrors.origen);
  });

  it('422 con detail de texto (detalles del reporte) lo muestra tal cual', () => {
    const e = mapHttpError(422, { detail: 'X999 no es una ruta de Transcaribe.' });
    expect(e.message).toBe('X999 no es una ruta de Transcaribe.');
    expect(e.fieldErrors).toEqual({});
  });

  it('429 lee Retry-After en segundos', () => {
    const e = mapHttpError(429, { detail: 'Demasiados intentos seguidos.' }, cabeceras({ 'Retry-After': '42' }));
    expect(e.kind).toBe('rate_limited');
    expect(e.retryAfter).toBe(42);
    expect(e.message).toBe('Demasiados intentos, intenta en 42 s.');
  });

  it('429 con espera larga la dice en minutos, y sin cabecera da un mensaje genérico', () => {
    expect(mapHttpError(429, null, cabeceras({ 'Retry-After': '600' })).message).toBe('Demasiados intentos, intenta en 10 min.');
    const sin = mapHttpError(429, null, cabeceras({}));
    expect(sin.retryAfter).toBeNull();
    expect(sin.message).toMatch(/Espera un momento/);
  });

  it('5xx no expone detalles internos', () => {
    expect(mapHttpError(500, { detail: 'Traceback...' }).message).toBe('Karta tuvo un problema. Inténtalo en un momento.');
    expect(mapHttpError(503, { detail: 'Base de datos no disponible.' }).kind).toBe('server');
  });
});

describe('ayudas', () => {
  it('parseRetryAfter acepta segundos y fechas HTTP', () => {
    const ahora = Date.parse('2026-11-29T22:00:00Z');
    expect(parseRetryAfter('30', ahora)).toBe(30);
    expect(parseRetryAfter('0', ahora)).toBe(1);
    expect(parseRetryAfter('Sun, 29 Nov 2026 22:01:30 GMT', ahora)).toBe(90);
    expect(parseRetryAfter('mañana', ahora)).toBeNull();
    expect(parseRetryAfter(null, ahora)).toBeNull();
  });

  it('formatWait', () => {
    expect(formatWait(5)).toBe('5 s');
    expect(formatWait(61)).toBe('2 min');
  });

  it('fieldFromLoc quita el origen (body/query) y une los anidados', () => {
    expect(fieldFromLoc(['body', 'email'])).toBe('email');
    expect(fieldFromLoc(['body', 'origen', 'lat'])).toBe('origen.lat');
    expect(fieldFromLoc(['query', 'q'])).toBe('q');
    expect(fieldFromLoc(undefined)).toBe('_');
  });

  it('translateValidationItem no deja pasar mensajes en inglés', () => {
    expect(translateValidationItem({ type: 'float_parsing', loc: ['body', 'latitud'], msg: 'Input should be a valid number' })).toBe(
      'Dato no válido.',
    );
    expect(translateValidationItem({ type: 'string_too_long', loc: ['body', 'nombre'], ctx: { max_length: 40 } })).toBe(
      'Debe tener máximo 40 caracteres.',
    );
  });

  it('networkError distingue el tiempo agotado', () => {
    expect(networkError()).toBeInstanceOf(ApiError);
    expect(networkError().kind).toBe('network');
    expect(networkError(true).message).toMatch(/muy lenta/);
  });
});
