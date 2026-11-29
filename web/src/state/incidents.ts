/**
 * Reportes de la comunidad en el mapa (lista del área visible) y el detalle abierto de uno, con el voto
 * «¿Sigue ahí?» y el «Gracias» optimistas: la pantalla cambia al instante y, si el servidor dice que no,
 * vuelve a como estaba. Reducers puros, probados en incidents.test.ts.
 */
import type { BBox, Incident, IncidentDetail } from '../api/types';

// ------------------------------------------------------------------ lista del mapa

export interface MapaDeReportes {
  porId: Record<string, Incident>;
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  /** La caja que se pidió por última vez (ya ampliada). */
  caja: BBox | null;
  cargadoEn: number | null;
}

export type MapaAction =
  | { type: 'cargando'; caja: BBox }
  | { type: 'cargados'; caja: BBox; reportes: Incident[]; ahora: number }
  | { type: 'fallo'; error: string }
  | { type: 'agregado'; reporte: Incident }
  | { type: 'retirado'; id: string };

export const mapaInicial: MapaDeReportes = { porId: {}, status: 'idle', error: null, caja: null, cargadoEn: null };

export function mapaReducer(state: MapaDeReportes, action: MapaAction): MapaDeReportes {
  switch (action.type) {
    case 'cargando':
      return { ...state, status: 'loading', caja: action.caja, error: null };
    case 'cargados': {
      const porId: Record<string, Incident> = {};
      for (const r of action.reportes) porId[r.id] = r;
      return { porId, status: 'ready', error: null, caja: action.caja, cargadoEn: action.ahora };
    }
    case 'fallo':
      // Se conservan los que ya estaban: con mala señal es mejor ver lo último que se supo que un mapa vacío.
      return { ...state, status: 'error', error: action.error };
    case 'agregado':
      return { ...state, porId: { ...state.porId, [action.reporte.id]: action.reporte } };
    case 'retirado': {
      if (!(action.id in state.porId)) return state;
      const porId = { ...state.porId };
      delete porId[action.id];
      return { ...state, porId };
    }
  }
}

/** Los reportes vigentes, del más reciente al más viejo, sin los que vencieron mientras la página estaba abierta. */
export function reportesVigentes(state: MapaDeReportes, ahora: number = Date.now()): Incident[] {
  return Object.values(state.porId)
    .filter((r) => Date.parse(r.expira_en) > ahora)
    .sort((a, b) => Date.parse(b.creado_en) - Date.parse(a.creado_en));
}

// ------------------------------------------------------------------ detalle de un reporte

export interface DetalleState {
  status: 'loading' | 'ready' | 'error' | 'gone';
  data: IncidentDetail | null;
  error: string | null;
  /** Copia de antes de un cambio optimista, para deshacerlo si el servidor falla. */
  respaldo: IncidentDetail | null;
  /** Voto o gracias en camino (los botones se deshabilitan). */
  enviando: 'voto' | 'gracias' | null;
  /** El último voto hizo que el reporte saliera del mapa. */
  retirado: boolean;
}

export type DetalleAction =
  | { type: 'cargando'; id: string }
  | { type: 'cargado'; data: IncidentDetail }
  | { type: 'fallo'; error: string }
  | { type: 'no_existe'; error: string }
  | { type: 'votar'; sigue: boolean }
  | { type: 'voto_ok'; incidente: Incident; retirado: boolean; sigue: boolean }
  | { type: 'agradecer' }
  | { type: 'gracias_ok'; incidente: Incident }
  | { type: 'revertir'; error: string }
  | { type: 'editado'; incidente: Incident };

export const detalleInicial: DetalleState = {
  status: 'loading',
  data: null,
  error: null,
  respaldo: null,
  enviando: null,
  retirado: false,
};

/** Mezcla lo que devuelve el servidor (IncidentResponse) con lo que solo tiene el detalle (autor, mi voto...). */
function conServidor(actual: IncidentDetail, incidente: Incident): IncidentDetail {
  return { ...actual, ...incidente };
}

export function detalleReducer(state: DetalleState, action: DetalleAction): DetalleState {
  switch (action.type) {
    case 'cargando':
      // Recargar el mismo reporte no borra lo que se ve; otro reporte empieza de cero.
      return state.data?.id === action.id ? { ...state, error: null } : detalleInicial;
    case 'cargado': {
      const d = state.data;
      // Si llega mientras un voto o un «gracias» va en camino (p. ej. porque se acaba de abrir la sesión), se
      // conserva lo optimista: el resultado del voto decide.
      if (state.enviando && d && d.id === action.data.id) {
        const { mi_voto, mis_gracias, votos_si, votos_no, gracias } = d;
        return { ...state, status: 'ready', data: { ...action.data, mi_voto, mis_gracias, votos_si, votos_no, gracias } };
      }
      return { ...detalleInicial, status: 'ready', data: action.data };
    }
    case 'fallo':
      return { ...state, status: state.data ? 'ready' : 'error', error: action.error };
    case 'no_existe':
      return { ...detalleInicial, status: 'gone', error: action.error };
    case 'votar': {
      const d = state.data;
      if (!d || state.enviando || d.es_mio || d.mi_voto !== null) return state;
      return {
        ...state,
        respaldo: d,
        enviando: 'voto',
        error: null,
        data: {
          ...d,
          mi_voto: action.sigue,
          votos_si: d.votos_si + (action.sigue ? 1 : 0),
          votos_no: d.votos_no + (action.sigue ? 0 : 1),
        },
      };
    }
    case 'voto_ok':
      if (!state.data) return state;
      return {
        ...state,
        data: { ...conServidor(state.data, action.incidente), mi_voto: action.sigue },
        respaldo: null,
        enviando: null,
        retirado: action.retirado,
      };
    case 'agradecer': {
      const d = state.data;
      if (!d || state.enviando || d.es_mio || d.mis_gracias) return state;
      return {
        ...state,
        respaldo: d,
        enviando: 'gracias',
        error: null,
        data: { ...d, mis_gracias: true, gracias: (d.gracias ?? 0) + 1 },
      };
    }
    case 'gracias_ok':
      if (!state.data) return state;
      return { ...state, data: { ...conServidor(state.data, action.incidente), mis_gracias: true }, respaldo: null, enviando: null };
    case 'revertir':
      return { ...state, data: state.respaldo ?? state.data, respaldo: null, enviando: null, error: action.error };
    case 'editado':
      if (!state.data) return state;
      return { ...state, data: conServidor(state.data, action.incidente) };
  }
}
