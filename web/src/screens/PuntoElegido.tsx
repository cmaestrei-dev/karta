/** Un punto tocado en el mapa: cómo llegar, salir desde ahí, reportar o guardarlo. */
import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Boton, CajaInfo, Encabezado } from '../components/ui';
import { parsePunto, validarCobertura } from '../domain/geo';
import { useMarcasEnMapa, useMapa } from '../map/MapContext';
import { usePlan } from '../state/AppState';
import { useIrA, useNombreDelPunto } from './comun';

export function PuntoElegido() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const punto = parsePunto(params.get('lat'), params.get('lon'));
  const conocido = params.get('nombre');
  const { nombre, cargando } = useNombreDelPunto(punto, conocido);
  const { volarA } = useMapa();
  const { dispatch } = usePlan();
  const irA = useIrA();
  const fuera = punto ? validarCobertura(punto.lat, punto.lon) : 'Elige un punto en el mapa.';
  const titulo = nombre ?? (cargando ? 'Buscando el nombre…' : 'Punto en el mapa');

  useMarcasEnMapa('punto', punto ? [{ id: 'punto', ...punto, tipo: 'elegido', etiqueta: titulo }] : []);
  const lat = punto?.lat;
  const lon = punto?.lon;
  useEffect(() => {
    if (lat !== undefined && lon !== undefined) volarA({ lat, lon });
  }, [lat, lon, volarA]);

  if (!punto) {
    return (
      <div className="pantalla">
        <Encabezado titulo="Punto en el mapa" volver="/" />
        <CajaInfo>Toca el mapa para elegir un punto.</CajaInfo>
      </div>
    );
  }

  const q = new URLSearchParams({ lat: String(punto.lat), lon: String(punto.lon) });
  if (nombre) q.set('nombre', nombre);
  const fuente = conocido?.startsWith('Estación') ? 'estacion' : 'mapa';

  return (
    <div className="pantalla">
      <Encabezado titulo={titulo} subtitulo={fuera ? undefined : 'Toca otro punto del mapa para cambiarlo.'} volver="/" />
      {fuera ? (
        <CajaInfo tono="error" icono="aviso" role="alert">
          {fuera}
        </CajaInfo>
      ) : (
        <div className="acciones">
          <Boton icono="ir" bloque onClick={() => irA({ latitud: punto.lat, longitud: punto.lon, nombre: nombre ?? 'Punto en el mapa' }, fuente)}>
            Cómo llegar aquí
          </Boton>
          <Boton
            variante="neutro"
            icono="origen"
            bloque
            onClick={() => {
              dispatch({ type: 'origen', punto: { ...punto, nombre: nombre ?? 'Punto en el mapa', fuente } });
              navigate('/rutas');
            }}
          >
            Salir desde aquí
          </Boton>
          <div className="acciones__fila">
            <Boton variante="contorno" icono="megafono" onClick={() => navigate(`/reportar?${q}`)}>
              Reportar aquí
            </Boton>
            <Boton variante="contorno" icono="guardar" onClick={() => navigate(`/lugares/nuevo?${q}`)}>
              Guardar lugar
            </Boton>
          </div>
        </div>
      )}
    </div>
  );
}
