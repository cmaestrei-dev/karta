/**
 * Geografía del lado del cliente. La cobertura es la misma caja que valida el backend
 * (backend/src/domain/geo.py · validar_cobertura): así el viajero sabe al instante si un punto sirve,
 * sin esperar a que el servidor responda 422.
 */
import type { BBox } from '../api/types';

export const COBERTURA = { latMin: 10.3, latMax: 10.5, lonMin: -75.6, lonMax: -75.4 } as const;
export const MENSAJE_FUERA_DE_COBERTURA = 'Fuera del área de cobertura: Karta funciona en Cartagena de Indias.';

/** Vista inicial: la troncal de Transcaribe entera, del Portal a Bocagrande. [lon, lat] */
export const CENTRO_CARTAGENA: [number, number] = [-75.5145, 10.4105];
/** Centro de las 19 estaciones: con 5 km de radio las abarca todas (ver /stops/nearby). */
export const CENTRO_ESTACIONES = { lat: 10.410151, lon: -75.512 } as const;

export interface Punto {
  lat: number;
  lon: number;
}

export function isFiniteCoord(lat: unknown, lon: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  );
}

export function enCobertura(lat: number, lon: number): boolean {
  return (
    isFiniteCoord(lat, lon) &&
    lat >= COBERTURA.latMin &&
    lat <= COBERTURA.latMax &&
    lon >= COBERTURA.lonMin &&
    lon <= COBERTURA.lonMax
  );
}

/** null si el punto sirve; si no, el mensaje para el viajero. */
export function validarCobertura(lat: number, lon: number): string | null {
  if (!isFiniteCoord(lat, lon)) return 'Elige un punto en el mapa.';
  return enCobertura(lat, lon) ? null : MENSAJE_FUERA_DE_COBERTURA;
}

const RADIO_TIERRA_M = 6_371_000;

/** Distancia en metros entre dos puntos (haversine): suficiente a escala de ciudad. */
export function distanciaM(a: Punto, b: Punto): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * RADIO_TIERRA_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Caja que encierra todas las coordenadas [lon, lat], o null si no hay. */
export function cajaDe(coords: [number, number][]): BBox | null {
  if (coords.length === 0) return null;
  let lonMin = Infinity;
  let latMin = Infinity;
  let lonMax = -Infinity;
  let latMax = -Infinity;
  for (const [lon, lat] of coords) {
    lonMin = Math.min(lonMin, lon);
    latMin = Math.min(latMin, lat);
    lonMax = Math.max(lonMax, lon);
    latMax = Math.max(latMax, lat);
  }
  return { lonMin, latMin, lonMax, latMax };
}

/**
 * La caja visible ampliada un poco y redondeada a ~100 m: mover el mapa unos metros no vuelve a pedir los
 * reportes, y los que están justo en el borde ya vienen cargados.
 */
export function cajaParaPedir(caja: BBox, margen = 0.15): BBox {
  const dLon = (caja.lonMax - caja.lonMin) * margen;
  const dLat = (caja.latMax - caja.latMin) * margen;
  const r = (v: number, hacia: 'abajo' | 'arriba') =>
    hacia === 'abajo' ? Math.floor(v * 1000) / 1000 : Math.ceil(v * 1000) / 1000;
  return {
    lonMin: Math.max(-180, r(caja.lonMin - dLon, 'abajo')),
    latMin: Math.max(-90, r(caja.latMin - dLat, 'abajo')),
    lonMax: Math.min(180, r(caja.lonMax + dLon, 'arriba')),
    latMax: Math.min(90, r(caja.latMax + dLat, 'arriba')),
  };
}

export function claveDeCaja(caja: BBox): string {
  return [caja.lonMin, caja.latMin, caja.lonMax, caja.latMax].map((v) => v.toFixed(3)).join(',');
}

/** ¿La caja `interior` está completamente dentro de `exterior`? */
export function cajaContiene(exterior: BBox, interior: BBox): boolean {
  return (
    interior.lonMin >= exterior.lonMin &&
    interior.latMin >= exterior.latMin &&
    interior.lonMax <= exterior.lonMax &&
    interior.latMax <= exterior.latMax
  );
}

/** «10.41234,-75.51234» → {lat, lon}; null si no es un punto válido. */
export function parsePunto(lat: string | null, lon: string | null): Punto | null {
  if (lat == null || lon == null) return null;
  const la = Number(lat);
  const lo = Number(lon);
  return isFiniteCoord(la, lo) ? { lat: la, lon: lo } : null;
}

/** Redondeo a 6 decimales (~10 cm), como guarda el backend. */
export function redondear(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}
