/**
 * Estado del plan de viaje («¿A dónde vas?» → rutas sugeridas → pasos): origen, destino, criterio, hora de salida,
 * la petición de rutas y la opción elegida. Reducer puro + funciones que arman la petición al backend.
 */
import type { Criterio, RouteSuggestRequest, RouteSuggestResponse } from '../api/types';
import { distanciaM, validarCobertura } from '../domain/geo';

export type Fuente = 'gps' | 'busqueda' | 'mapa' | 'guardado' | 'estacion';

export interface PuntoDeViaje {
  lat: number;
  lon: number;
  nombre: string;
  detalle?: string | null;
  fuente: Fuente;
}

export type EstadoPeticion =
  | { status: 'idle' }
  | { status: 'loading'; clave: string }
  | { status: 'success'; clave: string; data: RouteSuggestResponse }
  | { status: 'error'; clave: string; error: string };

export interface PlanState {
  origen: PuntoDeViaje | null;
  destino: PuntoDeViaje | null;
  criterio: Criterio;
  /** null = salir ahora; si no, «YYYY-MM-DDTHH:mm» en hora de Colombia (lo que da <input type="datetime-local">). */
  salida: string | null;
  peticion: EstadoPeticion;
  elegida: number | null;
}

export type PlanAction =
  | { type: 'origen'; punto: PuntoDeViaje | null }
  | { type: 'destino'; punto: PuntoDeViaje | null }
  | { type: 'intercambiar' }
  | { type: 'criterio'; criterio: Criterio }
  | { type: 'salida'; salida: string | null }
  | { type: 'pidiendo'; clave: string }
  | { type: 'llegaron'; clave: string; data: RouteSuggestResponse }
  | { type: 'fallo'; clave: string; error: string }
  | { type: 'elegir'; indice: number | null }
  | { type: 'reiniciar' };

export const planInicial: PlanState = {
  origen: null,
  destino: null,
  criterio: 'rapida',
  salida: null,
  peticion: { status: 'idle' },
  elegida: null,
};

/** Cambió algo que define las rutas: lo que se había pedido ya no vale. */
function sinRutas(state: PlanState): PlanState {
  return { ...state, peticion: { status: 'idle' }, elegida: null };
}

export function planReducer(state: PlanState, action: PlanAction): PlanState {
  switch (action.type) {
    case 'origen':
      return sinRutas({ ...state, origen: action.punto });
    case 'destino':
      return sinRutas({ ...state, destino: action.punto });
    case 'intercambiar':
      return sinRutas({ ...state, origen: state.destino, destino: state.origen });
    case 'criterio':
      return state.criterio === action.criterio ? state : sinRutas({ ...state, criterio: action.criterio });
    case 'salida':
      return state.salida === action.salida ? state : sinRutas({ ...state, salida: action.salida });
    case 'pidiendo':
      return { ...state, peticion: { status: 'loading', clave: action.clave }, elegida: null };
    case 'llegaron':
      // Una respuesta vieja (de antes de cambiar el destino, por ejemplo) se descarta.
      if (state.peticion.status !== 'loading' || state.peticion.clave !== action.clave) return state;
      return {
        ...state,
        peticion: { status: 'success', clave: action.clave, data: action.data },
        elegida: action.data.opciones.length > 0 ? 0 : null,
      };
    case 'fallo':
      if (state.peticion.status !== 'loading' || state.peticion.clave !== action.clave) return state;
      return { ...state, peticion: { status: 'error', clave: action.clave, error: action.error } };
    case 'elegir': {
      const opciones = state.peticion.status === 'success' ? state.peticion.data.opciones.length : 0;
      if (action.indice !== null && (action.indice < 0 || action.indice >= opciones)) return state;
      return { ...state, elegida: action.indice };
    }
    case 'reiniciar':
      return planInicial;
  }
}

/** Distancia mínima entre origen y destino para que valga la pena planificar. */
export const DISTANCIA_MINIMA_M = 50;

/** Errores del plan antes de pedir rutas: faltan puntos, fuera de Cartagena o el mismo lugar. */
export function validarPlan(state: Pick<PlanState, 'origen' | 'destino' | 'salida'>): Record<string, string> {
  const e: Record<string, string> = {};
  if (!state.origen) e.origen = '¿Desde dónde sales? Usa tu ubicación o busca un lugar.';
  else {
    const fuera = validarCobertura(state.origen.lat, state.origen.lon);
    if (fuera) e.origen = fuera;
  }
  if (!state.destino) e.destino = '¿A dónde vas? Busca un lugar o tócalo en el mapa.';
  else {
    const fuera = validarCobertura(state.destino.lat, state.destino.lon);
    if (fuera) e.destino = fuera;
  }
  if (state.origen && state.destino && !e.origen && !e.destino) {
    if (distanciaM(state.origen, state.destino) < DISTANCIA_MINIMA_M) {
      e.destino = 'El origen y el destino son el mismo lugar.';
    }
  }
  if (state.salida !== null && !salidaAIso(state.salida)) e.salida = 'Escribe una fecha y hora válidas.';
  return e;
}

/** «2026-11-29T18:30» (hora de Colombia) → «2026-11-29T18:30:00-05:00». Colombia no tiene horario de verano. */
export function salidaAIso(local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local.trim());
  if (!m) return null;
  const [, a, mes, d, h, min] = m.map(Number);
  if (h > 23 || min > 59) return null;
  // Rechaza fechas que no existen (31 de abril, 30 de febrero...).
  const f = new Date(Date.UTC(a, mes - 1, d));
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== mes - 1 || f.getUTCDate() !== d) return null;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00-05:00`;
}

/** La hora actual de Colombia en el formato de <input type="datetime-local">. */
export function ahoraEnColombia(ahora: number = Date.now()): string {
  const d = new Date(ahora - 5 * 3_600_000);
  const p = (n: number) => n.toString().padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** El cuerpo de POST /routes/suggest. Se asume que validarPlan ya pasó. */
export function armarPeticion(state: PlanState): RouteSuggestRequest {
  if (!state.origen || !state.destino) throw new Error('Faltan el origen o el destino.');
  return {
    origen: { lat: r6(state.origen.lat), lon: r6(state.origen.lon), nombre: state.origen.nombre.slice(0, 80) },
    destino: { lat: r6(state.destino.lat), lon: r6(state.destino.lon), nombre: state.destino.nombre.slice(0, 80) },
    criterio: state.criterio,
    salida: state.salida ? salidaAIso(state.salida) : null,
  };
}

/** Identifica una petición: si cambia, la respuesta anterior ya no corresponde. */
export function clavePeticion(state: PlanState): string {
  const p = (x: PuntoDeViaje | null) => (x ? `${x.lat.toFixed(5)},${x.lon.toFixed(5)}` : '-');
  return [p(state.origen), p(state.destino), state.criterio, state.salida ?? 'ahora'].join('|');
}

export function opcionElegida(state: PlanState) {
  if (state.peticion.status !== 'success' || state.elegida === null) return null;
  return state.peticion.data.opciones[state.elegida] ?? null;
}
