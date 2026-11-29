/**
 * Buscador de lugares (/places/search) para elegir destino, origen o un lugar para guardar. Espera a que el
 * viajero deje de escribir (300 ms), cancela la búsqueda anterior y descarta respuestas viejas. También se puede
 * elegir el punto tocando el mapa, o salir desde tu ubicación.
 */
import { useEffect, useReducer, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { errorMessage } from '../api/errors';
import { api } from '../api/karta';
import type { Place } from '../api/types';
import { Icon } from '../components/Icon';
import { Boton, CajaInfo, Encabezado, ErrorConReintento } from '../components/ui';
import { validarCobertura, type Punto } from '../domain/geo';
import { useDebounced } from '../hooks/useDebounced';
import { useClickEnMapa, useMapa, type PuntoTocado } from '../map/MapContext';
import { useSesion } from '../session/SessionContext';
import { mensajeGeo, useGeo, usePlan } from '../state/AppState';
import { useLugares } from '../state/LugaresContext';
import type { PuntoDeViaje } from '../state/plan';
import { busquedaInicial, busquedaReducer, debeBuscar } from '../state/search';
import { useAlturaHoja } from './AppShell';
import { ICONO_DE_LUGAR } from './Inicio';

type Para = 'destino' | 'origen' | 'lugar';

const TITULOS: Record<Para, string> = {
  destino: '¿A dónde vas?',
  origen: '¿Desde dónde sales?',
  lugar: '¿Qué lugar quieres guardar?',
};

export function Buscar() {
  const [params] = useSearchParams();
  const para: Para = params.get('para') === 'origen' ? 'origen' : params.get('para') === 'lugar' ? 'lugar' : 'destino';
  const idLugar = params.get('id');
  const navigate = useNavigate();
  const { dispatch: plan, plan: estadoPlan } = usePlan();
  const { posicion, estado: estadoGeo, ubicar } = useGeo();
  const { conSesion } = useSesion();
  const { estado: lugares } = useLugares();
  const { volarA } = useMapa();
  const [busqueda, dispatch] = useReducer(busquedaReducer, busquedaInicial);
  const texto = useDebounced(busqueda.texto, 300);
  const [eligiendoEnMapa, setEligiendoEnMapa] = useState(false);
  const [errorPunto, setErrorPunto] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const entrada = useRef<HTMLInputElement>(null);
  useAlturaHoja('alta');

  useEffect(() => {
    entrada.current?.focus();
  }, []);

  // La búsqueda sale cuando el texto se estabiliza; la anterior se cancela.
  useEffect(() => {
    if (!debeBuscar(busqueda, texto)) return;
    const consulta = texto.trim();
    const controller = new AbortController();
    dispatch({ type: 'buscando', consulta });
    api.searchPlaces(consulta, controller.signal).then(
      (resultados) => dispatch({ type: 'resultados', consulta, resultados }),
      (e) => {
        if (!controller.signal.aborted) dispatch({ type: 'fallo', consulta, error: errorMessage(e) });
      },
    );
    return () => controller.abort();
    // Solo el texto estable (y los reintentos) disparan la búsqueda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto, intento]);

  /** Lo que pasa al elegir: depende de para qué se buscaba. */
  const elegir = (p: { lat: number; lon: number; nombre: string; detalle?: string | null }, fuente: PuntoDeViaje['fuente']) => {
    const fuera = validarCobertura(p.lat, p.lon);
    if (fuera) {
      setErrorPunto(fuera);
      return;
    }
    if (para === 'lugar') {
      const q = new URLSearchParams({ lat: String(p.lat), lon: String(p.lon), nombre: p.nombre });
      navigate(idLugar ? `/lugares/${idLugar}?${q}` : `/lugares/nuevo?${q}`, { replace: true });
      return;
    }
    const punto: PuntoDeViaje = { lat: p.lat, lon: p.lon, nombre: p.nombre, detalle: p.detalle, fuente };
    plan({ type: para, punto });
    if (para === 'destino' && !estadoPlan.origen && posicion && estadoGeo === 'ok') {
      plan({ type: 'origen', punto: { ...posicion, nombre: 'Tu ubicación', fuente: 'gps' } });
    }
    navigate('/rutas', { replace: true });
  };

  const elegirResultado = (r: Place) => {
    volarA({ lat: r.latitud, lon: r.longitud });
    elegir({ lat: r.latitud, lon: r.longitud, nombre: r.nombre, detalle: r.detalle ?? r.tipo }, 'busqueda');
  };

  useClickEnMapa(
    (p: PuntoTocado) => {
      setEligiendoEnMapa(false);
      if (p.nombre) return elegir({ lat: p.lat, lon: p.lon, nombre: p.nombre }, 'estacion');
      // Se nombra el punto con el lugar conocido más cercano; si falla, queda como «Punto en el mapa».
      api.reverse(p.lat, p.lon).then(
        (lugar) => elegir({ lat: p.lat, lon: p.lon, nombre: lugar.nombre }, 'mapa'),
        () => elegir({ lat: p.lat, lon: p.lon, nombre: 'Punto en el mapa' }, 'mapa'),
      );
    },
    eligiendoEnMapa,
    para === 'origen' ? 'Toca el mapa donde sales' : para === 'lugar' ? 'Toca el mapa en el lugar' : 'Toca el mapa a donde vas',
  );

  const usarMiUbicacion = async () => {
    setErrorPunto(null);
    const p: Punto | null = await ubicar();
    if (p) elegir({ ...p, nombre: 'Tu ubicación' }, 'gps');
  };

  const idResultados = 'resultados-busqueda';
  const sinTexto = busqueda.texto.trim().length < 2;

  return (
    <div className="pantalla">
      <Encabezado titulo={TITULOS[para]} volver={-1} />
      <form className="buscador" role="search" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="buscar-lugar" className="sr-only">
          Buscar un lugar de Cartagena
        </label>
        <Icon nombre="buscar" tamano={24} />
        <input
          id="buscar-lugar"
          ref={entrada}
          type="search"
          className="buscador__input"
          placeholder="Barrio, estación, sitio…"
          autoComplete="off"
          enterKeyHint="search"
          maxLength={80}
          value={busqueda.texto}
          onChange={(e) => {
            setErrorPunto(null);
            dispatch({ type: 'escribio', texto: e.target.value });
          }}
          aria-controls={idResultados}
          aria-describedby="buscar-ayuda"
        />
        {busqueda.texto && (
          <button type="button" className="buscador__limpiar" aria-label="Borrar la búsqueda" onClick={() => dispatch({ type: 'limpiar' })}>
            <Icon nombre="cerrar" tamano={20} />
          </button>
        )}
      </form>
      <p id="buscar-ayuda" className="nota">
        Escribe al menos 2 letras. No distingue tildes ni mayúsculas.
      </p>

      <div className="acciones__fila">
        {para !== 'lugar' && (
          <Boton variante="neutro" icono="ubicar" onClick={usarMiUbicacion} cargando={estadoGeo === 'buscando'}>
            {para === 'origen' ? 'Salir desde mi ubicación' : 'Mi ubicación'}
          </Boton>
        )}
        <Boton
          variante={eligiendoEnMapa ? 'primario' : 'neutro'}
          icono="tocar"
          aria-pressed={eligiendoEnMapa}
          onClick={() => setEligiendoEnMapa((v) => !v)}
        >
          {eligiendoEnMapa ? 'Toca el mapa…' : 'Elegir en el mapa'}
        </Boton>
      </div>
      {mensajeGeo(estadoGeo) && para !== 'lugar' && (
        <CajaInfo tono="aviso" icono="ubicar">
          {mensajeGeo(estadoGeo)}
        </CajaInfo>
      )}
      {errorPunto && (
        <CajaInfo tono="error" icono="aviso" role="alert">
          {errorPunto}
        </CajaInfo>
      )}

      <div id={idResultados} aria-live="polite" aria-busy={busqueda.status === 'loading'}>
        {sinTexto ? (
          conSesion &&
          lugares.lista.length > 0 && (
            <section aria-labelledby="titulo-guardados">
              <h2 id="titulo-guardados" className="seccion-titulo">
                Tus lugares
              </h2>
              <ul className="lista">
                {lugares.lista.map((l) => (
                  <li key={l.id}>
                    <button
                      type="button"
                      className="fila-resultado"
                      onClick={() => elegir({ lat: l.latitud, lon: l.longitud, nombre: l.nombre }, 'guardado')}
                    >
                      <Icon nombre={ICONO_DE_LUGAR[l.icono]} />
                      <span>
                        <strong>{l.nombre}</strong>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )
        ) : busqueda.status === 'loading' && busqueda.resultados.length === 0 ? (
          <p className="nota" role="status">
            <span className="girador" aria-hidden="true" /> Buscando «{busqueda.consulta}»…
          </p>
        ) : busqueda.status === 'error' ? (
          <ErrorConReintento mensaje={busqueda.error ?? 'No pudimos buscar.'} alReintentar={() => setIntento((n) => n + 1)} />
        ) : busqueda.status === 'ready' && busqueda.resultados.length === 0 ? (
          <CajaInfo icono="buscar">
            No encontramos «{busqueda.consulta}» en Cartagena. Prueba con otro nombre o elige el punto en el mapa.
          </CajaInfo>
        ) : (
          <ul className="lista lista--resultados" aria-label="Resultados">
            {busqueda.resultados.map((r) => (
              <li key={r.id ?? `${r.latitud},${r.longitud}`}>
                <button type="button" className="fila-resultado" onClick={() => elegirResultado(r)}>
                  <Icon nombre={r.tipo.startsWith('Estación') ? 'bus' : 'lugar'} />
                  <span>
                    <strong>{r.nombre}</strong>
                    <span className="texto-suave">{r.detalle ?? r.tipo}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
