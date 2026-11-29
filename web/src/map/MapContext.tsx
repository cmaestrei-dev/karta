/**
 * El mapa es uno solo y vive detrás de todas las pantallas. Cada pantalla le dice qué mostrar encima
 * (marcas de origen/destino, la ruta elegida) y qué hacer cuando lo tocan (elegir destino, ubicar un reporte...)
 * con los hooks de abajo; al salir de la pantalla, lo suyo se quita solo.
 */
import type { Map as MapLibreMap, PaddingOptions } from 'maplibre-gl';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { RouteOption } from '../api/types';
import { cajaDe, type Punto } from '../domain/geo';

export type TipoMarca = 'origen' | 'destino' | 'elegido' | 'reporte' | 'lugar';

export interface Marca {
  id: string;
  lat: number;
  lon: number;
  tipo: TipoMarca;
  etiqueta: string;
}

export interface PuntoTocado extends Punto {
  /** Si se tocó una estación, su nombre. */
  nombre?: string;
}

type ManejadorClick = (p: PuntoTocado) => void;

interface MapaApi {
  mapa: MapLibreMap | null;
  setMapa: (m: MapLibreMap | null) => void;
  marcas: Marca[];
  ponerMarcas: (clave: string, marcas: Marca[] | null) => void;
  ruta: RouteOption | null;
  ponerRuta: (r: RouteOption | null) => void;
  ayuda: string | null;
  ponerAyuda: (t: string | null) => void;
  registrarClick: (fn: ManejadorClick) => () => void;
  /** Lo que hace el mapa al tocarlo cuando ninguna pantalla pidió otra cosa. */
  ponerClickPorDefecto: (fn: ManejadorClick | null) => void;
  despacharClick: (p: PuntoTocado) => void;
  encuadrar: (coords: [number, number][], maxZoom?: number) => void;
  volarA: (p: Punto, zoom?: number) => void;
  setRelleno: (fn: () => PaddingOptions) => void;
}

const MapaContext = createContext<MapaApi | null>(null);

export function useMapa(): MapaApi {
  const ctx = useContext(MapaContext);
  if (!ctx) throw new Error('useMapa fuera de MapaProvider');
  return ctx;
}

export function movimientoReducido(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function MapaProvider({ children }: { children: ReactNode }) {
  const [mapa, setMapa] = useState<MapLibreMap | null>(null);
  const [porClave, setPorClave] = useState<Record<string, Marca[]>>({});
  const [ruta, ponerRuta] = useState<RouteOption | null>(null);
  const [ayuda, ponerAyuda] = useState<string | null>(null);
  const manejadores = useRef<ManejadorClick[]>([]);
  const porDefecto = useRef<ManejadorClick | null>(null);
  const relleno = useRef<() => PaddingOptions>(() => ({ top: 80, bottom: 40, left: 40, right: 40 }));

  const ponerMarcas = useCallback((clave: string, marcas: Marca[] | null) => {
    setPorClave((actual) => {
      if (!marcas || marcas.length === 0) {
        if (!(clave in actual)) return actual;
        const copia = { ...actual };
        delete copia[clave];
        return copia;
      }
      return { ...actual, [clave]: marcas };
    });
  }, []);

  const registrarClick = useCallback((fn: ManejadorClick) => {
    manejadores.current.push(fn);
    return () => {
      manejadores.current = manejadores.current.filter((f) => f !== fn);
    };
  }, []);

  const ponerClickPorDefecto = useCallback((fn: ManejadorClick | null) => {
    porDefecto.current = fn;
  }, []);

  // El último que se registró manda (la pantalla de más arriba); sin ninguno, el de por defecto.
  const despacharClick = useCallback((p: PuntoTocado) => {
    (manejadores.current.at(-1) ?? porDefecto.current)?.(p);
  }, []);

  const encuadrar = useCallback(
    (coords: [number, number][], maxZoom = 16) => {
      const caja = cajaDe(coords);
      if (!mapa || !caja) return;
      mapa.fitBounds(
        [
          [caja.lonMin, caja.latMin],
          [caja.lonMax, caja.latMax],
        ],
        { padding: relleno.current(), maxZoom, duration: movimientoReducido() ? 0 : 700 },
      );
    },
    [mapa],
  );

  const volarA = useCallback(
    (p: Punto, zoom?: number) => {
      if (!mapa) return;
      mapa.easeTo({
        center: [p.lon, p.lat],
        zoom: zoom ?? Math.max(mapa.getZoom(), 15),
        padding: relleno.current(),
        duration: movimientoReducido() ? 0 : 700,
      });
    },
    [mapa],
  );

  const setRelleno = useCallback((fn: () => PaddingOptions) => {
    relleno.current = fn;
  }, []);

  const marcas = useMemo(() => Object.values(porClave).flat(), [porClave]);

  const valor = useMemo<MapaApi>(
    () => ({
      mapa,
      setMapa,
      marcas,
      ponerMarcas,
      ruta,
      ponerRuta,
      ayuda,
      ponerAyuda,
      registrarClick,
      ponerClickPorDefecto,
      despacharClick,
      encuadrar,
      volarA,
      setRelleno,
    }),
    [mapa, marcas, ponerMarcas, ruta, ayuda, registrarClick, ponerClickPorDefecto, despacharClick, encuadrar, volarA, setRelleno],
  );
  return <MapaContext.Provider value={valor}>{children}</MapaContext.Provider>;
}

// ------------------------------------------------------------------ hooks para las pantallas

/** Muestra estas marcas mientras la pantalla esté abierta. */
export function useMarcasEnMapa(clave: string, marcas: Marca[]): void {
  const { ponerMarcas } = useMapa();
  const firma = JSON.stringify(marcas);
  useEffect(() => {
    ponerMarcas(clave, JSON.parse(firma) as Marca[]);
    return () => ponerMarcas(clave, null);
  }, [clave, firma, ponerMarcas]);
}

/** Mientras `activo`, tocar el mapa llama a `fn` (y se muestra `ayuda` sobre el mapa). */
export function useClickEnMapa(fn: ManejadorClick, activo = true, ayuda: string | null = null): void {
  const { registrarClick, ponerAyuda } = useMapa();
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    if (!activo) return;
    const quitar = registrarClick((p) => ref.current(p));
    ponerAyuda(ayuda);
    return () => {
      quitar();
      ponerAyuda(null);
    };
  }, [activo, ayuda, registrarClick, ponerAyuda]);
}

/** Dibuja la opción de ruta mientras la pantalla esté abierta. */
export function useRutaEnMapa(opcion: RouteOption | null): void {
  const { ponerRuta } = useMapa();
  useEffect(() => {
    ponerRuta(opcion);
    return () => ponerRuta(null);
  }, [opcion, ponerRuta]);
}
