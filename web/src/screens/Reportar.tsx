/**
 * Reportar (POST /incidents/): 1) qué está pasando (tipos por grupo), 2) sus preguntas y dónde. La ubicación es
 * la tuya (GPS), un punto del mapa o el que venía elegido; se valida dentro de Cartagena antes de enviar.
 * Sin sesión, se abre la cuenta invisible (con el aviso de privacidad) justo al enviar.
 */
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '../api/errors';
import { api } from '../api/karta';
import type { TipoReporte } from '../api/types';
import { useAviso } from '../components/feedback';
import { Icon } from '../components/Icon';
import { Boton, CajaInfo, Encabezado, ErrorConReintento, Esqueleto, Ilustracion } from '../components/ui';
import { colorDeGrupo } from '../domain/catalog';
import { fraseDeEnvio, vigenciaEnPalabras } from '../domain/format';
import { parsePunto, redondear, validarCobertura, type Punto } from '../domain/geo';
import { limpiarDetalles, sinErrores, validarReporte, type Errores } from '../domain/validation';
import { useCuentaRegresiva } from '../hooks/useCuentaRegresiva';
import { useClickEnMapa, useMapa, useMarcasEnMapa } from '../map/MapContext';
import { esCancelado, useSesion } from '../session/SessionContext';
import { mensajeGeo, useGeo, useReportes } from '../state/AppState';
import { useAlturaHoja } from './AppShell';
import { CamposDelTipo, erroresDelServidor, useRutasCerca, useTodasLasRutas } from './CamposReporte';
import { useNombreDelPunto } from './comun';

type Fuente = 'gps' | 'mapa' | 'elegido' | 'centro';
interface PuntoDelReporte extends Punto {
  fuente: Fuente;
}

export function Reportar() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const aviso = useAviso();
  const { catalogo, errorCatalogo, cargarCatalogo, agregar } = useReportes();
  const { posicion, estado: estadoGeo, ubicar } = useGeo();
  const { conSesionYPolitica, registrada } = useSesion();
  const { mapa } = useMapa();
  useAlturaHoja('alta');

  const [punto, setPunto] = useState<PuntoDelReporte | null>(() => {
    const elegido = parsePunto(params.get('lat'), params.get('lon'));
    if (elegido) return { ...elegido, fuente: 'elegido' };
    if (posicion && estadoGeo === 'ok') return { ...posicion, fuente: 'gps' };
    return null;
  });
  const [tipo, setTipo] = useState<TipoReporte | null>(null);
  const [grupo, setGrupo] = useState('servicio');
  const [respuestas, setRespuestas] = useState<Record<string, string>>({});
  const [errores, setErrores] = useState<Errores>({});
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const espera = useCuentaRegresiva(error?.retryAfter ?? null, error);
  const formulario = useRef<HTMLFormElement>(null);

  const nombreConocido = punto?.fuente === 'elegido' ? params.get('nombre') : null;
  const { nombre: lugar } = useNombreDelPunto(punto, nombreConocido);
  const llevaRuta = tipo?.campos.some((c) => c.tipo === 'ruta') ?? false;
  const rutasCerca = useRutasCerca(llevaRuta ? punto : null);
  const todasLasRutas = useTodasLasRutas(llevaRuta);
  const rutasConocidas = useMemo(() => new Set((todasLasRutas ?? []).map((r) => r.codigo)), [todasLasRutas]);

  useMarcasEnMapa('reporte', punto ? [{ id: 'reporte', lat: punto.lat, lon: punto.lon, tipo: 'reporte', etiqueta: 'Aquí va el reporte' }] : []);
  useClickEnMapa(
    (p) => {
      setPunto({ lat: p.lat, lon: p.lon, fuente: 'mapa' });
      setErrores(({ ubicacion: _quitado, ...resto }) => resto);
    },
    true,
    punto ? null : 'Toca el mapa donde está pasando',
  );

  const fueraDeCobertura = punto ? validarCobertura(punto.lat, punto.lon) : null;
  const textoLugar = !punto
    ? 'Elige dónde está pasando'
    : fueraDeCobertura
      ? 'Fuera de Cartagena'
      : `${punto.fuente === 'gps' ? 'Aquí, donde estás' : 'En el punto elegido'}${lugar ? `: ${lugar}` : ''}`;

  const usarMiUbicacion = async () => {
    const p = await ubicar();
    if (p) {
      setPunto({ ...p, fuente: 'gps' });
      setErrores(({ ubicacion: _quitado, ...resto }) => resto);
    }
  };
  const usarCentroDelMapa = () => {
    if (!mapa) return;
    const c = mapa.getCenter();
    setPunto({ lat: c.lat, lon: c.lng, fuente: 'centro' });
  };

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (!tipo) return;
    const encontrados = validarReporte(tipo, respuestas, punto, rutasConocidas);
    setErrores(encontrados);
    setError(null);
    if (!sinErrores(encontrados) || !punto) {
      // Lleva el foco al primer campo con error.
      requestAnimationFrame(() => formulario.current?.querySelector<HTMLElement>('[aria-invalid="true"], .pregunta--error input')?.focus());
      return;
    }
    setEnviando(true);
    try {
      const creado = await conSesionYPolitica(() =>
        api.createIncident({
          tipo: tipo.clave,
          detalles: limpiarDetalles(tipo, respuestas),
          latitud: redondear(punto.lat),
          longitud: redondear(punto.lon),
        }),
      );
      agregar(creado);
      aviso(
        creado.por_confirmar
          ? 'Listo: tu reporte queda por confirmar hasta que otro viajero lo vea. Con cuenta, sale al instante.'
          : 'Listo: tu reporte ya está en el mapa para los viajeros cercanos.',
        { tono: 'exito' },
      );
      navigate(`/reportes/${creado.id}`, { replace: true });
    } catch (err) {
      if (esCancelado(err)) return;
      if (err instanceof ApiError) {
        if (Object.keys(err.fieldErrors).length) setErrores(erroresDelServidor(err.fieldErrors));
        setError(err);
      } else {
        setError(new ApiError('unknown', 'No pudimos enviar el reporte.'));
      }
    } finally {
      setEnviando(false);
    }
  };

  // ------------------------------------------------ paso 1: qué está pasando
  if (!tipo) {
    return (
      <div className="pantalla">
        <Encabezado titulo="¿Qué está pasando?" subtitulo={textoLugar} volver={-1} />
        <Ubicacion
          punto={punto}
          fuera={fueraDeCobertura}
          estadoGeo={estadoGeo}
          alUsarMiUbicacion={usarMiUbicacion}
          alUsarCentro={usarCentroDelMapa}
          error={errores.ubicacion}
        />
        {errorCatalogo && !catalogo ? (
          <ErrorConReintento mensaje={errorCatalogo} alReintentar={cargarCatalogo} />
        ) : !catalogo ? (
          <Esqueleto filas={3} alto={110} />
        ) : (
          catalogo.map((g) => (
            <section key={g.clave} className="grupo-reporte" aria-labelledby={`grupo-${g.clave}`}>
              <h2 id={`grupo-${g.clave}`} className="grupo-reporte__titulo">
                <span className="grupo-reporte__punto" style={{ background: colorDeGrupo(g.clave).pleno }} aria-hidden="true" />
                {g.nombre}
              </h2>
              <ul className="grid-tipos">
                {g.tipos.map((t) => (
                  <li key={t.clave}>
                    <button
                      type="button"
                      className="celda-tipo"
                      onClick={() => {
                        setTipo(t);
                        setGrupo(g.clave);
                        setRespuestas({});
                        setErrores({});
                        setError(null);
                      }}
                    >
                      <Ilustracion tipo={t.clave} grupo={g.clave} tamano={64} />
                      <span>{t.nombre}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    );
  }

  // ------------------------------------------------ paso 2: los detalles
  const frase = fraseDeEnvio(tipo, respuestas);
  return (
    <form ref={formulario} className="pantalla" onSubmit={enviar} noValidate>
      <Encabezado titulo={tipo.nombre} subtitulo={textoLugar} volver={() => setTipo(null)} />
      <div className="tipo-elegido">
        <Ilustracion tipo={tipo.clave} grupo={grupo} tamano={60} />
        <Boton variante="texto" onClick={() => setTipo(null)}>
          Cambiar el tipo
        </Boton>
      </div>

      <CamposDelTipo
        tipo={tipo}
        respuestas={respuestas}
        alResponder={(clave, valor) => {
          setRespuestas((r) => ({ ...r, [clave]: valor }));
          setErrores(({ [clave]: _quitado, ...resto }) => resto);
        }}
        errores={errores}
        rutasCerca={rutasCerca}
        todasLasRutas={todasLasRutas}
      />

      <Ubicacion
        punto={punto}
        fuera={fueraDeCobertura}
        estadoGeo={estadoGeo}
        alUsarMiUbicacion={usarMiUbicacion}
        alUsarCentro={usarCentroDelMapa}
        error={errores.ubicacion}
      />

      <CajaInfo icono="reloj">
        Si nadie lo confirma, desaparece en {vigenciaEnPalabras(tipo.vigencia_min)}. Otros viajeros cerca lo verán con tu
        alias{registrada ? '' : ' («Viajero sin cuenta»)'}.
      </CajaInfo>

      {errores._ && (
        <CajaInfo tono="error" icono="aviso" role="alert">
          {errores._}
        </CajaInfo>
      )}
      {error && !errores._ && (
        <CajaInfo tono="error" icono="aviso" role="alert">
          {espera > 0 ? `Demasiados reportes seguidos. Podrás reportar de nuevo en ${espera} s.` : error.message}
        </CajaInfo>
      )}
      {!sinErrores(errores) && !errores._ && (
        <p className="campo__error" role="alert">
          Revisa lo que está marcado arriba.
        </p>
      )}

      <Boton type="submit" bloque cargando={enviando} disabled={espera > 0} className="btn--reportar">
        {espera > 0 ? `Espera ${espera} s` : `Reportar: ${frase}`}
      </Boton>
    </form>
  );
}

function Ubicacion({
  punto,
  fuera,
  estadoGeo,
  alUsarMiUbicacion,
  alUsarCentro,
  error,
}: {
  punto: PuntoDelReporte | null;
  fuera: string | null;
  estadoGeo: ReturnType<typeof useGeo>['estado'];
  alUsarMiUbicacion: () => void;
  alUsarCentro: () => void;
  error?: string;
}) {
  const mensaje = mensajeGeo(estadoGeo);
  return (
    <fieldset className={['pregunta', (error || fuera) && 'pregunta--error'].filter(Boolean).join(' ')}>
      <legend className="pregunta__titulo">¿Dónde?</legend>
      <p className="texto-suave">
        <Icon nombre="tocar" tamano={18} /> {punto ? 'Toca el mapa para mover el reporte.' : 'Toca el mapa donde está pasando, o:'}
      </p>
      <div className="acciones__fila">
        <Boton variante="neutro" icono="ubicar" onClick={alUsarMiUbicacion} cargando={estadoGeo === 'buscando'}>
          Mi ubicación
        </Boton>
        {!punto && (
          <Boton variante="contorno" icono="lugar" onClick={alUsarCentro}>
            Centro del mapa
          </Boton>
        )}
      </div>
      {mensaje && estadoGeo !== 'ok' && <p className="nota">{mensaje}</p>}
      {(fuera || error) && (
        <p className="campo__error" role="alert">
          <Icon nombre="info" tamano={16} /> {fuera ?? error}
        </p>
      )}
    </fieldset>
  );
}
