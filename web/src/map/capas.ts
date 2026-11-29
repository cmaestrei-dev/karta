/**
 * El estilo «Bahía» del mapa (el mismo JSON de la app Flutter: frontend/assets/mapa) y las capas que Karta
 * dibuja encima: la troncal, las estaciones y la ruta elegida (caminata punteada, bus del color de su ruta).
 */
import type { Feature, FeatureCollection, GeoJSON } from 'geojson';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import type { RouteGeometry, RouteOption, Stop } from '../api/types';
import { colorDeRuta } from '../domain/rutas';
import estiloClaro from './bahia_claro.json';
import estiloOscuro from './bahia_oscuro.json';

export type Tema = 'oscuro' | 'claro';
type Estilo = Exclude<Parameters<MapLibreMap['setStyle']>[0], string | null>;

export function estiloDe(tema: Tema): Estilo {
  return (tema === 'claro' ? estiloClaro : estiloOscuro) as unknown as Estilo;
}

/** Colores del mapa que no pueden ser variables CSS (los pinta WebGL). DESIGN.md · Mapa. */
export const COLORES: Record<Tema, { borde: string; troncal: string; texto: string; hoja: string; tierra: string }> = {
  oscuro: { borde: '#0B1621', troncal: '#2EC4B6', texto: '#EAF2F7', hoja: '#0F1C29', tierra: '#1E2C39' },
  claro: { borde: '#FFFFFF', troncal: '#0B6E6E', texto: '#0B1621', hoja: '#FFFFFF', tierra: '#EDF1F3' },
};

export const CAPA_ESTACIONES = 'k-estaciones';

type FC = FeatureCollection;
const vacia = (): FC => ({ type: 'FeatureCollection', features: [] });

export function troncalGeoJSON(rutas: RouteGeometry[]): FC {
  return {
    type: 'FeatureCollection',
    features: rutas.map((r) => ({
      type: 'Feature',
      properties: { codigo: r.codigo },
      geometry: { type: 'LineString', coordinates: r.geometria.coordinates },
    })),
  };
}

export function estacionesGeoJSON(estaciones: Stop[]): FC {
  return {
    type: 'FeatureCollection',
    features: estaciones.map((e) => ({
      type: 'Feature',
      properties: { id: e.id, nombre: e.nombre },
      geometry: { type: 'Point', coordinates: [e.longitud, e.latitud] },
    })),
  };
}

/** Los tramos de la opción elegida como líneas, y las paradas de los tramos en bus como puntos. */
export function rutaGeoJSON(opcion: RouteOption | null): { tramos: FC; paradas: FC } {
  if (!opcion) return { tramos: vacia(), paradas: vacia() };
  const tramos: Feature[] = [];
  const paradas: Feature[] = [];
  for (const t of opcion.tramos) {
    const color = t.modo === 'bus' ? colorDeRuta(t.tipo_ruta) : '#888888';
    if (t.geometria.coordinates.length >= 2) {
      tramos.push({
        type: 'Feature',
        properties: { modo: t.modo, color },
        geometry: { type: 'LineString', coordinates: t.geometria.coordinates },
      });
    }
    if (t.modo === 'bus') {
      for (const p of t.paradas) {
        paradas.push({
          type: 'Feature',
          properties: { color, nombre: p.nombre },
          geometry: { type: 'Point', coordinates: [p.longitud, p.latitud] },
        });
      }
    }
  }
  return { tramos: { type: 'FeatureCollection', features: tramos }, paradas: { type: 'FeatureCollection', features: paradas } };
}

/** Todas las coordenadas de una opción, para encuadrarla. */
export function coordenadasDe(opcion: RouteOption): [number, number][] {
  return opcion.tramos.flatMap((t) => t.geometria.coordinates as [number, number][]);
}

/** Agrega las fuentes y capas de Karta (después de cada carga de estilo, porque setStyle las borra). */
export function agregarCapas(mapa: MapLibreMap, tema: Tema): void {
  const c = COLORES[tema];
  const fuente = (id: string) => {
    if (!mapa.getSource(id)) mapa.addSource(id, { type: 'geojson', data: vacia() });
  };
  ['k-troncal', 'k-ruta', 'k-paradas', 'k-estaciones'].forEach(fuente);
  const capa = (spec: Parameters<MapLibreMap['addLayer']>[0]) => {
    if (!mapa.getLayer(spec.id)) mapa.addLayer(spec);
  };
  const ancho = (z11: number, z16: number) =>
    ['interpolate', ['linear'], ['zoom'], 11, z11, 16, z16] as unknown as number;

  capa({
    id: 'k-troncal-borde',
    type: 'line',
    source: 'k-troncal',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': c.borde, 'line-width': ancho(5, 10) },
  });
  capa({
    id: 'k-troncal',
    type: 'line',
    source: 'k-troncal',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': c.troncal, 'line-width': ancho(2.5, 6) },
  });
  capa({
    id: 'k-ruta-caminata',
    type: 'line',
    source: 'k-ruta',
    filter: ['==', ['get', 'modo'], 'caminata'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': c.texto, 'line-width': 5, 'line-dasharray': [0.1, 2] },
  });
  capa({
    id: 'k-ruta-bus-halo',
    type: 'line',
    source: 'k-ruta',
    filter: ['==', ['get', 'modo'], 'bus'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': c.borde, 'line-width': 11 },
  });
  capa({
    id: 'k-ruta-bus',
    type: 'line',
    source: 'k-ruta',
    filter: ['==', ['get', 'modo'], 'bus'],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 6 },
  });
  capa({
    id: CAPA_ESTACIONES,
    type: 'circle',
    source: 'k-estaciones',
    paint: {
      'circle-radius': ancho(3.5, 8),
      'circle-color': c.hoja,
      'circle-stroke-color': c.troncal,
      'circle-stroke-width': 2.5,
    },
  });
  capa({
    id: 'k-paradas',
    type: 'circle',
    source: 'k-paradas',
    paint: { 'circle-radius': 5, 'circle-color': '#FFFFFF', 'circle-stroke-color': ['get', 'color'], 'circle-stroke-width': 3 },
  });
  capa({
    id: 'k-estaciones-nombres',
    type: 'symbol',
    source: 'k-estaciones',
    minzoom: 13.5,
    layout: {
      'text-field': ['get', 'nombre'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 12,
      'text-offset': [0, 1.1],
      'text-anchor': 'top',
      'text-optional': true,
    },
    paint: { 'text-color': c.texto, 'text-halo-color': c.tierra, 'text-halo-width': 1.5 },
  });
}

export function ponerDatos(mapa: MapLibreMap, fuente: string, datos: GeoJSON): void {
  (mapa.getSource(fuente) as GeoJSONSource | undefined)?.setData(datos);
}
