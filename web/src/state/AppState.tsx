/**
 * Estado compartido de la app (React context + useReducer, sin librerías extra):
 *  - Tema (sistema / oscuro / claro).
 *  - Geolocalización del navegador, con sus estados (permiso negado, sin HTTPS, fuera de Cartagena...).
 *  - Plan de viaje: origen, destino, criterio, hora y rutas sugeridas (reducer en plan.ts).
 *  - Reportes del mapa: los del área visible, pedidos con espera al mover el mapa, y el catálogo de tipos.
 * Cada parte es un contexto separado para que un cambio (p. ej. la posición) no repinte lo que no la usa.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { errorMessage } from '../api/errors';
import { api } from '../api/karta';
import type { BBox, GrupoReporte, Incident } from '../api/types';
import { cajaContiene, cajaParaPedir, enCobertura, MENSAJE_FUERA_DE_COBERTURA, type Punto } from '../domain/geo';
import { mapaInicial, mapaReducer, reportesVigentes, type MapaDeReportes } from './incidents';
import { armarPeticion, clavePeticion, planInicial, planReducer, validarPlan, type PlanAction, type PlanState } from './plan';

function useContexto<T>(ctx: React.Context<T | null>, nombre: string): T {
  const valor = useContext(ctx);
  if (valor === null) throw new Error(`${nombre} fuera de su proveedor`);
  return valor;
}

// ================================================================== tema

export type PreferenciaTema = 'sistema' | 'oscuro' | 'claro';
type Tema = 'oscuro' | 'claro';

interface TemaApi {
  preferencia: PreferenciaTema;
  tema: Tema;
  elegir: (p: PreferenciaTema) => void;
}

const TemaContext = createContext<TemaApi | null>(null);
export const useTema = () => useContexto(TemaContext, 'useTema');

function leerPreferencia(): PreferenciaTema {
  try {
    const v = localStorage.getItem('karta.tema');
    return v === 'oscuro' || v === 'claro' ? v : 'sistema';
  } catch {
    return 'sistema';
  }
}

function temaDelSistema(): Tema {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches ? 'claro' : 'oscuro';
}

export function TemaProvider({ children }: { children: ReactNode }) {
  const [preferencia, setPreferencia] = useState<PreferenciaTema>(leerPreferencia);
  const [sistema, setSistema] = useState<Tema>(temaDelSistema);

  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(prefers-color-scheme: light)');
    const alCambiar = () => setSistema(mq.matches ? 'claro' : 'oscuro');
    mq.addEventListener('change', alCambiar);
    return () => mq.removeEventListener('change', alCambiar);
  }, []);

  const tema: Tema = preferencia === 'sistema' ? sistema : preferencia;
  useEffect(() => {
    document.documentElement.dataset.theme = tema;
  }, [tema]);

  const elegir = useCallback((p: PreferenciaTema) => {
    setPreferencia(p);
    try {
      localStorage.setItem('karta.tema', p);
    } catch {
      // sin almacenamiento, el tema dura lo que la pestaña
    }
  }, []);

  const valor = useMemo(() => ({ preferencia, tema, elegir }), [preferencia, tema, elegir]);
  return <TemaContext.Provider value={valor}>{children}</TemaContext.Provider>;
}

// ================================================================== geolocalización

export type EstadoGeo = 'idle' | 'buscando' | 'ok' | 'fuera' | 'denegada' | 'no_disponible' | 'inseguro' | 'error';

interface GeoApi {
  estado: EstadoGeo;
  posicion: Punto | null;
  /** Precisión en metros de la última posición. */
  precision: number | null;
  /** Pide la ubicación; resuelve con el punto si está en Cartagena, o null (el motivo queda en `estado`). */
  ubicar: () => Promise<Punto | null>;
}

const GeoContext = createContext<GeoApi | null>(null);
export const useGeo = () => useContexto(GeoContext, 'useGeo');

/** El mensaje para el viajero según el estado de la ubicación, con la salida que le queda. */
export function mensajeGeo(estado: EstadoGeo): string | null {
  switch (estado) {
    case 'denegada':
      return 'No tenemos permiso para usar tu ubicación. Elige el punto en el buscador o tocando el mapa.';
    case 'inseguro':
      return 'El navegador solo da la ubicación en páginas seguras (HTTPS). Elige el punto en el buscador o en el mapa.';
    case 'no_disponible':
      return 'Este dispositivo no pudo darnos tu ubicación. Elige el punto en el buscador o en el mapa.';
    case 'error':
      return 'No pudimos ubicarte a tiempo. Inténtalo de nuevo o elige el punto a mano.';
    case 'fuera':
      return `${MENSAJE_FUERA_DE_COBERTURA} Elige el punto de partida a mano.`;
    default:
      return null;
  }
}

export function GeoProvider({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoGeo>('idle');
  const [posicion, setPosicion] = useState<Punto | null>(null);
  const [precision, setPrecision] = useState<number | null>(null);

  const ubicar = useCallback(
    () =>
      new Promise<Punto | null>((resolver) => {
        if (typeof window !== 'undefined' && !window.isSecureContext) {
          setEstado('inseguro');
          return resolver(null);
        }
        if (!('geolocation' in navigator)) {
          setEstado('no_disponible');
          return resolver(null);
        }
        setEstado('buscando');
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const punto = { lat: pos.coords.latitude, lon: pos.coords.longitude };
            setPosicion(punto);
            setPrecision(pos.coords.accuracy);
            if (enCobertura(punto.lat, punto.lon)) {
              setEstado('ok');
              resolver(punto);
            } else {
              setEstado('fuera');
              resolver(null);
            }
          },
          (err) => {
            setEstado(err.code === err.PERMISSION_DENIED ? 'denegada' : err.code === err.POSITION_UNAVAILABLE ? 'no_disponible' : 'error');
            resolver(null);
          },
          { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
        );
      }),
    [],
  );

  // Si el permiso ya estaba dado, se ubica al abrir sin preguntar nada.
  useEffect(() => {
    navigator.permissions
      ?.query({ name: 'geolocation' as PermissionName })
      .then((p) => {
        if (p.state === 'granted') void ubicar();
      })
      .catch(() => {});
  }, [ubicar]);

  const valor = useMemo(() => ({ estado, posicion, precision, ubicar }), [estado, posicion, precision, ubicar]);
  return <GeoContext.Provider value={valor}>{children}</GeoContext.Provider>;
}

// ================================================================== plan de viaje

interface PlanApi {
  plan: PlanState;
  dispatch: React.Dispatch<PlanAction>;
  /** Pide las rutas para el plan actual (si es válido). */
  buscarRutas: () => void;
}

const PlanContext = createContext<PlanApi | null>(null);
export const usePlan = () => useContexto(PlanContext, 'usePlan');

export function PlanProvider({ children }: { children: ReactNode }) {
  const [plan, dispatch] = useReducer(planReducer, planInicial);
  const ref = useRef(plan);
  ref.current = plan;
  const peticion = useRef<AbortController | null>(null);

  const buscarRutas = useCallback(() => {
    const actual = ref.current;
    if (Object.keys(validarPlan(actual)).length > 0) return;
    const clave = clavePeticion(actual);
    peticion.current?.abort();
    const controller = new AbortController();
    peticion.current = controller;
    dispatch({ type: 'pidiendo', clave });
    api.suggest(armarPeticion(actual), controller.signal).then(
      (data) => dispatch({ type: 'llegaron', clave, data }),
      (e) => {
        if (controller.signal.aborted) return;
        dispatch({ type: 'fallo', clave, error: errorMessage(e) });
      },
    );
  }, []);

  const valor = useMemo(() => ({ plan, dispatch, buscarRutas }), [plan, buscarRutas]);
  return <PlanContext.Provider value={valor}>{children}</PlanContext.Provider>;
}

// ================================================================== reportes del mapa

interface ReportesApi {
  mapa: MapaDeReportes;
  vigentes: Incident[];
  catalogo: GrupoReporte[] | null;
  errorCatalogo: string | null;
  cargarCatalogo: () => void;
  /** El mapa se movió: pide los reportes del área (con espera, y solo si el área nueva no estaba cargada). */
  areaVisible: (caja: BBox) => void;
  recargar: () => void;
  agregar: (r: Incident) => void;
  retirar: (id: string) => void;
}

const ReportesContext = createContext<ReportesApi | null>(null);
export const useReportes = () => useContexto(ReportesContext, 'useReportes');

const ESPERA_AL_MOVER_MS = 400;
const VIGENCIA_DE_LA_CARGA_MS = 60_000;
const REFRESCO_MS = 120_000;

export function ReportesProvider({ children }: { children: ReactNode }) {
  const [mapa, dispatch] = useReducer(mapaReducer, mapaInicial);
  const ref = useRef(mapa);
  ref.current = mapa;
  const [catalogo, setCatalogo] = useState<GrupoReporte[] | null>(null);
  const [errorCatalogo, setErrorCatalogo] = useState<string | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());
  const ultimaCaja = useRef<BBox | null>(null);
  const temporizador = useRef<number | undefined>(undefined);
  const peticion = useRef<AbortController | null>(null);

  const cargar = useCallback((caja: BBox) => {
    const pedida = cajaParaPedir(caja);
    peticion.current?.abort();
    const controller = new AbortController();
    peticion.current = controller;
    dispatch({ type: 'cargando', caja: pedida });
    api.incidents(pedida, controller.signal).then(
      (reportes) => dispatch({ type: 'cargados', caja: pedida, reportes, ahora: Date.now() }),
      (e) => {
        if (!controller.signal.aborted) dispatch({ type: 'fallo', error: errorMessage(e) });
      },
    );
  }, []);

  const areaVisible = useCallback(
    (caja: BBox) => {
      ultimaCaja.current = caja;
      window.clearTimeout(temporizador.current);
      temporizador.current = window.setTimeout(() => {
        const { caja: cargada, cargadoEn, status } = ref.current;
        const fresca = cargadoEn !== null && Date.now() - cargadoEn < VIGENCIA_DE_LA_CARGA_MS;
        if (status !== 'error' && cargada && fresca && cajaContiene(cargada, caja)) return;
        cargar(caja);
      }, ESPERA_AL_MOVER_MS);
    },
    [cargar],
  );

  const recargar = useCallback(() => {
    if (ultimaCaja.current) cargar(ultimaCaja.current);
  }, [cargar]);

  // Los reportes viven entre 30 min y 12 h y la comunidad los confirma o desmiente: se refrescan seguido,
  // pero solo con la pestaña a la vista.
  useEffect(() => {
    const id = window.setInterval(() => {
      setAhora(Date.now());
      if (document.visibilityState === 'visible') recargar();
    }, REFRESCO_MS);
    return () => window.clearInterval(id);
  }, [recargar]);

  const cargarCatalogo = useCallback(() => {
    setErrorCatalogo(null);
    api.incidentTypes().then(setCatalogo, (e) => setErrorCatalogo(errorMessage(e)));
  }, []);
  useEffect(cargarCatalogo, [cargarCatalogo]);

  const agregar = useCallback((r: Incident) => dispatch({ type: 'agregado', reporte: r }), []);
  const retirar = useCallback((id: string) => dispatch({ type: 'retirado', id }), []);
  const vigentes = useMemo(() => reportesVigentes(mapa, ahora), [mapa, ahora]);

  const valor = useMemo(
    () => ({ mapa, vigentes, catalogo, errorCatalogo, cargarCatalogo, areaVisible, recargar, agregar, retirar }),
    [mapa, vigentes, catalogo, errorCatalogo, cargarCatalogo, areaVisible, recargar, agregar, retirar],
  );
  return <ReportesContext.Provider value={valor}>{children}</ReportesContext.Provider>;
}

