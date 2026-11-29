/**
 * Lo que este navegador guarda de la sesión, en localStorage:
 *  - la sesión (token + vencimiento + tipo de cuenta),
 *  - el secreto de la cuenta invisible (como el teléfono: la misma cuenta cada vez que vuelve),
 *  - la versión de la política de datos que se aceptó aquí.
 * localStorage puede fallar (modo privado, almacenamiento lleno): todo va en try/catch y la app sigue sin él.
 */
export type TipoCuenta = 'anonima' | 'registrada';

export interface SesionGuardada {
  token: string;
  exp: number | null;
  cuenta: TipoCuenta;
}

const CLAVE_SESION = 'karta.sesion';
const CLAVE_SECRETO = 'karta.secreto';
const CLAVE_POLITICA = 'karta.politica';

function leer(clave: string): string | null {
  try {
    return localStorage.getItem(clave);
  } catch {
    return null;
  }
}

function escribir(clave: string, valor: string | null): void {
  try {
    if (valor === null) localStorage.removeItem(clave);
    else localStorage.setItem(clave, valor);
  } catch {
    // Sin almacenamiento la sesión dura lo que dure la pestaña.
  }
}

export function cargarSesion(): SesionGuardada | null {
  const texto = leer(CLAVE_SESION);
  if (!texto) return null;
  try {
    const s = JSON.parse(texto) as Partial<SesionGuardada>;
    if (typeof s.token !== 'string' || !s.token) return null;
    return {
      token: s.token,
      exp: typeof s.exp === 'number' ? s.exp : null,
      cuenta: s.cuenta === 'registrada' ? 'registrada' : 'anonima',
    };
  } catch {
    return null;
  }
}

export function guardarSesion(sesion: SesionGuardada | null): void {
  escribir(CLAVE_SESION, sesion ? JSON.stringify(sesion) : null);
}

/** 48 caracteres hexadecimales aleatorios (el backend pide entre 32 y 128). */
export function nuevoSecreto(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function secretoDelNavegador(): string {
  const guardado = leer(CLAVE_SECRETO);
  if (guardado && guardado.length >= 32) return guardado;
  const nuevo = nuevoSecreto();
  escribir(CLAVE_SECRETO, nuevo);
  return nuevo;
}

export function olvidarSecreto(): void {
  escribir(CLAVE_SECRETO, null);
}

export function politicaAceptada(): string | null {
  return leer(CLAVE_POLITICA);
}

export function guardarPoliticaAceptada(version: string | null): void {
  escribir(CLAVE_POLITICA, version);
}
