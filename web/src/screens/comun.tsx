/** Lógica compartida por varias pantallas: ir a un lugar, nombrar un punto del mapa, manejar errores de acciones. */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api/karta';
import { enCobertura, type Punto } from '../domain/geo';
import { useAviso } from '../components/feedback';
import { mensajeDeAccion } from '../session/SessionContext';
import { useGeo, usePlan } from '../state/AppState';
import type { PuntoDeViaje } from '../state/plan';

/** «Ir» a un lugar: lo pone de destino, sale desde tu ubicación si se conoce y abre las rutas sugeridas. */
export function useIrA() {
  const navigate = useNavigate();
  const { dispatch, plan } = usePlan();
  const { posicion, estado } = useGeo();
  return useCallback(
    (lugar: { latitud: number; longitud: number; nombre: string }, fuente: PuntoDeViaje['fuente'] = 'guardado') => {
      dispatch({ type: 'destino', punto: { lat: lugar.latitud, lon: lugar.longitud, nombre: lugar.nombre, fuente } });
      if (!plan.origen && posicion && estado === 'ok') {
        dispatch({ type: 'origen', punto: { ...posicion, nombre: 'Tu ubicación', fuente: 'gps' } });
      }
      navigate('/rutas');
    },
    [dispatch, navigate, plan.origen, posicion, estado],
  );
}

const nombres = new Map<string, string>();

/**
 * El nombre del punto tocado («Cerca de Centro Comercial San Felipe»), con /places/reverse. Se guarda en memoria
 * para no volver a pedirlo.
 */
export function useNombreDelPunto(punto: Punto | null, conocido?: string | null): { nombre: string | null; cargando: boolean } {
  const clave = punto ? `${punto.lat.toFixed(5)},${punto.lon.toFixed(5)}` : '';
  const [nombre, setNombre] = useState<string | null>(conocido ?? nombres.get(clave) ?? null);
  const [cargando, setCargando] = useState(false);

  useEffect(() => {
    if (conocido) {
      setNombre(conocido);
      return;
    }
    if (!punto || !enCobertura(punto.lat, punto.lon)) {
      setNombre(null);
      return;
    }
    const guardado = nombres.get(clave);
    if (guardado) {
      setNombre(guardado);
      return;
    }
    const controller = new AbortController();
    setCargando(true);
    setNombre(null);
    api.reverse(punto.lat, punto.lon, controller.signal).then(
      (p) => {
        nombres.set(clave, p.nombre);
        setNombre(p.nombre);
        setCargando(false);
      },
      () => {
        if (!controller.signal.aborted) setCargando(false);
      },
    );
    return () => controller.abort();
    // `punto` se identifica por su clave
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, conocido]);

  return { nombre, cargando };
}

/** Muestra el error de una acción (salvo si el viajero la canceló) como aviso. */
export function useErrorDeAccion() {
  const aviso = useAviso();
  return useCallback(
    (error: unknown) => {
      const mensaje = mensajeDeAccion(error);
      if (mensaje) aviso(mensaje, { tono: 'error' });
    },
    [aviso],
  );
}

export function puntoEnTexto(p: Punto): string {
  return `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;
}
