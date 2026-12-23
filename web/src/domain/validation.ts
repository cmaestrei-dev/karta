/**
 * Validaciones del lado del cliente: funciones puras que devuelven los errores por campo (o un objeto vacío si
 * todo está bien). Repiten las reglas del backend (schemas de Pydantic y src/domain/reportes.py) para avisar
 * antes de enviar; el servidor sigue siendo quien decide, y sus 422 se muestran en el mismo formato.
 */
import type { Campo, IconoLugar, TipoReporte, TipoViajero } from '../api/types';
import { validarCobertura } from './geo';

export type Errores = Record<string, string>;

// Transcaribe (T103, X106, A104, C001, T100E) o buseta (B25, B47T, BVM).
export const PATRON_RUTA = /^(?:[ATXC]\d{3}E?|B[0-9A-Z]{2,4})$/;
// Un correo con algo antes y después de la @ y un dominio con punto: lo demás lo revisa el servidor.
const PATRON_CORREO = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export const LIMITES = {
  passwordMin: 8,
  passwordMax: 128,
  nombreMax: 80,
  correoMax: 254,
  lugarNombreMax: 40,
  respuestaMax: 20,
  busquedaMin: 2,
  busquedaMax: 80,
  lugaresGuardadosMax: 10,
} as const;

export const TIPOS_VIAJERO: TipoViajero[] = ['Residente', 'Turista'];
export const ICONOS_LUGAR: IconoLugar[] = ['casa', 'trabajo', 'estudio', 'favorito'];

export function sinErrores(errores: Errores): boolean {
  return Object.keys(errores).length === 0;
}

export function validarCorreo(correo: string): string | null {
  const limpio = correo.trim();
  if (!limpio) return 'Escribe tu correo.';
  if (limpio.length > LIMITES.correoMax) return 'Ese correo es demasiado largo.';
  if (!PATRON_CORREO.test(limpio)) return 'Escribe un correo válido, como nombre@correo.com.';
  return null;
}

/** Reglas de RegisterRequest: entre 8 y 128 caracteres (el backend no pide más complejidad). */
export function validarPasswordNueva(password: string): string | null {
  if (!password) return 'Escribe una contraseña.';
  if (password.length < LIMITES.passwordMin) return `Usa al menos ${LIMITES.passwordMin} caracteres.`;
  if (password.length > LIMITES.passwordMax) return `Usa máximo ${LIMITES.passwordMax} caracteres.`;
  if (!password.trim()) return 'La contraseña no puede ser solo espacios.';
  return null;
}

/** Qué tan segura se ve la contraseña, solo como ayuda visual (0 a 3); no bloquea el registro. */
export function fuerzaPassword(password: string): 0 | 1 | 2 | 3 {
  if (password.length < LIMITES.passwordMin) return 0;
  let puntos = 1;
  if (password.length >= 12) puntos++;
  if (/[A-ZÁÉÍÓÚÑ]/.test(password) && /[a-záéíóúñ]/.test(password) && /\d|[^\w\s]/.test(password)) puntos++;
  return Math.min(3, puntos) as 1 | 2 | 3;
}

export interface RegistroForm {
  nombre: string;
  email: string;
  password: string;
  confirmacion: string;
  tipo_viajero: TipoViajero | '';
  acepta: boolean;
}

export function validarRegistro(f: RegistroForm): Errores {
  const e: Errores = {};
  const nombre = f.nombre.trim();
  if (!nombre) e.nombre = 'Escribe tu nombre.';
  else if (nombre.length > LIMITES.nombreMax) e.nombre = `Usa máximo ${LIMITES.nombreMax} caracteres.`;
  const correo = validarCorreo(f.email);
  if (correo) e.email = correo;
  const password = validarPasswordNueva(f.password);
  if (password) e.password = password;
  else if (f.confirmacion !== f.password) e.confirmacion = 'Las contraseñas no coinciden.';
  if (!TIPOS_VIAJERO.includes(f.tipo_viajero as TipoViajero)) e.tipo_viajero = 'Cuéntanos si vives aquí o estás de visita.';
  if (!f.acepta) e.acepta_terminos = 'Para crear la cuenta debes aceptar la política de datos.';
  return e;
}

export interface LoginForm {
  email: string;
  password: string;
}

export function validarLogin(f: LoginForm): Errores {
  const e: Errores = {};
  const correo = validarCorreo(f.email);
  if (correo) e.email = correo;
  if (!f.password) e.password = 'Escribe tu contraseña.';
  else if (f.password.length > LIMITES.passwordMax) e.password = 'Esa contraseña es demasiado larga.';
  return e;
}

export interface LugarForm {
  nombre: string;
  icono: IconoLugar;
  latitud: number | null;
  longitud: number | null;
}

/** SavedPlaceCreate: nombre de 1 a 40, ícono del catálogo y un punto dentro de Cartagena. */
export function validarLugar(f: LugarForm, guardados = 0, editando = false): Errores {
  const e: Errores = {};
  const nombre = f.nombre.trim();
  if (!nombre) e.nombre = 'Ponle un nombre, como «Casa» o «Trabajo».';
  else if (nombre.length > LIMITES.lugarNombreMax) e.nombre = `Usa máximo ${LIMITES.lugarNombreMax} caracteres.`;
  if (!ICONOS_LUGAR.includes(f.icono)) e.icono = 'Elige un ícono.';
  if (f.latitud == null || f.longitud == null) e.ubicacion = 'Elige el punto en el mapa o con el buscador.';
  else {
    const fuera = validarCobertura(f.latitud, f.longitud);
    if (fuera) e.ubicacion = fuera;
  }
  if (!editando && guardados >= LIMITES.lugaresGuardadosMax) {
    e._ = `Ya tienes ${LIMITES.lugaresGuardadosMax} lugares guardados; elimina uno primero.`;
  }
  return e;
}

/** ¿Vale la pena buscar este texto? Igual que /places/search: de 2 a 80 caracteres. */
export function consultaBuscable(q: string): boolean {
  const limpio = q.trim();
  return limpio.length >= LIMITES.busquedaMin && limpio.length <= LIMITES.busquedaMax;
}

export function normalizarRuta(valor: string): string {
  return valor.trim().toUpperCase().replace(/\s+/g, '');
}

/** Error de un campo del reporte, o null. `rutasConocidas` vacío = no se sabe la lista (lo valida el servidor). */
export function validarCampo(campo: Campo, valor: string | undefined, rutasConocidas: ReadonlySet<string> = new Set()): string | null {
  const limpio = (valor ?? '').trim();
  if (!limpio) return campo.obligatorio ? 'Responde esta pregunta.' : null;
  if (limpio.length > LIMITES.respuestaMax) return 'Respuesta demasiado larga.';
  if (campo.tipo === 'ruta') {
    const ruta = normalizarRuta(limpio);
    if (!PATRON_RUTA.test(ruta)) return 'Escribe un código de ruta, como T103, X104 o B25.';
    if (rutasConocidas.size > 0 && !rutasConocidas.has(ruta)) return `${ruta} no es una ruta de Transcaribe ni de buseta.`;
    return null;
  }
  if (campo.opciones.length > 0 && !campo.opciones.some((o) => o.valor === limpio)) return 'Elige una de las opciones.';
  return null;
}

/**
 * Valida las respuestas y el punto de un reporte (IncidentCreate + validar_detalles del backend). Los errores van
 * por clave de campo y en `ubicacion`.
 */
export function validarReporte(
  tipo: TipoReporte,
  detalles: Record<string, string>,
  punto: { lat: number; lon: number } | null,
  rutasConocidas: ReadonlySet<string> = new Set(),
): Errores {
  const e: Errores = {};
  for (const campo of tipo.campos) {
    const error = validarCampo(campo, detalles[campo.clave], rutasConocidas);
    if (error) e[campo.clave] = error;
  }
  const sobrantes = Object.keys(detalles).filter((k) => detalles[k]?.trim() && !tipo.campos.some((c) => c.clave === k));
  if (sobrantes.length) e._ = `«${tipo.nombre}» no lleva estos datos: ${sobrantes.join(', ')}.`;
  if (!punto) e.ubicacion = 'Elige dónde está pasando.';
  else {
    const fuera = validarCobertura(punto.lat, punto.lon);
    if (fuera) e.ubicacion = fuera;
  }
  return e;
}

/** Los detalles tal como los espera el backend: sin vacíos, sin campos ajenos y con las rutas en mayúscula. */
export function limpiarDetalles(tipo: TipoReporte, detalles: Record<string, string>): Record<string, string> {
  const limpios: Record<string, string> = {};
  for (const campo of tipo.campos) {
    const valor = (detalles[campo.clave] ?? '').trim();
    if (!valor) continue;
    limpios[campo.clave] = campo.tipo === 'ruta' ? normalizarRuta(valor) : valor;
  }
  return limpios;
}

/** ¿Cambió algo entre los detalles originales y los editados? (para habilitar «Guardar»). */
export function detallesCambiaron(a: Record<string, string>, b: Record<string, string>): boolean {
  const claves = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of claves) if ((a[k] ?? '') !== (b[k] ?? '')) return true;
  return false;
}
