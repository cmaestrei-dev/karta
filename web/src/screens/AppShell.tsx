/**
 * La estructura de todas las pantallas: el mapa a sangre detrás, arriba el avatar, la píldora de reportes y el
 * botón de ubicar, y el panel con la pantalla actual. En pantallas anchas (proyector, escritorio) el panel es
 * una columna a la izquierda; en el teléfono es una hoja inferior con tres alturas, al alcance del pulgar.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { Icon } from '../components/Icon';
import { useAviso } from '../components/feedback';
import { iniciales } from '../domain/format';
import { MapView } from '../map/MapView';
import { useMapa } from '../map/MapContext';
import { useSesion } from '../session/SessionContext';
import { mensajeGeo, useGeo, useReportes } from '../state/AppState';

export type AlturaHoja = 'baja' | 'media' | 'alta';

const HojaContext = createContext<(ruta: string, a: AlturaHoja) => void>(() => {});

/** La pantalla pide la altura de la hoja con la que se ve mejor (solo aplica en el teléfono). */
export function useAlturaHoja(altura: AlturaHoja): void {
  const pedir = useContext(HojaContext);
  const { pathname } = useLocation();
  useEffect(() => pedir(pathname, altura), [pathname, altura, pedir]);
}

const ESCRITORIO = '(min-width: 900px)';
const esEscritorio = () => typeof matchMedia === 'function' && matchMedia(ESCRITORIO).matches;

export function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const { ponerClickPorDefecto, setRelleno, ayuda } = useMapa();
  const panel = useRef<HTMLElement>(null);
  // La altura pedida vale solo para la pantalla que la pidió; las demás abren a media altura.
  const [pedida, setPedida] = useState<{ ruta: string; altura: AlturaHoja } | null>(null);
  const pedir = useCallback((ruta: string, altura: AlturaHoja) => setPedida({ ruta, altura }), []);

  // Tocar el mapa (sin otra pantalla que lo pida) abre «Punto elegido».
  const enPunto = useRef(false);
  enPunto.current = location.pathname === '/punto';
  useEffect(() => {
    ponerClickPorDefecto((p) => {
      const q = new URLSearchParams({ lat: p.lat.toFixed(6), lon: p.lon.toFixed(6) });
      if (p.nombre) q.set('nombre', p.nombre);
      navigate(`/punto?${q.toString()}`, { replace: enPunto.current });
    });
    return () => ponerClickPorDefecto(null);
  }, [ponerClickPorDefecto, navigate]);

  // Al encuadrar algo en el mapa se deja libre lo que tapa el panel.
  useEffect(() => {
    setRelleno(() => {
      const r = panel.current?.getBoundingClientRect();
      if (!r) return { top: 80, bottom: 40, left: 40, right: 40 };
      if (esEscritorio()) return { top: 90, bottom: 60, left: r.right + 40, right: 60 };
      return { top: 90, bottom: Math.max(40, window.innerHeight - r.top + 24), left: 32, right: 32 };
    });
  }, [setRelleno]);

  // Cada pantalla empieza arriba (el contenedor del panel es el mismo para todas).
  const contenido = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (contenido.current) contenido.current.scrollTop = 0;
  }, [location.pathname]);

  const altura: AlturaHoja = pedida && pedida.ruta === location.pathname ? pedida.altura : 'media';
  const alturaEfectiva: AlturaHoja = ayuda ? 'baja' : altura;
  const ciclo = () =>
    setPedida({ ruta: location.pathname, altura: altura === 'baja' ? 'media' : altura === 'media' ? 'alta' : 'baja' });
  const ocultarReportar = location.pathname.startsWith('/reportar') || location.pathname.endsWith('/editar');

  return (
    <HojaContext.Provider value={pedir}>
      <div className="app" data-hoja={alturaEfectiva}>
        <a href="#panel" className="saltar" onClick={(e) => (e.preventDefault(), panel.current?.focus())}>
          Saltar al panel
        </a>
        <BarraSuperior />
        {ayuda && (
          <div className="ayuda-mapa" role="status">
            <Icon nombre="tocar" tamano={20} />
            {ayuda}
          </div>
        )}
        <main id="panel" ref={panel} className="panel" tabIndex={-1} aria-label="Panel de Karta">
          <button
            type="button"
            className="panel__asa"
            onClick={ciclo}
            aria-label={alturaEfectiva === 'alta' ? 'Bajar el panel' : 'Subir el panel'}
            aria-expanded={alturaEfectiva !== 'baja'}
          >
            <span aria-hidden="true" />
          </button>
          <div ref={contenido} className="panel__contenido">
            <Outlet />
          </div>
          <p className="atribucion">
            ©{' '}
            <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">
              OpenFreeMap
            </a>{' '}
            · ©{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
              colaboradores de OpenStreetMap
            </a>
          </p>
        </main>
        <MapView />
        {!ocultarReportar && (
          <button type="button" className="fab-reportar" onClick={() => navigate('/reportar')} aria-label="Reportar algo que está pasando">
            <Icon nombre="megafono" tamano={30} />
            <span className="fab-reportar__texto">Reportar</span>
          </button>
        )}
      </div>
    </HojaContext.Provider>
  );
}

function BarraSuperior() {
  const navigate = useNavigate();
  const { usuario, conSesion } = useSesion();
  const { vigentes, mapa, recargar } = useReportes();
  const { encuadrar, volarA } = useMapa();
  const { ubicar, estado } = useGeo();
  const aviso = useAviso();

  const verReportes = useCallback(() => {
    if (mapa.status === 'error') return recargar();
    navigate('/');
    if (vigentes.length) encuadrar(vigentes.map((r) => [r.longitud, r.latitud]));
  }, [mapa.status, recargar, navigate, vigentes, encuadrar]);

  // Si el botón de ubicar no logra la ubicación, se explica por qué (las pantallas lo dicen en su propio panel).
  const [pidio, setPidio] = useState(false);
  const alUbicar = async () => {
    const punto = await ubicar();
    if (punto) volarA(punto, 16);
    else setPidio(true);
  };
  useEffect(() => {
    if (!pidio) return;
    const m = mensajeGeo(estado);
    if (m) aviso(m, { tono: 'error' });
    setPidio(false);
  }, [pidio, estado, aviso]);

  const n = vigentes.length;
  const textoPildora =
    mapa.status === 'error'
      ? 'Sin conexión · Reintentar'
      : mapa.status === 'loading' && mapa.cargadoEn === null
        ? 'Cargando reportes…'
        : n === 0
          ? 'Sin reportes aquí'
          : n === 1
            ? '1 reporte en el mapa'
            : `${n} reportes en el mapa`;

  return (
    <div className="barra-superior">
      <button
        type="button"
        className="avatar"
        onClick={() => navigate('/cuenta')}
        aria-label={usuario ? `Tu cuenta: ${usuario.alias}, nivel ${usuario.nivel}` : 'Tu cuenta'}
        title="Tu cuenta"
      >
        {usuario && conSesion ? (
          <>
            <span aria-hidden="true">{iniciales(usuario.alias)}</span>
            <span className="avatar__nivel" aria-hidden="true">
              {usuario.nivel}
            </span>
          </>
        ) : (
          <Icon nombre="persona" />
        )}
      </button>
      <button
        type="button"
        className={['pildora', n > 0 && 'pildora--viva', mapa.status === 'error' && 'pildora--error'].filter(Boolean).join(' ')}
        onClick={verReportes}
      >
        <span className="pildora__punto" aria-hidden="true" />
        <span aria-live="polite">{textoPildora}</span>
      </button>
      <button
        type="button"
        className="btn-icono btn-icono--mapa"
        onClick={alUbicar}
        aria-label="Ir a mi ubicación"
        title="Ir a mi ubicación"
        aria-busy={estado === 'buscando' || undefined}
      >
        {estado === 'buscando' ? <span className="girador" aria-hidden="true" /> : <Icon nombre="ubicar" />}
      </button>
    </div>
  );
}
