/**
 * El mapa MapLibre a pantalla completa: estilo «Bahía», troncal y estaciones de Transcaribe, reportes de la
 * comunidad (pines con la ilustración de su tipo), la ruta elegida, las marcas de cada pantalla y tu ubicación.
 *
 * Los pines y las marcas son botones HTML (Marker de MapLibre): se pueden enfocar con el teclado y el lector de
 * pantalla dice qué son. La lista de reportes también está en el panel, para quien no usa el mapa.
 */
import { Map as MapLibreMap, Marker, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api/karta';
import type { Incident, RouteGeometry, Stop } from '../api/types';
import { colorDeGrupo, grupoValido, ilustracionDe } from '../domain/catalog';
import { etiquetaDeReporte } from '../domain/format';
import { CENTRO_CARTAGENA, CENTRO_ESTACIONES } from '../domain/geo';
import { useGeo, useReportes, useTema } from '../state/AppState';
import {
  agregarCapas,
  CAPA_ESTACIONES,
  COLORES,
  estacionesGeoJSON,
  estiloDe,
  ponerDatos,
  rutaGeoJSON,
  troncalGeoJSON,
} from './capas';
import { movimientoReducido, useMapa, type Marca } from './MapContext';

setWorkerUrl(workerUrl);

const TRONCAL: [[number, number], [number, number]] = [
  [-75.556, 10.388],
  [-75.468, 10.431],
];

function rellenoInicial() {
  const ancho = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const alto = typeof window !== 'undefined' ? window.innerHeight : 768;
  if (ancho >= 900) return { top: 90, bottom: 60, left: Math.min(500, ancho / 2), right: 60 };
  return { top: 80, bottom: Math.round(alto * 0.46) + 16, left: 20, right: 20 };
}

export function MapView() {
  const contenedor = useRef<HTMLDivElement>(null);
  const { mapa, setMapa, despacharClick, ruta } = useMapa();
  const { tema } = useTema();
  const { areaVisible } = useReportes();
  const [versionEstilo, setVersionEstilo] = useState(0);
  const [troncal, setTroncal] = useState<RouteGeometry[] | null>(null);
  const [estaciones, setEstaciones] = useState<Stop[] | null>(null);
  const temaInicial = useRef(tema);
  const temaActual = useRef(tema);
  const areaRef = useRef(areaVisible);
  const clickRef = useRef(despacharClick);
  useEffect(() => {
    areaRef.current = areaVisible;
    clickRef.current = despacharClick;
  });

  // Crear el mapa una sola vez.
  useEffect(() => {
    if (!contenedor.current) return;
    const m = new MapLibreMap({
      container: contenedor.current,
      style: estiloDe(temaInicial.current),
      // Al abrir se ve la troncal entera (Portal → Bocagrande), en lo que el panel deja libre.
      bounds: TRONCAL,
      fitBoundsOptions: { padding: rellenoInicial() },
      center: CENTRO_CARTAGENA,
      minZoom: 10,
      maxZoom: 18.5,
      maxBounds: [
        [-75.85, 10.15],
        [-75.2, 10.65],
      ],
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      fadeDuration: movimientoReducido() ? 0 : 300,
      locale: { 'Map.Title': 'Mapa de Cartagena' },
    });
    m.touchZoomRotate.disableRotation();
    m.keyboard.disableRotation();

    const avisarArea = () => {
      const b = m.getBounds();
      areaRef.current({ lonMin: b.getWest(), latMin: b.getSouth(), lonMax: b.getEast(), latMax: b.getNorth() });
    };
    m.on('style.load', () => {
      agregarCapas(m, temaActual.current);
      setVersionEstilo((v) => v + 1);
    });
    m.on('load', avisarArea);
    m.on('moveend', avisarArea);
    m.on('click', (e) => {
      // Un toque sobre un pin o una marca lo maneja ese botón, no el mapa.
      if ((e.originalEvent.target as Element | null)?.closest?.('.pin-raiz, .marca, .tu-ubicacion')) return;
      const [estacion] = m.queryRenderedFeatures(e.point, { layers: [CAPA_ESTACIONES] });
      if (estacion && estacion.geometry.type === 'Point') {
        const [lon, lat] = estacion.geometry.coordinates;
        clickRef.current({ lat, lon, nombre: `Estación ${String(estacion.properties?.nombre ?? '')}` });
        return;
      }
      clickRef.current({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    });
    m.on('mouseenter', CAPA_ESTACIONES, () => (m.getCanvas().style.cursor = 'pointer'));
    m.on('mouseleave', CAPA_ESTACIONES, () => (m.getCanvas().style.cursor = ''));
    setMapa(m);
    return () => {
      setMapa(null);
      m.remove();
    };
  }, [setMapa]);

  // Cambiar de tema cambia el estilo (las capas propias se vuelven a agregar en style.load).
  const estiloAplicado = useRef(tema);
  useEffect(() => {
    temaActual.current = tema;
    if (!mapa || estiloAplicado.current === tema) return;
    estiloAplicado.current = tema;
    mapa.setStyle(estiloDe(tema), { diff: false });
  }, [mapa, tema]);

  // Troncal y estaciones: datos de referencia, una sola vez.
  useEffect(() => {
    api.routes('troncal').then(setTroncal, () => setTroncal([]));
    api.nearbyStops(CENTRO_ESTACIONES.lat, CENTRO_ESTACIONES.lon, 5000, 20).then(setEstaciones, () => setEstaciones([]));
  }, []);

  useEffect(() => {
    if (!mapa || versionEstilo === 0) return;
    ponerDatos(mapa, 'k-troncal', troncalGeoJSON(troncal ?? []));
    ponerDatos(mapa, 'k-estaciones', estacionesGeoJSON(estaciones ?? []));
  }, [mapa, versionEstilo, troncal, estaciones]);

  useEffect(() => {
    if (!mapa || versionEstilo === 0) return;
    const { tramos, paradas } = rutaGeoJSON(ruta);
    ponerDatos(mapa, 'k-ruta', tramos);
    ponerDatos(mapa, 'k-paradas', paradas);
    // Con una ruta a la vista, la troncal se apaga para que la ruta se lea.
    if (mapa.getLayer('k-troncal')) mapa.setPaintProperty('k-troncal', 'line-opacity', ruta ? 0.3 : 1);
    if (mapa.getLayer('k-troncal-borde')) mapa.setPaintProperty('k-troncal-borde', 'line-opacity', ruta ? 0.3 : 1);
  }, [mapa, versionEstilo, ruta]);

  return (
    <>
      <div
        ref={contenedor}
        className="mapa"
        style={{ background: COLORES[tema].tierra }}
        role="region"
        aria-label="Mapa de Cartagena con la troncal de Transcaribe y los reportes de la comunidad"
      />
      {mapa && <PinesDeReportes />}
      {mapa && <MarcasEnMapa />}
      {mapa && <TuUbicacion />}
    </>
  );
}

// ------------------------------------------------------------------ pines de reportes

function crearPin(r: Incident, etiqueta: string, alTocar: () => void): HTMLElement {
  const raiz = document.createElement('div');
  raiz.className = 'pin-raiz';
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = `pin pin--${grupoValido(r.grupo)}`;
  boton.style.setProperty('--color-grupo', colorDeGrupo(r.grupo).pleno);
  boton.setAttribute('aria-label', etiqueta);
  boton.title = etiqueta;
  const burbuja = document.createElement('span');
  burbuja.className = 'pin__burbuja';
  const src = ilustracionDe(r.tipo);
  if (src) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = '';
    burbuja.appendChild(img);
  }
  const punta = document.createElement('span');
  punta.className = 'pin__punta';
  boton.append(burbuja, punta);
  if (r.votos_si > 0) {
    const cuenta = document.createElement('span');
    cuenta.className = 'pin__cuenta';
    cuenta.textContent = String(r.votos_si);
    boton.appendChild(cuenta);
  }
  if (r.por_confirmar) boton.classList.add('pin--por-confirmar');
  boton.addEventListener('click', (e) => {
    e.stopPropagation();
    alTocar();
  });
  raiz.appendChild(boton);
  return raiz;
}

function PinesDeReportes() {
  const { mapa, ruta } = useMapa();
  const { vigentes, catalogo } = useReportes();
  const navigate = useNavigate();
  const pines = useRef(new Map<string, { marker: Marker; firma: string }>());

  useEffect(() => {
    if (!mapa) return;
    const vistos = new Set<string>();
    for (const r of vigentes) {
      vistos.add(r.id);
      const etiqueta = etiquetaDeReporte(catalogo, r);
      const firma = `${r.tipo}|${r.grupo}|${r.votos_si}|${r.por_confirmar}|${etiqueta}`;
      const actual = pines.current.get(r.id);
      if (actual && actual.firma === firma) continue;
      actual?.marker.remove();
      const marker = new Marker({ element: crearPin(r, etiqueta, () => navigate(`/reportes/${r.id}`)), anchor: 'bottom' })
        .setLngLat([r.longitud, r.latitud])
        .addTo(mapa);
      pines.current.set(r.id, { marker, firma });
    }
    for (const [id, p] of pines.current) {
      if (!vistos.has(id)) {
        p.marker.remove();
        pines.current.delete(id);
      }
    }
  }, [mapa, vigentes, catalogo, navigate]);

  useEffect(() => {
    for (const { marker } of pines.current.values()) marker.getElement().classList.toggle('pin-raiz--atenuado', ruta !== null);
  }, [ruta, vigentes]);

  useEffect(() => {
    const actuales = pines.current;
    return () => {
      for (const p of actuales.values()) p.marker.remove();
      actuales.clear();
    };
  }, []);
  return null;
}

// ------------------------------------------------------------------ marcas de las pantallas

const ICONO_MARCA: Record<Marca['tipo'], string> = {
  origen: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" fill="currentColor"/></svg>',
  destino:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>',
  elegido:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>',
  reporte:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>',
  lugar:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M17 3H7c-1.1 0-1.99.9-1.99 2L5 21l7-3 7 3V5c0-1.1-.9-2-2-2z"/></svg>',
};

function MarcasEnMapa() {
  const { mapa, marcas } = useMapa();
  const vivas = useRef(new Map<string, { marker: Marker; firma: string }>());

  useEffect(() => {
    if (!mapa) return;
    const vistas = new Set<string>();
    for (const m of marcas) {
      vistas.add(m.id);
      const firma = `${m.tipo}|${m.etiqueta}`;
      const actual = vivas.current.get(m.id);
      if (actual && actual.firma === firma) {
        actual.marker.setLngLat([m.lon, m.lat]);
        continue;
      }
      actual?.marker.remove();
      const raiz = document.createElement('div');
      raiz.className = `marca marca--${m.tipo}`;
      raiz.setAttribute('role', 'img');
      raiz.setAttribute('aria-label', m.etiqueta);
      raiz.title = m.etiqueta;
      raiz.innerHTML = `<span class="marca__icono">${ICONO_MARCA[m.tipo]}</span>`;
      const marker = new Marker({ element: raiz, anchor: m.tipo === 'origen' ? 'center' : 'bottom' })
        .setLngLat([m.lon, m.lat])
        .addTo(mapa);
      vivas.current.set(m.id, { marker, firma });
    }
    for (const [id, v] of vivas.current) {
      if (!vistas.has(id)) {
        v.marker.remove();
        vivas.current.delete(id);
      }
    }
  }, [mapa, marcas]);

  useEffect(() => {
    const actuales = vivas.current;
    return () => {
      for (const v of actuales.values()) v.marker.remove();
      actuales.clear();
    };
  }, []);
  return null;
}

// ------------------------------------------------------------------ tu ubicación

function TuUbicacion() {
  const { mapa } = useMapa();
  const { posicion } = useGeo();
  const marker = useRef<Marker | null>(null);

  useEffect(() => {
    if (!mapa || !posicion) return;
    if (!marker.current) {
      const el = document.createElement('div');
      el.className = 'tu-ubicacion';
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', 'Tu ubicación');
      el.innerHTML = '<span class="tu-ubicacion__onda"></span><span class="tu-ubicacion__punto"></span>';
      marker.current = new Marker({ element: el }).setLngLat([posicion.lon, posicion.lat]).addTo(mapa);
    } else {
      marker.current.setLngLat([posicion.lon, posicion.lat]);
    }
  }, [mapa, posicion]);

  useEffect(
    () => () => {
      marker.current?.remove();
      marker.current = null;
    },
    [],
  );
  return null;
}
