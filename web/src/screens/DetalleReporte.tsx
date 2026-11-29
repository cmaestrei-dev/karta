/**
 * Detalle de un reporte (GET /incidents/{id}): qué es, dónde, hace cuánto, quién lo reportó y la pregunta de la
 * comunidad «¿Sigue ahí?» (voto optimista: cambia al instante y se deshace si el servidor dice que no).
 * Si es tuyo: Editar (PATCH /incidents/{id}) y Retirar (DELETE /incidents/{id}), con confirmación.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError, errorMessage, isApiError } from '../api/errors';
import { api } from '../api/karta';
import { useAviso, useConfirmar } from '../components/feedback';
import { Icon } from '../components/Icon';
import { Boton, CajaInfo, Cargando, Encabezado, ErrorConReintento, Ilustracion, Vacio } from '../components/ui';
import { colorDeGrupo, grupoValido } from '../domain/catalog';
import { buscarTipo, haceCuanto, nombreDeTipo, quedaVisible, resumenDetalles } from '../domain/format';
import { detallesCambiaron, limpiarDetalles, sinErrores, validarReporte, type Errores } from '../domain/validation';
import { useMapa } from '../map/MapContext';
import { esCancelado, useSesion } from '../session/SessionContext';
import { useReportes } from '../state/AppState';
import { detalleInicial, detalleReducer } from '../state/incidents';
import { useAlturaHoja } from './AppShell';
import { CamposDelTipo, erroresDelServidor, useRutasCerca, useTodasLasRutas } from './CamposReporte';
import { useErrorDeAccion } from './comun';

/** Carga el detalle; un 404 quiere decir que venció o lo retiraron, y se quita del mapa. */
function useDetalle(id: string) {
  const [estado, dispatch] = useReducer(detalleReducer, detalleInicial);
  const { retirar } = useReportes();
  const { state: sesion } = useSesion();

  const cargar = useCallback(
    (signal?: AbortSignal) => {
      dispatch({ type: 'cargando', id });
      api.incident(id, signal).then(
        (data) => dispatch({ type: 'cargado', data }),
        (e) => {
          if (signal?.aborted) return;
          if (isApiError(e, 'not_found')) {
            dispatch({ type: 'no_existe', error: e.message });
            retirar(id);
          } else dispatch({ type: 'fallo', error: errorMessage(e) });
        },
      );
    },
    [id, retirar],
  );

  // Se recarga también al cambiar de sesión (es_mio y mi_voto dependen de quién mira).
  useEffect(() => {
    const controller = new AbortController();
    cargar(controller.signal);
    return () => controller.abort();
  }, [cargar, sesion.token]);

  return { estado, dispatch, cargar };
}

export function DetalleReporte() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const aviso = useAviso();
  const confirmar = useConfirmar();
  const mostrarError = useErrorDeAccion();
  const { catalogo, agregar, retirar } = useReportes();
  const { conSesionYPolitica } = useSesion();
  const { volarA } = useMapa();
  const { estado, dispatch, cargar } = useDetalle(id);
  const [retirando, setRetirando] = useState(false);
  const d = estado.data;

  const yaCentrado = useRef<string | null>(null);
  useEffect(() => {
    if (d && yaCentrado.current !== d.id) {
      yaCentrado.current = d.id;
      volarA({ lat: d.latitud, lon: d.longitud }, 16);
    }
  }, [d, volarA]);

  const votar = async (sigue: boolean) => {
    if (!d) return;
    dispatch({ type: 'votar', sigue });
    try {
      const r = await conSesionYPolitica(() => api.vote(d.id, sigue));
      dispatch({ type: 'voto_ok', incidente: r.incidente, retirado: r.retirado, sigue });
      if (r.retirado) {
        retirar(d.id);
        aviso('Gracias: con tu respuesta lo quitamos del mapa.', { tono: 'exito' });
      } else {
        agregar(r.incidente);
        aviso(sigue ? 'Gracias por confirmar: el reporte sigue visible más tiempo.' : 'Gracias por avisar.', { tono: 'exito' });
      }
    } catch (e) {
      dispatch({ type: 'revertir', error: esCancelado(e) ? '' : errorMessage(e) });
      // Si ya había votado (409) o es suyo (403), se recarga para mostrar lo que dice el servidor.
      if (isApiError(e, 'conflict') || isApiError(e, 'forbidden')) cargar();
    }
  };

  const agradecer = async () => {
    if (!d) return;
    dispatch({ type: 'agradecer' });
    try {
      const r = await conSesionYPolitica(() => api.thanks(d.id));
      dispatch({ type: 'gracias_ok', incidente: r });
    } catch (e) {
      dispatch({ type: 'revertir', error: esCancelado(e) ? '' : errorMessage(e) });
    }
  };

  const retirarReporte = async () => {
    if (!d) return;
    const si = await confirmar({
      titulo: '¿Retirar tu reporte?',
      mensaje: 'Dejará de verse en el mapa para todos. No se puede deshacer.',
      confirmar: 'Retirar',
      peligro: true,
    });
    if (!si) return;
    setRetirando(true);
    try {
      await conSesionYPolitica(() => api.deleteIncident(d.id));
      retirar(d.id);
      aviso('Retiraste tu reporte del mapa.', { tono: 'exito' });
      navigate('/', { replace: true });
    } catch (e) {
      if (isApiError(e, 'not_found')) {
        retirar(d.id);
        navigate('/', { replace: true });
      }
      mostrarError(e);
    } finally {
      setRetirando(false);
    }
  };

  if (estado.status === 'loading' && !d) {
    return (
      <div className="pantalla">
        <Encabezado titulo="Reporte" volver="/" />
        <Cargando texto="Cargando el reporte…" />
      </div>
    );
  }
  if (estado.status === 'gone') {
    return (
      <div className="pantalla">
        <Encabezado titulo="Reporte" volver="/" />
        <Vacio icono="reloj" titulo="Este reporte ya no está vigente.">
          Venció o la comunidad lo retiró. Lo quitamos del mapa.
        </Vacio>
      </div>
    );
  }
  if (!d) {
    return (
      <div className="pantalla">
        <Encabezado titulo="Reporte" volver="/" />
        <ErrorConReintento mensaje={estado.error ?? 'No pudimos cargar el reporte.'} alReintentar={() => cargar()} />
      </div>
    );
  }

  const tipo = buscarTipo(catalogo, d.tipo);
  const resumen = resumenDetalles(tipo, d.detalles);
  const color = colorDeGrupo(d.grupo).pleno;
  const editable = (tipo?.campos.length ?? 0) > 0;

  return (
    <div className="pantalla">
      <Encabezado titulo={nombreDeTipo(catalogo, d.tipo)} subtitulo={`${d.lugar ?? 'Cartagena'} · ${haceCuanto(d.creado_en)}`} volver="/" />
      <div className="detalle-reporte__cabeza">
        <Ilustracion tipo={d.tipo} grupo={d.grupo} tamano={68} />
        <div>
          {resumen && <p className="detalle-reporte__resumen">{resumen}</p>}
          {d.por_confirmar && (
            <p className="etiqueta-suave">
              <Icon nombre="info" tamano={16} /> Por confirmar: lo reportó alguien sin cuenta.
            </p>
          )}
        </div>
      </div>

      <CajaInfo icono="persona">
        Lo reportó <strong>{d.reportado_por_alias}</strong> · nivel {d.nivel_autor}
        <br />
        <span className="cifras">
          {d.votos_si === 1 ? '1 persona lo confirmó' : `${d.votos_si} personas lo confirmaron`}
          {(d.gracias ?? 0) > 0 && ` · ${d.gracias} gracias`}
        </span>
      </CajaInfo>

      {d.es_mio ? (
        <>
          <CajaInfo tono="exito" icono="check">
            Es tu reporte. Si algo cambió, corrígelo; si ya no pasa, retíralo.
          </CajaInfo>
          <div className="acciones__fila">
            {editable && (
              <Boton variante="neutro" icono="editar" onClick={() => navigate(`/reportes/${d.id}/editar`)}>
                Editar
              </Boton>
            )}
            <Boton variante="peligro" icono="borrar" onClick={retirarReporte} cargando={retirando}>
              Retirar
            </Boton>
          </div>
        </>
      ) : d.mi_voto !== null ? (
        <CajaInfo tono="exito" icono="check" role="status">
          Respondiste «{d.mi_voto ? 'Sigue ahí' : 'Ya no está'}». Gracias por ayudar a los demás.
        </CajaInfo>
      ) : (
        <section aria-labelledby="sigue-ahi" className="sigue-ahi">
          <h2 id="sigue-ahi" className="seccion-titulo">
            ¿Sigue ahí?
          </h2>
          <div className="sigue-ahi__botones">
            <Boton
              className={`btn--grupo btn--grupo-${grupoValido(d.grupo)}`}
              style={{ '--color-grupo': color } as React.CSSProperties}
              icono="pulgar"
              onClick={() => votar(true)}
              disabled={estado.enviando !== null}
            >
              Sigue ahí
            </Boton>
            <Boton variante="neutro" icono="cerrar" onClick={() => votar(false)} disabled={estado.enviando !== null}>
              Ya no está
            </Boton>
          </div>
        </section>
      )}

      {!d.es_mio && (
        <Boton variante="texto" icono="corazon" onClick={agradecer} disabled={d.mis_gracias || estado.enviando !== null} aria-pressed={d.mis_gracias}>
          {d.mis_gracias ? 'Le diste las gracias' : 'Gracias por avisar'}
        </Boton>
      )}

      {estado.error && (
        <CajaInfo tono="error" icono="aviso" role="alert">
          {estado.error}
        </CajaInfo>
      )}
      <p className="nota cifras">
        <Icon nombre="reloj" tamano={16} /> {quedaVisible(d.expira_en)}. Cada confirmación lo renueva.
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ editar

export function EditarReporte() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const aviso = useAviso();
  const { catalogo, agregar } = useReportes();
  const { conSesionYPolitica } = useSesion();
  const { estado, dispatch, cargar } = useDetalle(id);
  const d = estado.data;
  const tipo = d ? buscarTipo(catalogo, d.tipo) : undefined;
  const [respuestas, setRespuestas] = useState<Record<string, string> | null>(null);
  const [errores, setErrores] = useState<Errores>({});
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useAlturaHoja('alta');

  useEffect(() => {
    if (d && respuestas === null) setRespuestas({ ...d.detalles });
  }, [d, respuestas]);

  const llevaRuta = tipo?.campos.some((c) => c.tipo === 'ruta') ?? false;
  const punto = useMemo(() => (d ? { lat: d.latitud, lon: d.longitud } : null), [d]);
  const rutasCerca = useRutasCerca(llevaRuta ? punto : null);
  const todasLasRutas = useTodasLasRutas(llevaRuta);
  const conocidas = useMemo(() => new Set((todasLasRutas ?? []).map((r) => r.codigo)), [todasLasRutas]);

  if (!d || !respuestas) {
    return (
      <div className="pantalla">
        <Encabezado titulo="Editar reporte" volver={`/reportes/${id}`} />
        {estado.status === 'error' || estado.status === 'gone' ? (
          <ErrorConReintento mensaje={estado.error ?? 'No pudimos cargar el reporte.'} alReintentar={() => cargar()} />
        ) : (
          <Cargando />
        )}
      </div>
    );
  }
  if (!d.es_mio) {
    return (
      <div className="pantalla">
        <Encabezado titulo="Editar reporte" volver={`/reportes/${id}`} />
        <CajaInfo tono="aviso" icono="aviso">
          Solo quien hizo el reporte puede editarlo. <Link to={`/reportes/${id}`}>Volver al reporte</Link>
        </CajaInfo>
      </div>
    );
  }
  if (!tipo || tipo.campos.length === 0) {
    return (
      <div className="pantalla">
        <Encabezado titulo="Editar reporte" volver={`/reportes/${id}`} />
        <CajaInfo>Este tipo de reporte no tiene detalles para editar. Si ya no pasa, retíralo.</CajaInfo>
      </div>
    );
  }

  const cambio = detallesCambiaron(limpiarDetalles(tipo, d.detalles), limpiarDetalles(tipo, respuestas));
  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    const encontrados = validarReporte(tipo, respuestas, punto, conocidas);
    delete encontrados.ubicacion; // la ubicación no se edita
    setErrores(encontrados);
    setError(null);
    if (!sinErrores(encontrados)) return;
    setGuardando(true);
    try {
      const r = await conSesionYPolitica(() => api.updateIncident(d.id, limpiarDetalles(tipo, respuestas)));
      dispatch({ type: 'editado', incidente: r });
      agregar(r);
      aviso('Guardamos los cambios de tu reporte.', { tono: 'exito' });
      navigate(`/reportes/${d.id}`, { replace: true });
    } catch (err) {
      if (esCancelado(err)) return;
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length) setErrores(erroresDelServidor(err.fieldErrors));
      setError(errorMessage(err));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <form className="pantalla" onSubmit={guardar} noValidate>
      <Encabezado titulo={`Editar: ${tipo.nombre}`} subtitulo={d.lugar ?? undefined} volver={`/reportes/${id}`} />
      <CamposDelTipo
        tipo={tipo}
        respuestas={respuestas}
        alResponder={(clave, valor) => {
          setRespuestas((r) => ({ ...(r ?? {}), [clave]: valor }));
          setErrores(({ [clave]: _quitado, ...resto }) => resto);
        }}
        errores={errores}
        rutasCerca={rutasCerca}
        todasLasRutas={todasLasRutas}
      />
      <CajaInfo icono="info">El tipo y el lugar no se cambian: si te equivocaste de lugar, retíralo y repórtalo de nuevo.</CajaInfo>
      {(error || errores._) && (
        <CajaInfo tono="error" icono="aviso" role="alert">
          {errores._ ?? error}
        </CajaInfo>
      )}
      <Boton type="submit" bloque cargando={guardando} disabled={!cambio} icono="check">
        {cambio ? 'Guardar cambios' : 'Sin cambios'}
      </Boton>
    </form>
  );
}
