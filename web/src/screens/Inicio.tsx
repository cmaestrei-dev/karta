/** Inicio: «¿A dónde vas?», los lugares guardados, las estaciones cerca y los reportes del área del mapa. */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api/karta';
import type { SavedPlace, Stop } from '../api/types';
import { Icon, type NombreIcono } from '../components/Icon';
import { CapsulaRuta, ErrorConReintento, Esqueleto, Ilustracion, Vacio } from '../components/ui';
import { haceCuanto, metros, nombreDeTipo, resumenDetalles, buscarTipo } from '../domain/format';
import { useMapa } from '../map/MapContext';
import { useSesion } from '../session/SessionContext';
import { useGeo, usePlan, useReportes } from '../state/AppState';
import { useLugares } from '../state/LugaresContext';
import { useIrA } from './comun';

export const ICONO_DE_LUGAR: Record<SavedPlace['icono'], NombreIcono> = {
  casa: 'casa',
  trabajo: 'trabajo',
  estudio: 'estudio',
  favorito: 'favorito',
};

export function Inicio() {
  const navigate = useNavigate();
  const { conSesion } = useSesion();
  const { estado: lugares } = useLugares();
  const irA = useIrA();
  const { plan } = usePlan();
  useEffect(() => {
    document.title = 'Karta · Cartagena en Transcaribe';
  }, []);

  return (
    <div className="pantalla">
      <div className="marca-karta">
        <span className="marca-karta__logo" aria-hidden="true">
          <Icon nombre="lugar" tamano={22} />
        </span>
        <span>
          <strong>Karta</strong> · Cartagena en Transcaribe
        </span>
      </div>
      <h1 className="sr-only" tabIndex={-1}>
        Inicio
      </h1>
      <button type="button" className="campo-destino" onClick={() => navigate('/buscar?para=destino')}>
        <Icon nombre="buscar" tamano={26} />
        <span>¿A dónde vas?</span>
      </button>

      {conSesion && lugares.lista.length > 0 && (
        <nav className="accesos" aria-label="Tus lugares guardados">
          {lugares.lista.map((l) => (
            <button key={l.id} type="button" className="acceso" onClick={() => irA(l)}>
              <Icon nombre={ICONO_DE_LUGAR[l.icono]} tamano={19} />
              {l.nombre}
            </button>
          ))}
          <button type="button" className="acceso acceso--cuadrado" onClick={() => navigate('/lugares')} aria-label="Editar tus lugares">
            <Icon nombre="editar" tamano={19} />
          </button>
        </nav>
      )}
      {(!conSesion || lugares.lista.length === 0) && (
        <nav className="accesos" aria-label="Atajos">
          <button type="button" className="acceso" onClick={() => navigate('/lugares')}>
            <Icon nombre="guardar" tamano={19} />
            Guarda tu casa o tu trabajo
          </button>
        </nav>
      )}

      {plan.destino && plan.peticion.status === 'success' && (
        <button type="button" className="tarjeta tarjeta--accion" onClick={() => navigate('/rutas')}>
          <Icon nombre="ir" />
          <span>
            <strong>Seguir con tu viaje</strong>
            <span className="texto-suave"> a {plan.destino.nombre}</span>
          </span>
          <Icon nombre="chevron" />
        </button>
      )}

      <EstacionesCerca />
      <ReportesDelArea />
    </div>
  );
}

function EstacionesCerca() {
  const { posicion, estado } = useGeo();
  const navigate = useNavigate();
  const [estaciones, setEstaciones] = useState<Stop[] | null>(null);

  useEffect(() => {
    if (!posicion || estado !== 'ok') return;
    const controller = new AbortController();
    api.nearbyStops(posicion.lat, posicion.lon, 1500, 3, controller.signal).then(setEstaciones, () => setEstaciones([]));
    return () => controller.abort();
  }, [posicion, estado]);

  if (!estaciones || estaciones.length === 0) return null;
  return (
    <section aria-labelledby="titulo-cerca">
      <h2 id="titulo-cerca" className="seccion-titulo">
        Cerca de ti
      </h2>
      <ul className="lista">
        {estaciones.map((e) => (
          <li key={e.id}>
            <button
              type="button"
              className="tarjeta fila-estacion"
              onClick={() =>
                navigate(`/punto?${new URLSearchParams({ lat: String(e.latitud), lon: String(e.longitud), nombre: `Estación ${e.nombre}` })}`)
              }
            >
              <span className="fila-estacion__icono">
                <Icon nombre="bus" />
              </span>
              <span className="fila-estacion__textos">
                <strong>Estación {e.nombre}</strong>
                <span className="texto-suave cifras">
                  {metros(e.caminata_m)} · {e.caminata_min} min a pie
                </span>
                <span className="capsulas">
                  {e.rutas.slice(0, 6).map((r) => (
                    <CapsulaRuta key={r} codigo={r} />
                  ))}
                  {e.rutas.length > 6 && <span className="texto-suave">+{e.rutas.length - 6} más</span>}
                </span>
              </span>
              <Icon nombre="chevron" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ReportesDelArea() {
  const { vigentes, mapa, catalogo, recargar } = useReportes();
  const navigate = useNavigate();
  const { volarA } = useMapa();
  const visibles = vigentes.slice(0, 12);

  return (
    <section aria-labelledby="titulo-reportes">
      <h2 id="titulo-reportes" className="seccion-titulo">
        Lo que reporta la comunidad
      </h2>
      {mapa.status === 'loading' && mapa.cargadoEn === null ? (
        <Esqueleto filas={3} alto={72} />
      ) : mapa.status === 'error' && vigentes.length === 0 ? (
        <ErrorConReintento mensaje={mapa.error ?? 'No pudimos cargar los reportes.'} alReintentar={recargar} />
      ) : vigentes.length === 0 ? (
        <Vacio icono="megafono" titulo="Nada reportado en esta zona del mapa.">
          Si ves algo en tu recorrido, cuéntalo con el botón <strong>Reportar</strong>.
        </Vacio>
      ) : (
        <ul className="lista">
          {visibles.map((r) => {
            const resumen = resumenDetalles(buscarTipo(catalogo, r.tipo), r.detalles);
            return (
              <li key={r.id}>
                <button
                  type="button"
                  className="tarjeta fila-reporte"
                  onClick={() => {
                    volarA({ lat: r.latitud, lon: r.longitud }, 16);
                    navigate(`/reportes/${r.id}`);
                  }}
                >
                  <Ilustracion tipo={r.tipo} grupo={r.grupo} tamano={48} />
                  <span className="fila-reporte__textos">
                    <strong>{nombreDeTipo(catalogo, r.tipo)}</strong>
                    {resumen && <span className="fila-reporte__resumen">{resumen}</span>}
                    <span className="texto-suave">
                      {r.lugar ?? 'Cartagena'} · {haceCuanto(r.creado_en)}
                    </span>
                  </span>
                  {r.votos_si > 0 && (
                    <span className="contador" aria-label={`${r.votos_si} confirmaciones`}>
                      <Icon nombre="pulgar" tamano={14} />
                      {r.votos_si}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {vigentes.length > visibles.length && (
        <p className="nota">Hay {vigentes.length - visibles.length} reportes más en el mapa: acerca el mapa a una zona para verlos.</p>
      )}
      <p className="nota">
        <Icon nombre="tocar" tamano={16} /> Toca el mapa para elegir un punto, o una estación para ir hasta ella.
      </p>
    </section>
  );
}
