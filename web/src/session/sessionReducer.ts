/**
 * Estado de la sesión: sin sesión, cuenta invisible (anónima) o cuenta registrada.
 * Reducer puro: lo prueba session.test.ts y lo usa SessionProvider con useReducer.
 */
import type { Usuario } from '../api/types';
import { jwtExpiry, tokenVigente } from './jwt';
import type { SesionGuardada, TipoCuenta } from './storage';

export type Aviso = 'expirada' | 'salio' | null;

export interface SessionState {
  token: string | null;
  exp: number | null;
  cuenta: TipoCuenta | null;
  usuario: Usuario | null;
  /** Cargando el perfil o abriendo la sesión. */
  cargando: boolean;
  aviso: Aviso;
}

export type SessionAction =
  | { type: 'restaurada'; sesion: SesionGuardada | null; ahora?: number }
  | { type: 'cargando' }
  | { type: 'entro'; token: string; usuario: Usuario }
  | { type: 'perfil'; usuario: Usuario }
  | { type: 'fallo' }
  | { type: 'expiro' }
  | { type: 'salio' }
  | { type: 'aviso_visto' };

export const sesionVacia: SessionState = {
  token: null,
  exp: null,
  cuenta: null,
  usuario: null,
  cargando: false,
  aviso: null,
};

export function cuentaDe(usuario: Usuario): TipoCuenta {
  return usuario.sin_cuenta ? 'anonima' : 'registrada';
}

export function sessionReducer(state: SessionState, action: SessionAction): SessionState {
  switch (action.type) {
    case 'restaurada': {
      const s = action.sesion;
      // Una sesión guardada que ya venció no se restaura: se pide otra cuando haga falta.
      if (!s || !tokenVigente(s.exp, action.ahora)) return sesionVacia;
      return { ...sesionVacia, token: s.token, exp: s.exp, cuenta: s.cuenta };
    }
    case 'cargando':
      return { ...state, cargando: true };
    case 'entro':
      return {
        token: action.token,
        exp: jwtExpiry(action.token),
        cuenta: cuentaDe(action.usuario),
        usuario: action.usuario,
        cargando: false,
        aviso: null,
      };
    case 'perfil':
      return state.token ? { ...state, usuario: action.usuario, cuenta: cuentaDe(action.usuario), cargando: false } : state;
    case 'fallo':
      return { ...state, cargando: false };
    case 'expiro':
      // Solo avisa si había una cuenta registrada que perder: la invisible se renueva sola con el secreto.
      return { ...sesionVacia, aviso: state.token && state.cuenta === 'registrada' ? 'expirada' : null };
    case 'salio':
      return { ...sesionVacia, aviso: 'salio' };
    case 'aviso_visto':
      return { ...state, aviso: null };
  }
}

/** ¿Hay una sesión utilizable ahora mismo? */
export function haySesion(state: SessionState, ahora: number = Date.now()): boolean {
  return state.token !== null && tokenVigente(state.exp, ahora);
}

export function esRegistrada(state: SessionState): boolean {
  return state.cuenta === 'registrada' && state.token !== null;
}

/** Lo que se guarda en localStorage para la próxima visita. */
export function paraGuardar(state: SessionState): SesionGuardada | null {
  return state.token && state.cuenta ? { token: state.token, exp: state.exp, cuenta: state.cuenta } : null;
}
