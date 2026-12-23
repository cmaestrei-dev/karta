/**
 * Rutas sugeridas (POST /routes/suggest): origen y destino, criterio (rápida, segura, sin transbordo) y hora de
 * salida; las opciones con duración, caminata, transbordos, riesgo y rutas; la elegida se dibuja en el mapa.
 * Y el paso a paso de una opción: dónde caminar, en qué estación y módulo subir, hacia dónde y dónde bajarse.
 */
import { useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import type { Criterio, RouteOption, Tramo } from '../api/types';
import { Icon } from '../components/Icon';
import {
  Boton,
  BotonIcono,
  CajaInfo,
  CapsulaRuta,
  Chips,
  Encabezado,
  ErrorConReintento,
  Esqueleto,
  InsigniaRiesgo,
} from '../components/ui';
import { horaColombia, metros, minutos } from '../domain/format';
import { colorDeRuta } from '../domain/rutas';
import { coordenadasDe } from '../map/capas';
import { useMapa, useMarcasEnMapa, useRutaEnMapa, type Marca } from '../map/MapContext';
import { mensajeGeo, useGeo, usePlan } from '../state/AppState';
import { ahoraEnColombia, opcionElegida, validarPlan, type PlanState } from '../state/plan';
import { useAlturaHoja } from './AppShell';

const CRITERIOS: { valor: Criterio; etiqueta: string }[] = [
  { valor: 'rapida', etiqueta: 'Más rápida' },
  { valor: 'segura', etiqueta: 'Más segura' },
  { valor: 'sin_transbordo', etiqueta: 'Sin transbordo' },
];

function marcasDelPlan(plan: PlanState): Marca[] {
  const marcas: Marca[] = [];
  if (plan.origen) marcas.push({ id: 'origen', lat: plan.origen.lat, lon: plan.origen.lon, tipo: 'origen', etiqueta: `Origen: ${plan.origen.nombre}` });
  if (plan.destino) marcas.push({ id: 'destino', lat: plan.destino.lat, lon: plan.destino.lon, tipo: 'destino', etiqueta: `Destino: ${plan.destino.nombre}` });
  return marcas;
}

/** Los códigos de ruta de una opción, en orden, con sus alternativas: [["T102","T101"], ["X105"]]. */
function rutasDe(o: RouteOption): { codigo: string; tipo: string | null; alternativas: string[] }[] {
  return o.tramos
    .filter((t) => t.modo === 'bus' && t.ruta)
    .map((t) => ({ codigo: t.ruta as string, tipo: t.tipo_ruta, alternativas: t.alternativas }));
}

export function Rutas() {
  const navigate = useNavigate();
  const { plan, dispatch, buscarRutas } = usePlan();
  const { estado: estadoGeo, posicion, ubicar } = useGeo();
  const { encuadrar } = useMapa();
  const errores = validarPlan(plan);
  const valido = Object.keys(errores).length === 0;
  const [eligiendoHora, setEligiendoHora] = useState(plan.salida !== null);
  const elegida = opcionElegida(plan);

  useMarcasEnMapa('plan', marcasDelPlan(plan));
  useRutaEnMapa(elegida);

  // Pedir las rutas cuando el plan está completo y cambió algo.
  useEffect(() => {
    if (valido && plan.peticion.status === 'idle') buscarRutas();
  }, [valido, plan.peticion.status, buscarRutas]);

  // Encuadrar la opción elegida (o los dos puntos mientras tanto).
  const firmaEncuadre = elegida ? `${plan.peticion.status}-${plan.elegida}` : `${plan.origen?.lat}-${plan.destino?.lat}`;
  useEffect(() => {
    if (elegida) encuadrar(coordenadasDe(elegida));
    else {
      const puntos = [plan.origen, plan.destino].filter(Boolean).map((p) => [p!.lon, p!.lat] as [number, number]);
      if (puntos.length) encuadrar(puntos, 15);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firmaEncuadre, encuadrar]);

  const usarMiUbicacion = async () => {
    const p = posicion && estadoGeo === 'ok' ? posicion : await ubicar();
    if (p) dispatch({ type: 'origen', punto: { ...p, nombre: 'Tu ubicación', fuente: 'gps' } });
  };

  const peticion = plan.peticion;
  return (
    <div className="pantalla">
      <Encabezado titulo="Rutas sugeridas" volver="/" />

      <div className="tarjeta extremos">
        <div className="extremos__filas">
          <button type="button" className="extremo" onClick={() => navigate('/buscar?para=origen')}>
            <span className="extremo__icono extremo__icono--origen" aria-hidden="true" />
            <span className="extremo__textos">
              <span className="extremo__etiqueta">Desde</span>
              <span className={plan.origen ? 'extremo__valor' : 'extremo__valor extremo__valor--vacio'}>
                {plan.origen?.nombre ?? 'Elige el punto de partida'}
              </span>
            </span>
          </button>
          <span className="extremos__divisor" aria-hidden="true" />
          <button type="button" className="extremo" onClick={() => navigate('/buscar?para=destino')}>
            <span className="extremo__icono extremo__icono--destino" aria-hidden="true">
              <Icon nombre="lugar" tamano={18} />
            </span>
            <span className="extremo__textos">
              <span className="extremo__etiqueta">Hasta</span>
              <span className={plan.destino ? 'extremo__valor' : 'extremo__valor extremo__valor--vacio'}>
                {plan.destino?.nombre ?? '¿A dónde vas?'}
              </span>
            </span>
          </button>
        </div>
        <BotonIcono icono="intercambiar" etiqueta="Intercambiar origen y destino" onClick={() => dispatch({ type: 'intercambiar' })} disabled={!plan.origen && !plan.destino} />
      </div>

      {!plan.origen && (
        <div className="acciones">
          <Boton variante="neutro" icono="ubicar" bloque onClick={usarMiUbicacion} cargando={estadoGeo === 'buscando'}>
            Salir desde mi ubicación
          </Boton>
          {mensajeGeo(estadoGeo) && (
            <CajaInfo tono="aviso" icono="ubicar">
              {mensajeGeo(estadoGeo)}
            </CajaInfo>
          )}
        </div>
      )}
      {(errores.origen || errores.destino) && plan.origen && plan.destino && (
        <CajaInfo tono="error" icono="aviso" role="alert">
          {errores.origen ?? errores.destino}
        </CajaInfo>
      )}

      <Chips
        nombre="criterio"
        leyenda="Ordenar por"
        opciones={CRITERIOS}
        valor={plan.criterio}
        alCambiar={(criterio) => dispatch({ type: 'criterio', criterio })}
      />

      <fieldset className="pregunta">
        <legend className="pregunta__titulo">Salida</legend>
        <div className="chips">
          <label className={['chip', !eligiendoHora && 'chip--elegido'].filter(Boolean).join(' ')}>
            <input
              type="radio"
              className="sr-only"
              name="salida"
              checked={!eligiendoHora}
              onChange={() => {
                setEligiendoHora(false);
                dispatch({ type: 'salida', salida: null });
              }}
            />
            Ahora
          </label>
          <label className={['chip', eligiendoHora && 'chip--elegido'].filter(Boolean).join(' ')}>
            <input
              type="radio"
              className="sr-only"
              name="salida"
              checked={eligiendoHora}
              onChange={() => {
                setEligiendoHora(true);
                dispatch({ type: 'salida', salida: plan.salida ?? ahoraEnColombia() });
              }}
            />
            <Icon nombre="reloj" tamano={20} /> Otra hora
          </label>
        </div>
        {eligiendoHora && (
          <div className="campo">
            <label htmlFor="hora-salida" className="campo__etiqueta">
              Fecha y hora de salida (hora de Colombia)
            </label>
            <input
              id="hora-salida"
              type="datetime-local"
              className="campo__input"
              value={plan.salida ?? ''}
              onChange={(e) => dispatch({ type: 'salida', salida: e.target.value || null })}
              aria-invalid={errores.salida ? true : undefined}
            />
            {errores.salida && <p className="campo__error">{errores.salida}</p>}
          </div>
        )}
      </fieldset>

      <section aria-labelledby="titulo-opciones" aria-busy={peticion.status === 'loading'}>
        <h2 id="titulo-opciones" className="seccion-titulo">
          Opciones
        </h2>
        {!valido ? (
          <CajaInfo icono="ir">Elige de dónde sales y a dónde vas para ver cómo llegar.</CajaInfo>
        ) : peticion.status === 'loading' || peticion.status === 'idle' ? (
          <>
            <p className="sr-only" role="status">
              Buscando rutas…
            </p>
            <Esqueleto filas={3} alto={118} />
          </>
        ) : peticion.status === 'error' ? (
          <ErrorConReintento mensaje={peticion.error} alReintentar={buscarRutas} />
        ) : peticion.data.opciones.length === 0 ? (
          <SinOpciones
            aviso={peticion.data.aviso}
            motivo={peticion.data.motivo_del_aviso}
            nota={peticion.data.nota}
            alCambiarHora={() => {
              setEligiendoHora(true);
              dispatch({ type: 'salida', salida: plan.salida ?? ahoraEnColombia() });
            }}
            alSinTransbordo={plan.criterio === 'sin_transbordo' ? () => dispatch({ type: 'criterio', criterio: 'rapida' }) : undefined}
          />
        ) : (
          <>
            {peticion.data.aviso && (
              <CajaInfo tono="aviso" icono="aviso">
                {peticion.data.aviso}
              </CajaInfo>
            )}
            <div className="opciones" role="group" aria-label="Opciones de ruta">
              {peticion.data.opciones.map((o, i) => (
                <TarjetaOpcion
                  key={`${o.resumen}-${i}`}
                  opcion={o}
                  elegida={plan.elegida === i}
                  alElegir={() => dispatch({ type: 'elegir', indice: i })}
                  alVerPasos={() => navigate(`/rutas/${i}`)}
                />
              ))}
            </div>
            <p className="nota">
              Salida {horaColombia(peticion.data.salida)}. {peticion.data.nota}
            </p>
            <p className="nota nota--fuente">{peticion.data.fuente}</p>
          </>
        )}
      </section>
    </div>
  );
}

function SinOpciones({
  aviso,
  motivo,
  nota,
  alCambiarHora,
  alSinTransbordo,
}: {
  aviso: string | null;
  motivo: string | null;
  nota: string;
  alCambiarHora: () => void;
  alSinTransbordo?: () => void;
}) {
  const horario = motivo === 'horario';
  return (
    <div className="estado">
      <span className="estado__icono">
        <Icon nombre={horario ? 'reloj' : 'bus'} tamano={28} />
      </span>
      <p className="estado__titulo">{horario ? 'Transcaribe no opera a esta hora' : 'No encontramos una ruta en bus'}</p>
      <p className="estado__texto">{aviso ?? nota}</p>
      {horario && (
        <Boton variante="neutro" icono="reloj" onClick={alCambiarHora}>
          Cambiar la hora de salida
        </Boton>
      )}
      {alSinTransbordo && (
        <Boton variante="neutro" icono="bus" onClick={alSinTransbordo}>
          Permitir un transbordo
        </Boton>
      )}
    </div>
  );
}

function TarjetaOpcion({
  opcion,
  elegida,
  alElegir,
  alVerPasos,
}: {
  opcion: RouteOption;
  elegida: boolean;
  alElegir: () => void;
  alVerPasos: () => void;
}) {
  const rutas = rutasDe(opcion);
  const espera = opcion.tramos.reduce((s, t) => s + (t.espera_min || 0), 0);
  return (
    <div className={['opcion-ruta', elegida && 'opcion-ruta--elegida'].filter(Boolean).join(' ')}>
      <button type="button" aria-pressed={elegida} className="opcion-ruta__principal" onClick={alElegir}>
        <span className="opcion-ruta__minutos cifras">{minutos(opcion.tiempo_total_min)}</span>
        <span className="opcion-ruta__rutas">
          {rutas.length === 0 ? (
            <span className="opcion-ruta__apie">
              <Icon nombre="caminar" tamano={18} /> A pie
            </span>
          ) : (
            rutas.map((r, i) => (
              <span key={`${r.codigo}-${i}`} className="opcion-ruta__tramo">
                {i > 0 && <Icon nombre="chevron" tamano={16} />}
                <CapsulaRuta codigo={r.codigo} tipo={r.tipo} />
                {r.alternativas.length > 0 && <span className="texto-suave"> o {r.alternativas.join(', ')}</span>}
              </span>
            ))
          )}
        </span>
        <span className="opcion-ruta__meta cifras">
          <Icon nombre="caminar" tamano={16} /> {metros(opcion.distancia_caminata_m)} a pie
          {rutas.length > 0 && (
            <>
              {' · '}
              {opcion.transbordos === 0 ? 'sin transbordo' : `${opcion.transbordos} transbordo`}
              {espera > 0 && ` · espera ~${espera} min`}
            </>
          )}
        </span>
        <InsigniaRiesgo nivel={opcion.riesgo.nivel} reportes={opcion.riesgo.total_incidentes} />
      </button>
      {elegida && (
        <Boton variante="texto" icono="chevron" onClick={alVerPasos} className="opcion-ruta__pasos">
          Ver paso a paso
        </Boton>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ paso a paso

export function DetalleRuta() {
  const { indice } = useParams();
  const navigate = useNavigate();
  const { plan, dispatch } = usePlan();
  const { encuadrar } = useMapa();
  const i = Number(indice);
  const opcion = plan.peticion.status === 'success' ? plan.peticion.data.opciones[i] : undefined;
  useAlturaHoja('media');
  useMarcasEnMapa('plan', marcasDelPlan(plan));
  useRutaEnMapa(opcion ?? null);

  useEffect(() => {
    if (opcion && plan.elegida !== i) dispatch({ type: 'elegir', indice: i });
  }, [opcion, plan.elegida, i, dispatch]);
  useEffect(() => {
    if (opcion) encuadrar(coordenadasDe(opcion));
  }, [opcion, encuadrar]);

  const pasos = useMemo(() => (opcion ? opcion.tramos : []), [opcion]);
  if (!opcion) return <Navigate to="/rutas" replace />;

  const rutas = rutasDe(opcion);
  return (
    <div className="pantalla">
      <Encabezado
        titulo={`${minutos(opcion.tiempo_total_min)} · ${rutas.length ? rutas.map((r) => r.codigo).join(' y ') : 'a pie'}`}
        subtitulo={`${plan.origen?.nombre ?? ''} → ${plan.destino?.nombre ?? ''}`}
        volver="/rutas"
      />
      <div className="resumen-ruta">
        <InsigniaRiesgo nivel={opcion.riesgo.nivel} reportes={opcion.riesgo.total_incidentes} />
        <span className="texto-suave cifras">
          {metros(opcion.distancia_caminata_m)} a pie · {opcion.transbordos === 0 ? 'sin transbordo' : `${opcion.transbordos} transbordo`}
        </span>
      </div>
      <ol className="pasos">
        <li className="paso paso--extremo">
          <span className="paso__icono paso__icono--origen" aria-hidden="true" />
          <div className="paso__texto">
            <strong>Sales de {plan.origen?.nombre ?? 'tu punto de partida'}</strong>
          </div>
        </li>
        {pasos.map((t, k) => (
          <Paso key={k} tramo={t} />
        ))}
        <li className="paso paso--extremo">
          <span className="paso__icono paso__icono--destino" aria-hidden="true">
            <Icon nombre="lugar" tamano={18} />
          </span>
          <div className="paso__texto">
            <strong>Llegas a {plan.destino?.nombre ?? 'tu destino'}</strong>
          </div>
        </li>
      </ol>
      <p className="nota">Los tiempos son estimaciones con velocidades promedio; no hay llegadas de buses en tiempo real.</p>
      <Boton variante="neutro" icono="atras" bloque onClick={() => navigate('/rutas')}>
        Ver otras opciones
      </Boton>
    </div>
  );
}

function Paso({ tramo: t }: { tramo: Tramo }) {
  if (t.modo === 'caminata') {
    return (
      <li className="paso paso--caminata">
        <span className="paso__icono" aria-hidden="true">
          <Icon nombre="caminar" tamano={20} />
        </span>
        <div className="paso__texto">
          <strong>
            Camina {metros(t.distancia_m)} hasta {t.hasta}
          </strong>
          <span className="texto-suave cifras">{minutos(t.duracion_min)} a pie</span>
          {t.indicacion && <span className="paso__indicacion">{t.indicacion}</span>}
        </div>
      </li>
    );
  }
  const color = colorDeRuta(t.tipo_ruta);
  return (
    <li className="paso paso--bus" style={{ '--color-ruta': color } as React.CSSProperties}>
      <span className="paso__icono" aria-hidden="true">
        <Icon nombre="bus" tamano={20} />
      </span>
      <div className="paso__texto">
        <strong className="paso__subir">
          Toma el <CapsulaRuta codigo={t.ruta ?? '?'} tipo={t.tipo_ruta} grande />
          {t.alternativas.length > 0 && <span> o {t.alternativas.join(', ')}</span>}
          {t.hacia && <span> hacia {t.hacia}</span>}
        </strong>
        <span>
          En {t.desde}
          {t.modulo && (
            <>
              {' · '}
              <strong>módulo {t.modulo}</strong>
            </>
          )}
          {t.lado_del_modulo && <> · vagón hacia {t.lado_del_modulo}</>}
        </span>
        {t.espera_min > 0 && <span className="texto-suave cifras">Espera típica: ~{t.espera_min} min</span>}
        {t.advertencia && (
          <CajaInfo tono="aviso" icono="aviso">
            {t.advertencia}
          </CajaInfo>
        )}
        {t.aviso_buseta && (
          <CajaInfo tono="aviso" icono="aviso">
            {t.aviso_buseta}
          </CajaInfo>
        )}
        <span className="texto-suave cifras">
          Viaja {minutos(t.duracion_min)} · {metros(t.distancia_m)}
          {t.paradas.length > 0 && ` · ${t.paradas.length} ${t.paradas.length === 1 ? 'parada' : 'paradas'}`}
        </span>
        {t.paradas.length > 1 && (
          <details className="paradas">
            <summary>Ver las paradas</summary>
            <ol>
              {t.paradas.map((p, i) => (
                <li key={`${p.nombre}-${i}`}>{p.nombre}</li>
              ))}
            </ol>
          </details>
        )}
        <strong className="paso__bajar">Bájate en {t.hasta}</strong>
      </div>
    </li>
  );
}
