/**
 * Lugares guardados (CRUD de /users/me/places, máximo 10): la lista con «Ir», editar y eliminar; y el
 * formulario para crear o editar uno (nombre, ícono y punto, que se mueve tocando el mapa).
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { ApiError, errorMessage } from '../api/errors';
import type { IconoLugar, SavedPlaceInput } from '../api/types';
import { useAviso, useConfirmar } from '../components/feedback';
import { Icon } from '../components/Icon';
import { Boton, BotonIcono, CajaInfo, CampoTexto, Chips, Encabezado, ErrorConReintento, Esqueleto, Vacio } from '../components/ui';
import { parsePunto, redondear, validarCobertura } from '../domain/geo';
import { LIMITES, sinErrores, validarLugar, type Errores } from '../domain/validation';
import { useClickEnMapa, useMapa, useMarcasEnMapa } from '../map/MapContext';
import { esCancelado, useSesion } from '../session/SessionContext';
import { useLugares } from '../state/LugaresContext';
import { useAlturaHoja } from './AppShell';
import { useErrorDeAccion, useIrA, useNombreDelPunto } from './comun';
import { ICONO_DE_LUGAR } from './Inicio';

const ICONOS: { valor: IconoLugar; etiqueta: string; icono: (typeof ICONO_DE_LUGAR)[IconoLugar] }[] = [
  { valor: 'casa', etiqueta: 'Casa', icono: 'casa' },
  { valor: 'trabajo', etiqueta: 'Trabajo', icono: 'trabajo' },
  { valor: 'estudio', etiqueta: 'Estudio', icono: 'estudio' },
  { valor: 'favorito', etiqueta: 'Favorito', icono: 'favorito' },
];

export function Lugares() {
  const navigate = useNavigate();
  const { conSesion, asegurarSesion } = useSesion();
  const { estado, cargar, eliminar } = useLugares();
  const confirmar = useConfirmar();
  const aviso = useAviso();
  const mostrarError = useErrorDeAccion();
  const irA = useIrA();
  const lleno = estado.lista.length >= LIMITES.lugaresGuardadosMax;

  useMarcasEnMapa(
    'lugares',
    estado.lista.map((l) => ({ id: `lugar-${l.id}`, lat: l.latitud, lon: l.longitud, tipo: 'lugar' as const, etiqueta: l.nombre })),
  );

  const borrar = async (id: string, nombre: string) => {
    const si = await confirmar({
      titulo: `¿Eliminar «${nombre}»?`,
      mensaje: 'Dejará de aparecer en tus accesos. Puedes volver a guardarlo cuando quieras.',
      confirmar: 'Eliminar',
      peligro: true,
    });
    if (!si) return;
    try {
      await eliminar(id);
      aviso(`Eliminaste «${nombre}».`, { tono: 'exito' });
    } catch (e) {
      mostrarError(e);
    }
  };

  const empezar = async () => {
    try {
      await asegurarSesion();
    } catch (e) {
      if (!esCancelado(e)) mostrarError(e);
    }
  };

  return (
    <div className="pantalla">
      <Encabezado
        titulo="Tus lugares"
        subtitulo={conSesion ? `${estado.lista.length} de ${LIMITES.lugaresGuardadosMax} guardados` : undefined}
        volver={-1}
      />
      {!conSesion ? (
        <Vacio icono="guardar" titulo="Guarda Casa, Trabajo o la U para planificar con un toque.">
          <p>Se guardan en una cuenta sin registro de este navegador; con correo los tienes en cualquier dispositivo.</p>
          <Boton icono="mas" onClick={empezar}>
            Empezar
          </Boton>
        </Vacio>
      ) : estado.status === 'loading' && estado.lista.length === 0 ? (
        <Esqueleto filas={3} alto={64} />
      ) : estado.status === 'error' ? (
        <ErrorConReintento mensaje={estado.error ?? 'No pudimos cargar tus lugares.'} alReintentar={cargar} />
      ) : (
        <>
          {estado.lista.length === 0 ? (
            <Vacio icono="guardar" titulo="Aún no guardas lugares.">
              Busca tu casa, tu trabajo o tu universidad, o tócalos en el mapa.
            </Vacio>
          ) : (
            <ul className="lista">
              {estado.lista.map((l) => (
                <li key={l.id} className="tarjeta fila-lugar">
                  <span className="fila-lugar__icono">
                    <Icon nombre={ICONO_DE_LUGAR[l.icono]} />
                  </span>
                  <span className="fila-lugar__nombre">{l.nombre}</span>
                  <Boton variante="texto" icono="ir" onClick={() => irA(l)} aria-label={`Ir a ${l.nombre}`}>
                    Ir
                  </Boton>
                  <BotonIcono icono="editar" etiqueta={`Editar ${l.nombre}`} onClick={() => navigate(`/lugares/${l.id}`)} />
                  <BotonIcono icono="borrar" etiqueta={`Eliminar ${l.nombre}`} onClick={() => borrar(l.id, l.nombre)} />
                </li>
              ))}
            </ul>
          )}
          {lleno ? (
            <CajaInfo tono="aviso" icono="aviso">
              Ya tienes {LIMITES.lugaresGuardadosMax} lugares guardados; elimina uno para guardar otro.
            </CajaInfo>
          ) : (
            <Boton icono="mas" bloque onClick={() => navigate('/buscar?para=lugar')}>
              Guardar un lugar
            </Boton>
          )}
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ crear o editar

export function FormLugar() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const aviso = useAviso();
  const confirmar = useConfirmar();
  const mostrarError = useErrorDeAccion();
  const { estado, crear, actualizar, eliminar } = useLugares();
  const { conSesion } = useSesion();
  const { volarA } = useMapa();
  const editando = id !== undefined;
  const original = editando ? estado.lista.find((l) => l.id === id) : undefined;
  useAlturaHoja('alta');

  const desdeUrl = parsePunto(params.get('lat'), params.get('lon'));
  const nombreUrl = params.get('nombre');
  const [form, setForm] = useState<{ nombre: string; icono: IconoLugar; latitud: number | null; longitud: number | null } | null>(null);
  const [errores, setErrores] = useState<Errores>({});
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // El formulario arranca con el lugar guardado o con el punto que venía del buscador o del mapa.
  useEffect(() => {
    if (form) return;
    if (editando && !original) return;
    setForm({
      nombre: original?.nombre ?? (nombreUrl ?? '').replace(/^Cerca de /, '').slice(0, LIMITES.lugarNombreMax),
      icono: original?.icono ?? 'favorito',
      latitud: desdeUrl?.lat ?? original?.latitud ?? null,
      longitud: desdeUrl?.lon ?? original?.longitud ?? null,
    });
  }, [form, editando, original, nombreUrl, desdeUrl]);

  const punto = form && form.latitud !== null && form.longitud !== null ? { lat: form.latitud, lon: form.longitud } : null;
  const { nombre: nombreDelPunto } = useNombreDelPunto(punto, punto && desdeUrl && punto.lat === desdeUrl.lat ? nombreUrl : null);
  useMarcasEnMapa('form-lugar', punto ? [{ id: 'form-lugar', ...punto, tipo: 'lugar', etiqueta: form?.nombre || 'Lugar' }] : []);
  useClickEnMapa(
    (p) => {
      setForm((f) => (f ? { ...f, latitud: p.lat, longitud: p.lon } : f));
      setErrores(({ ubicacion: _quitado, ...resto }) => resto);
    },
    form !== null,
    punto ? null : 'Toca el mapa en el lugar',
  );
  const lat = punto?.lat;
  const lon = punto?.lon;
  useEffect(() => {
    if (lat !== undefined && lon !== undefined) volarA({ lat, lon }, 16);
  }, [lat, lon, volarA]);

  const cambios = useMemo<Partial<SavedPlaceInput>>(() => {
    if (!form || !original) return {};
    const c: Partial<SavedPlaceInput> = {};
    if (form.nombre.trim() !== original.nombre) c.nombre = form.nombre.trim();
    if (form.icono !== original.icono) c.icono = form.icono;
    if (form.latitud !== null && form.longitud !== null && (form.latitud !== original.latitud || form.longitud !== original.longitud)) {
      c.latitud = redondear(form.latitud);
      c.longitud = redondear(form.longitud);
    }
    return c;
  }, [form, original]);

  if (editando && !original) {
    return (
      <div className="pantalla">
        <Encabezado titulo="Editar lugar" volver="/lugares" />
        {estado.status === 'loading' || (conSesion && estado.status === 'sin_sesion') ? (
          <Esqueleto filas={2} />
        ) : (
          <CajaInfo tono="aviso" icono="aviso">
            Ese lugar ya no está en tu lista.
          </CajaInfo>
        )}
      </div>
    );
  }
  if (!form) return null;

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    const encontrados = validarLugar(form, estado.lista.length, editando);
    setErrores(encontrados);
    setError(null);
    if (!sinErrores(encontrados) || form.latitud === null || form.longitud === null) return;
    setGuardando(true);
    try {
      if (editando && original) {
        if (Object.keys(cambios).length === 0) return navigate('/lugares');
        await actualizar(original.id, cambios);
        aviso('Guardamos los cambios.', { tono: 'exito' });
      } else {
        await crear({ nombre: form.nombre.trim(), icono: form.icono, latitud: redondear(form.latitud), longitud: redondear(form.longitud) });
        aviso(`Guardaste «${form.nombre.trim()}».`, { tono: 'exito' });
      }
      navigate('/lugares', { replace: true });
    } catch (err) {
      if (esCancelado(err)) return;
      if (err instanceof ApiError) {
        const campos: Errores = {};
        for (const [k, v] of Object.entries(err.fieldErrors)) campos[k === 'latitud' || k === 'longitud' || k === '_' ? 'ubicacion' : k] = v;
        setErrores(campos);
      }
      setError(errorMessage(err));
    } finally {
      setGuardando(false);
    }
  };

  const borrar = async () => {
    if (!original) return;
    const si = await confirmar({
      titulo: `¿Eliminar «${original.nombre}»?`,
      mensaje: 'Dejará de aparecer en tus accesos.',
      confirmar: 'Eliminar',
      peligro: true,
    });
    if (!si) return;
    try {
      await eliminar(original.id);
      aviso(`Eliminaste «${original.nombre}».`, { tono: 'exito' });
      navigate('/lugares', { replace: true });
    } catch (e2) {
      mostrarError(e2);
    }
  };

  const fuera = punto ? validarCobertura(punto.lat, punto.lon) : null;
  return (
    <form className="pantalla" onSubmit={guardar} noValidate>
      <Encabezado titulo={editando ? 'Editar lugar' : 'Guardar un lugar'} volver="/lugares" />
      <CampoTexto
        etiqueta="Nombre"
        value={form.nombre}
        onChange={(e) => {
          setForm({ ...form, nombre: e.target.value });
          setErrores(({ nombre: _quitado, ...resto }) => resto);
        }}
        maxLength={LIMITES.lugarNombreMax}
        placeholder="Casa, Trabajo, la U…"
        error={errores.nombre}
        ayuda={`${form.nombre.trim().length} de ${LIMITES.lugarNombreMax} caracteres`}
      />
      <Chips
        nombre="icono"
        leyenda="Ícono"
        opciones={ICONOS}
        valor={form.icono}
        alCambiar={(icono) => setForm({ ...form, icono })}
        error={errores.icono}
      />
      <fieldset className={['pregunta', (errores.ubicacion || fuera) && 'pregunta--error'].filter(Boolean).join(' ')}>
        <legend className="pregunta__titulo">Ubicación</legend>
        <p>{punto ? (nombreDelPunto ?? 'Punto en el mapa') : 'Sin ubicación todavía'}</p>
        <p className="texto-suave">
          <Icon nombre="tocar" tamano={18} /> Toca el mapa para {punto ? 'moverlo' : 'elegirlo'}, o{' '}
          <button type="button" className="enlace" onClick={() => navigate(`/buscar?para=lugar${editando ? `&id=${id}` : ''}`)}>
            búscalo por su nombre
          </button>
          .
        </p>
        {(fuera || errores.ubicacion) && (
          <p className="campo__error" role="alert">
            <Icon nombre="info" tamano={16} /> {fuera ?? errores.ubicacion}
          </p>
        )}
      </fieldset>
      {(error || errores._) && (
        <CajaInfo tono="error" icono="aviso" role="alert">
          {errores._ ?? error}
        </CajaInfo>
      )}
      <Boton type="submit" bloque cargando={guardando} icono="check" disabled={editando && Object.keys(cambios).length === 0}>
        {editando ? (Object.keys(cambios).length ? 'Guardar cambios' : 'Sin cambios') : 'Guardar lugar'}
      </Boton>
      {editando && (
        <Boton variante="texto" icono="borrar" className="btn--texto-peligro" onClick={borrar}>
          Eliminar este lugar
        </Boton>
      )}
    </form>
  );
}
