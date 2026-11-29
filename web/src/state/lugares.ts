/**
 * Lugares guardados del viajero (CRUD de /users/me/places). Reducer puro: crear y editar esperan al servidor;
 * eliminar es optimista (desaparece al instante y vuelve a su sitio si el servidor falla).
 */
import type { SavedPlace } from '../api/types';

export interface LugaresState {
  status: 'sin_sesion' | 'loading' | 'ready' | 'error';
  lista: SavedPlace[];
  error: string | null;
  /** Lugares quitados de forma optimista, con su posición, por si hay que devolverlos. */
  quitados: Record<string, { lugar: SavedPlace; indice: number }>;
}

export type LugaresAction =
  | { type: 'sin_sesion' }
  | { type: 'cargando' }
  | { type: 'cargados'; lista: SavedPlace[] }
  | { type: 'fallo'; error: string }
  | { type: 'creado'; lugar: SavedPlace }
  | { type: 'actualizado'; lugar: SavedPlace }
  | { type: 'quitando'; id: string }
  | { type: 'quitado'; id: string }
  | { type: 'devolver'; id: string };

export const lugaresInicial: LugaresState = { status: 'sin_sesion', lista: [], error: null, quitados: {} };

export function lugaresReducer(state: LugaresState, action: LugaresAction): LugaresState {
  switch (action.type) {
    case 'sin_sesion':
      return lugaresInicial;
    case 'cargando':
      return { ...state, status: 'loading', error: null };
    case 'cargados':
      return { status: 'ready', lista: action.lista, error: null, quitados: {} };
    case 'fallo':
      return { ...state, status: 'error', error: action.error };
    case 'creado':
      return { ...state, lista: [...state.lista.filter((l) => l.id !== action.lugar.id), action.lugar] };
    case 'actualizado':
      return { ...state, lista: state.lista.map((l) => (l.id === action.lugar.id ? action.lugar : l)) };
    case 'quitando': {
      const indice = state.lista.findIndex((l) => l.id === action.id);
      if (indice < 0) return state;
      return {
        ...state,
        lista: state.lista.filter((l) => l.id !== action.id),
        quitados: { ...state.quitados, [action.id]: { lugar: state.lista[indice], indice } },
      };
    }
    case 'quitado': {
      if (!(action.id in state.quitados)) return state;
      const quitados = { ...state.quitados };
      delete quitados[action.id];
      return { ...state, quitados };
    }
    case 'devolver': {
      const q = state.quitados[action.id];
      if (!q) return state;
      const lista = [...state.lista];
      lista.splice(Math.min(q.indice, lista.length), 0, q.lugar);
      const quitados = { ...state.quitados };
      delete quitados[action.id];
      return { ...state, lista, quitados };
    }
  }
}
