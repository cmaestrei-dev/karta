/**
 * La sesión del viajero en la web.
 *
 *  - Sin sesión se puede ver el mapa, buscar y planificar (las rutas públicas no piden token).
 *  - Para reportar, votar o guardar lugares hace falta una: si no hay, se abre la cuenta invisible
 *    (POST /auth/anonymous con un secreto aleatorio de este navegador), como hace la app sin registrarse.
 *    Antes se muestra el aviso de privacidad y se manda la versión aceptada (Ley 1581).
 *  - Con correo y contraseña se entra o se crea la cuenta; registrarse desde la cuenta invisible conserva su
 *    reputación y lugares.
 *  - El token se guarda en localStorage con su vencimiento (`exp` del JWT). Si el servidor responde 401 a una
 *    petición con token, la sesión se limpia y, si era una cuenta registrada, se avisa para volver a entrar.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, errorMessage, isApiError } from '../api/errors';
import { api, connectSession } from '../api/karta';
import type { Politica, RegisterRequest, Usuario } from '../api/types';
import { useAviso } from '../components/feedback';
import { PrivacyDialog } from './PrivacyDialog';
import { esRegistrada, haySesion, paraGuardar, sesionVacia, sessionReducer, type SessionState } from './sessionReducer';
import {
  cargarSesion,
  guardarPoliticaAceptada,
  guardarSesion,
  olvidarSecreto,
  politicaAceptada,
  secretoDelNavegador,
} from './storage';

/** El viajero cerró el aviso o el diálogo sin aceptar: la acción se cancela sin mostrar error. */
export class Cancelado extends Error {
  constructor() {
    super('Cancelado');
    this.name = 'Cancelado';
  }
}

export function esCancelado(error: unknown): boolean {
  return error instanceof Cancelado || (error instanceof DOMException && error.name === 'AbortError');
}

interface SessionApi {
  state: SessionState;
  usuario: Usuario | null;
  conSesion: boolean;
  registrada: boolean;
  /** Abre la cuenta invisible si no hay sesión (con el aviso de privacidad si hace falta). */
  asegurarSesion: () => Promise<void>;
  /** Corre `accion` con sesión y, si el servidor pide aceptar la política vigente, la pide y reintenta. */
  conSesionYPolitica: <T>(accion: () => Promise<T>) => Promise<T>;
  entrar: (email: string, password: string) => Promise<void>;
  registrarse: (datos: Omit<RegisterRequest, 'acepta_terminos'>) => Promise<void>;
  salir: () => void;
  borrarCuenta: () => Promise<void>;
  refrescarPerfil: () => Promise<void>;
}

const SessionContext = createContext<SessionApi | null>(null);

export function useSesion(): SessionApi {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSesion fuera de SessionProvider');
  return ctx;
}

interface Consentimiento {
  porCambio: boolean;
  responder: (version: string | null) => void;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(sessionReducer, sesionVacia, (vacia) =>
    sessionReducer(vacia, { type: 'restaurada', sesion: cargarSesion() }),
  );
  const ref = useRef(state);
  ref.current = state;
  const aviso = useAviso();
  const navigate = useNavigate();
  const [consentimiento, setConsentimiento] = useState<Consentimiento | null>(null);
  const politicaCache = useRef<Politica | null>(null);

  // El cliente HTTP lee el token de aquí y avisa cuando el servidor lo rechaza.
  useEffect(() => {
    connectSession(
      () => (haySesion(ref.current) ? ref.current.token : null),
      () => dispatch({ type: 'expiro' }),
    );
  }, []);

  useEffect(() => {
    guardarSesion(paraGuardar(state));
  }, [state]);

  // Una sesión restaurada valida su token pidiendo el perfil; un 401 la limpia (onUnauthorized).
  const restaurada = useRef(state.token !== null);
  useEffect(() => {
    if (!restaurada.current) return;
    restaurada.current = false;
    api.me().then(
      (usuario) => dispatch({ type: 'perfil', usuario }),
      () => dispatch({ type: 'fallo' }),
    );
  }, []);

  useEffect(() => {
    if (state.aviso === 'expirada') {
      aviso('Tu sesión expiró. Vuelve a entrar para seguir.', {
        tono: 'error',
        accion: { etiqueta: 'Entrar', alHacer: () => navigate('/cuenta/entrar') },
      });
      dispatch({ type: 'aviso_visto' });
    } else if (state.aviso === 'salio') {
      aviso('Cerraste la sesión en este navegador.', { tono: 'info' });
      dispatch({ type: 'aviso_visto' });
    }
  }, [state.aviso, aviso, navigate]);

  /** Muestra el aviso de privacidad; resuelve con la versión aceptada o null si lo cierra. */
  const pedirConsentimiento = useCallback(
    (porCambio = false) =>
      new Promise<string | null>((responder) => {
        setConsentimiento({
          porCambio,
          responder: (version) => {
            setConsentimiento(null);
            if (version) guardarPoliticaAceptada(version);
            responder(version);
          },
        });
      }),
    [],
  );

  const asegurarSesion = useCallback(async () => {
    if (haySesion(ref.current)) return;
    let version = politicaAceptada();
    if (!version) {
      version = await pedirConsentimiento();
      if (!version) throw new Cancelado();
    }
    dispatch({ type: 'cargando' });
    try {
      const r = await api.anonymous(secretoDelNavegador(), version);
      dispatch({ type: 'entro', token: r.access_token, usuario: r.usuario });
    } catch (e) {
      dispatch({ type: 'fallo' });
      throw e;
    }
  }, [pedirConsentimiento]);

  const conSesionYPolitica = useCallback(
    async <T,>(accion: () => Promise<T>): Promise<T> => {
      await asegurarSesion();
      try {
        return await accion();
      } catch (e) {
        if (!isApiError(e, 'policy_required')) throw e;
        const version = await pedirConsentimiento(true);
        if (!version) throw new Cancelado();
        await api.authorize(version);
        return accion();
      }
    },
    [asegurarSesion, pedirConsentimiento],
  );

  const entrar = useCallback(async (email: string, password: string) => {
    const r = await api.login({ email: email.trim(), password, politica: politicaAceptada() ?? undefined });
    dispatch({ type: 'entro', token: r.access_token, usuario: r.usuario });
  }, []);

  const registrarse = useCallback(async (datos: Omit<RegisterRequest, 'acepta_terminos'>) => {
    const r = await api.register({ ...datos, email: datos.email.trim(), nombre: datos.nombre.trim(), acepta_terminos: true });
    // La casilla del registro autoriza la política vigente: queda aceptada también en este navegador.
    if (r.usuario.politica_vigente) guardarPoliticaAceptada(r.usuario.politica_vigente);
    dispatch({ type: 'entro', token: r.access_token, usuario: r.usuario });
  }, []);

  const salir = useCallback(() => dispatch({ type: 'salio' }), []);

  const borrarCuenta = useCallback(async () => {
    await api.deleteAccount();
    olvidarSecreto();
    guardarPoliticaAceptada(null);
    dispatch({ type: 'salio' });
  }, []);

  const refrescarPerfil = useCallback(async () => {
    if (!haySesion(ref.current)) return;
    dispatch({ type: 'cargando' });
    try {
      dispatch({ type: 'perfil', usuario: await api.me() });
    } catch (e) {
      dispatch({ type: 'fallo' });
      if (!isApiError(e, 'unauthorized')) throw e;
    }
  }, []);

  const valor = useMemo<SessionApi>(
    () => ({
      state,
      usuario: state.usuario,
      conSesion: haySesion(state),
      registrada: esRegistrada(state),
      asegurarSesion,
      conSesionYPolitica,
      entrar,
      registrarse,
      salir,
      borrarCuenta,
      refrescarPerfil,
    }),
    [state, asegurarSesion, conSesionYPolitica, entrar, registrarse, salir, borrarCuenta, refrescarPerfil],
  );

  return (
    <SessionContext.Provider value={valor}>
      {children}
      <PrivacyDialog
        abierto={consentimiento !== null}
        porCambio={consentimiento?.porCambio ?? false}
        cache={politicaCache}
        alResponder={(v) => consentimiento?.responder(v)}
      />
    </SessionContext.Provider>
  );
}

/** Mensaje para mostrar de un error de una acción con sesión (los cancelados no se muestran). */
export function mensajeDeAccion(error: unknown): string | null {
  if (esCancelado(error)) return null;
  if (error instanceof ApiError) return error.message;
  return errorMessage(error);
}
