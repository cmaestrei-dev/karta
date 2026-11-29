/**
 * Buscador de lugares con espera (debounce): el texto cambia al teclear, la petición sale cuando el viajero deja
 * de escribir, y una respuesta que llega tarde (de un texto anterior) se descarta.
 */
import type { Place } from '../api/types';
import { consultaBuscable } from '../domain/validation';

export interface BusquedaState {
  texto: string;
  /** El texto de la petición en curso o de los resultados mostrados. */
  consulta: string;
  status: 'idle' | 'loading' | 'ready' | 'error';
  resultados: Place[];
  error: string | null;
}

export type BusquedaAction =
  | { type: 'escribio'; texto: string }
  | { type: 'buscando'; consulta: string }
  | { type: 'resultados'; consulta: string; resultados: Place[] }
  | { type: 'fallo'; consulta: string; error: string }
  | { type: 'limpiar' };

export const busquedaInicial: BusquedaState = { texto: '', consulta: '', status: 'idle', resultados: [], error: null };

export function busquedaReducer(state: BusquedaState, action: BusquedaAction): BusquedaState {
  switch (action.type) {
    case 'escribio':
      if (!consultaBuscable(action.texto)) {
        return { ...busquedaInicial, texto: action.texto };
      }
      return { ...state, texto: action.texto };
    case 'buscando':
      return { ...state, consulta: action.consulta, status: 'loading', error: null };
    case 'resultados':
      if (action.consulta !== state.consulta) return state;
      return { ...state, status: 'ready', resultados: action.resultados, error: null };
    case 'fallo':
      if (action.consulta !== state.consulta) return state;
      return { ...state, status: 'error', error: action.error };
    case 'limpiar':
      return busquedaInicial;
  }
}

/** Debe salir una petición: el texto (ya estable) es buscable y no es lo que ya se buscó. */
export function debeBuscar(state: BusquedaState, textoEstable: string): boolean {
  const q = textoEstable.trim();
  return consultaBuscable(q) && q === state.texto.trim() && !(q === state.consulta && state.status !== 'error');
}
