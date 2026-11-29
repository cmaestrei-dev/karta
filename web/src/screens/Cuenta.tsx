/**
 * Tu cuenta: perfil (GET /users/me: alias, nivel, reputación, impacto, insignias), entrar (POST /auth/login),
 * crear cuenta (POST /auth/register), salir y borrar la cuenta. Los formularios validan en el cliente y muestran
 * los errores del servidor en su campo (401, 409, 422) o con la espera que pide (429).
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ApiError, errorMessage } from '../api/errors';
import type { TipoViajero } from '../api/types';
import { useAviso, useConfirmar } from '../components/feedback';
import { Icon } from '../components/Icon';
import { Boton, CajaInfo, CampoTexto, Chips, Encabezado } from '../components/ui';
import { POLITICA_URL } from '../config';
import { iniciales } from '../domain/format';
import { avanceDeNivel } from '../domain/nivel';
import {
  fuerzaPassword,
  sinErrores,
  validarCorreo,
  validarLogin,
  validarPasswordNueva,
  validarRegistro,
  type Errores,
  type RegistroForm,
} from '../domain/validation';
import { useCuentaRegresiva } from '../hooks/useCuentaRegresiva';
import { esCancelado, useSesion } from '../session/SessionContext';
import { useTema, type PreferenciaTema } from '../state/AppState';
import { useLugares } from '../state/LugaresContext';
import { useErrorDeAccion } from './comun';

const MARCOS: Record<string, string> = {
  Muralla: 'Marco Muralla',
  Bahía: 'Marco Bahía',
  Castillo: 'Marco Castillo',
  'La Popa': 'Marco La Popa',
};

export function Cuenta() {
  const navigate = useNavigate();
  const { usuario, conSesion, registrada, salir, borrarCuenta, refrescarPerfil, state } = useSesion();
  const { estado: lugares } = useLugares();
  const confirmar = useConfirmar();
  const aviso = useAviso();
  const mostrarError = useErrorDeAccion();

  useEffect(() => {
    refrescarPerfil().catch(() => {});
  }, [refrescarPerfil]);

  const borrar = async () => {
    const si = await confirmar({
      titulo: '¿Borrar tu cuenta y tus datos?',
      mensaje:
        'Se borran tu correo, nombre, contraseña, lugares guardados, reputación y votos. Tus reportes quedan en el mapa sin tu nombre. No se puede deshacer.',
      confirmar: 'Borrar todo',
      peligro: true,
    });
    if (!si) return;
    try {
      await borrarCuenta();
      aviso('Borramos tu cuenta y tus datos.', { tono: 'exito' });
      navigate('/');
    } catch (e) {
      mostrarError(e);
    }
  };

  return (
    <div className="pantalla">
      <Encabezado titulo="Tu cuenta" volver="/" />
      {conSesion && usuario ? (
        <Perfil />
      ) : conSesion && state.cargando ? (
        <p className="nota">Cargando tu perfil…</p>
      ) : (
        <div className="tarjeta bienvenida">
          <p className="bienvenida__titulo">Mira el mapa y planifica sin cuenta.</p>
          <p className="texto-suave">
            Para reportar o votar abrimos una cuenta sin registro en este navegador. Con correo conservas tu reputación y tus
            lugares en cualquier dispositivo.
          </p>
        </div>
      )}

      {!registrada && (
        <div className="acciones">
          <Boton icono="persona" bloque onClick={() => navigate('/cuenta/registro')}>
            Crear cuenta
          </Boton>
          <Boton variante="neutro" icono="salir" bloque onClick={() => navigate('/cuenta/entrar')}>
            Ya tengo cuenta: entrar
          </Boton>
        </div>
      )}

      <nav className="lista-enlaces" aria-label="Más opciones">
        <Link to="/lugares" className="fila-enlace">
          <Icon nombre="guardar" />
          <span>Tus lugares guardados{conSesion ? ` (${lugares.lista.length} de 10)` : ''}</span>
          <Icon nombre="chevron" />
        </Link>
        <a href={POLITICA_URL} target="_blank" rel="noopener noreferrer" className="fila-enlace">
          <Icon nombre="escudo" />
          <span>Política de tratamiento de datos</span>
          <Icon nombre="chevron" />
        </a>
      </nav>

      <SelectorTema />

      {registrada && (
        <div className="acciones">
          <Boton variante="neutro" icono="salir" bloque onClick={salir}>
            Cerrar sesión
          </Boton>
          <Boton variante="texto" icono="borrar" className="btn--texto-peligro" onClick={borrar}>
            Borrar mi cuenta y mis datos
          </Boton>
        </div>
      )}
      <p className="nota">Karta es software libre (AGPL 3.0). Solo funciona en Cartagena de Indias.</p>
    </div>
  );
}

function Perfil() {
  const { usuario } = useSesion();
  if (!usuario) return null;
  const avance = avanceDeNivel(usuario.reputacion);
  const impacto = usuario.impacto;
  return (
    <>
      <div className="perfil">
        <span className="perfil__avatar" aria-hidden="true">
          {iniciales(usuario.alias)}
          <span className="avatar__nivel">{usuario.nivel}</span>
        </span>
        <div>
          <p className="perfil__alias">{usuario.alias}</p>
          <p className="texto-suave">
            {usuario.sin_cuenta ? 'Cuenta sin registro en este navegador' : usuario.email}
            {usuario.tipo_viajero && ` · ${usuario.tipo_viajero}`}
          </p>
        </div>
      </div>

      <section className="tarjeta nivel" aria-labelledby="titulo-nivel">
        <h2 id="titulo-nivel" className="nivel__titulo">
          Nivel {usuario.nivel}
          {usuario.marco && <span className="etiqueta-suave"> · {MARCOS[usuario.marco] ?? usuario.marco}</span>}
        </h2>
        <p className="texto-suave cifras">
          Reputación {usuario.reputacion}
          {avance.siguiente !== null ? ` · nivel ${avance.nivel + 1} a los ${avance.siguiente}` : ' · nivel máximo'}
        </p>
        <div
          className="barra-avance"
          role="progressbar"
          aria-label="Avance al siguiente nivel"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(avance.progreso * 100)}
        >
          <span style={{ width: `${Math.round(avance.progreso * 100)}%` }} />
        </div>
        <p className="nota">La reputación sube cuando otros confirman tus reportes y baja si la comunidad los desmiente.</p>
      </section>

      {impacto && (
        <section aria-labelledby="titulo-impacto">
          <h2 id="titulo-impacto" className="seccion-titulo">
            Tu impacto
          </h2>
          <dl className="impacto cifras">
            <div>
              <dt>Reportes</dt>
              <dd>{impacto.reportes}</dd>
            </div>
            <div>
              <dt>Confirmaciones</dt>
              <dd>{impacto.confirmaciones}</dd>
            </div>
            <div>
              <dt>Gracias</dt>
              <dd>{impacto.gracias}</dd>
            </div>
            <div>
              <dt>Vistas</dt>
              <dd>{impacto.vistas}</dd>
            </div>
          </dl>
        </section>
      )}

      {(usuario.insignias?.length || usuario.siguiente_insignia) && (
        <section aria-labelledby="titulo-insignias">
          <h2 id="titulo-insignias" className="seccion-titulo">
            Insignias
          </h2>
          <ul className="lista">
            {usuario.insignias?.map((i) => (
              <li key={i.clave} className="tarjeta insignia">
                <Icon nombre="favorito" />
                <span>
                  <strong>{i.nombre}</strong>
                  <span className="texto-suave">{i.descripcion}</span>
                </span>
              </li>
            ))}
            {usuario.siguiente_insignia && (
              <li className="tarjeta insignia insignia--pendiente">
                <Icon nombre="favorito" />
                <span>
                  <strong>{usuario.siguiente_insignia.insignia.nombre}</strong>
                  <span className="texto-suave cifras">
                    {usuario.siguiente_insignia.llevas} de {usuario.siguiente_insignia.meta} {usuario.siguiente_insignia.unidad}
                  </span>
                </span>
              </li>
            )}
          </ul>
        </section>
      )}
    </>
  );
}

function SelectorTema() {
  const { preferencia, elegir } = useTema();
  return (
    <Chips<PreferenciaTema>
      nombre="tema"
      leyenda={
        <>
          <Icon nombre="tema" tamano={18} /> Apariencia
        </>
      }
      opciones={[
        { valor: 'sistema', etiqueta: 'Como el sistema' },
        { valor: 'oscuro', etiqueta: 'Noche' },
        { valor: 'claro', etiqueta: 'Día' },
      ]}
      valor={preferencia}
      alCambiar={elegir}
    />
  );
}

// ------------------------------------------------------------------ formularios

/** Errores de un envío: los del servidor en su campo y, si no tienen campo, arriba del botón. */
function useErroresDeEnvio() {
  const [errores, setErrores] = useState<Errores>({});
  const [general, setGeneral] = useState<ApiError | null>(null);
  const espera = useCuentaRegresiva(general?.retryAfter ?? null, general);
  return { errores, setErrores, general, setGeneral, espera };
}

function CampoPassword(props: {
  etiqueta: string;
  valor: string;
  alCambiar: (v: string) => void;
  error?: string;
  nueva?: boolean;
  alSalir?: () => void;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="campo-password">
      <CampoTexto
        etiqueta={props.etiqueta}
        type={visible ? 'text' : 'password'}
        autoComplete={props.nueva ? 'new-password' : 'current-password'}
        value={props.valor}
        onChange={(e) => props.alCambiar(e.target.value)}
        onBlur={props.alSalir}
        error={props.error}
        maxLength={128}
        ayuda={props.nueva ? 'Mínimo 8 caracteres. Una frase larga es más segura que una clave rara.' : undefined}
      />
      <button
        type="button"
        className="campo-password__ver"
        onClick={() => setVisible((v) => !v)}
        aria-pressed={visible}
        aria-label={visible ? 'Ocultar la contraseña' : 'Mostrar la contraseña'}
      >
        {visible ? 'Ocultar' : 'Ver'}
      </button>
    </div>
  );
}

export function Entrar() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { entrar } = useSesion();
  const aviso = useAviso();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [enviando, setEnviando] = useState(false);
  const { errores, setErrores, general, setGeneral, espera } = useErroresDeEnvio();

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const encontrados = validarLogin({ email, password });
    setErrores(encontrados);
    setGeneral(null);
    if (!sinErrores(encontrados)) return;
    setEnviando(true);
    try {
      await entrar(email, password);
      aviso('¡Hola de nuevo! Entraste a tu cuenta.', { tono: 'exito' });
      navigate(params.get('volver') ?? '/cuenta', { replace: true });
    } catch (err) {
      if (esCancelado(err)) return;
      const api = err instanceof ApiError ? err : new ApiError('unknown', errorMessage(err));
      setErrores(api.fieldErrors);
      setGeneral(api);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form className="pantalla" onSubmit={enviar} noValidate>
      <Encabezado titulo="Entrar" subtitulo="Con el correo y la contraseña de tu cuenta de Karta." volver="/cuenta" />
      <CampoTexto
        etiqueta="Correo"
        type="email"
        autoComplete="email"
        inputMode="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        onBlur={() => email && setErrores((er) => ({ ...er, email: validarCorreo(email) ?? '' }))}
        error={errores.email || null}
        maxLength={254}
      />
      <CampoPassword etiqueta="Contraseña" valor={password} alCambiar={setPassword} error={errores.password || undefined} />
      {general && (
        <CajaInfo tono="error" icono="aviso" role="alert">
          {espera > 0 ? `Demasiados intentos, intenta en ${espera} s.` : general.message}
        </CajaInfo>
      )}
      <Boton type="submit" bloque cargando={enviando} disabled={espera > 0}>
        {espera > 0 ? `Espera ${espera} s` : 'Entrar'}
      </Boton>
      <p className="nota">
        ¿No tienes cuenta? <Link to="/cuenta/registro">Créala aquí</Link>.
      </p>
    </form>
  );
}

const TIPOS: { valor: TipoViajero; etiqueta: string }[] = [
  { valor: 'Residente', etiqueta: 'Vivo en Cartagena' },
  { valor: 'Turista', etiqueta: 'Estoy de visita' },
];

export function Registro() {
  const navigate = useNavigate();
  const { registrarse, conSesion, registrada } = useSesion();
  const aviso = useAviso();
  const [form, setForm] = useState<RegistroForm>({ nombre: '', email: '', password: '', confirmacion: '', tipo_viajero: '', acepta: false });
  const [enviando, setEnviando] = useState(false);
  const { errores, setErrores, general, setGeneral, espera } = useErroresDeEnvio();
  const cambiar = <K extends keyof RegistroForm>(k: K, v: RegistroForm[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrores(({ [k === 'acepta' ? 'acepta_terminos' : k]: _quitado, ...resto }) => resto);
  };
  const fuerza = fuerzaPassword(form.password);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const encontrados = validarRegistro(form);
    setErrores(encontrados);
    setGeneral(null);
    if (!sinErrores(encontrados)) return;
    setEnviando(true);
    try {
      await registrarse({
        nombre: form.nombre,
        email: form.email,
        password: form.password,
        tipo_viajero: form.tipo_viajero as TipoViajero,
      });
      aviso('¡Listo! Creaste tu cuenta de Karta.', { tono: 'exito' });
      navigate('/cuenta', { replace: true });
    } catch (err) {
      if (esCancelado(err)) return;
      const api = err instanceof ApiError ? err : new ApiError('unknown', errorMessage(err));
      if (api.kind === 'conflict') setErrores({ email: api.message });
      else setErrores(api.fieldErrors);
      setGeneral(api.kind === 'conflict' ? null : api);
    } finally {
      setEnviando(false);
    }
  };

  if (registrada) {
    return (
      <div className="pantalla">
        <Encabezado titulo="Crear cuenta" volver="/cuenta" />
        <CajaInfo tono="exito" icono="check">
          Ya tienes una cuenta abierta. Si quieres crear otra, primero cierra la sesión.
        </CajaInfo>
      </div>
    );
  }

  return (
    <form className="pantalla" onSubmit={enviar} noValidate>
      <Encabezado titulo="Crear cuenta" volver="/cuenta" />
      {conSesion && (
        <CajaInfo tono="exito" icono="check">
          Tu cuenta sin registro pasa a esta: conservas tu reputación y tus lugares.
        </CajaInfo>
      )}
      <CampoTexto
        etiqueta="Nombre"
        autoComplete="name"
        value={form.nombre}
        onChange={(e) => cambiar('nombre', e.target.value)}
        error={errores.nombre}
        maxLength={80}
        ayuda="Los demás verán tu primer nombre y la inicial del apellido («Ana P.»)."
      />
      <CampoTexto
        etiqueta="Correo"
        type="email"
        autoComplete="email"
        inputMode="email"
        value={form.email}
        onChange={(e) => cambiar('email', e.target.value)}
        onBlur={() => form.email && setErrores((er) => (validarCorreo(form.email) ? { ...er, email: validarCorreo(form.email)! } : er))}
        error={errores.email}
        maxLength={254}
      />
      {errores.email && /registrado/.test(errores.email) && (
        <p className="nota">
          <Link to="/cuenta/entrar">Entrar con ese correo</Link>
        </p>
      )}
      <CampoPassword
        etiqueta="Contraseña"
        valor={form.password}
        alCambiar={(v) => cambiar('password', v)}
        error={errores.password}
        nueva
        alSalir={() => form.password && setErrores((er) => (validarPasswordNueva(form.password) ? { ...er, password: validarPasswordNueva(form.password)! } : er))}
      />
      {form.password && (
        <div className={`fuerza fuerza--${fuerza}`} aria-live="polite">
          <span className="fuerza__barra" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span className="texto-suave">{['Muy corta', 'Aceptable', 'Buena', 'Muy buena'][fuerza]}</span>
        </div>
      )}
      <CampoPassword
        etiqueta="Repite la contraseña"
        valor={form.confirmacion}
        alCambiar={(v) => cambiar('confirmacion', v)}
        error={errores.confirmacion}
        nueva
      />
      <Chips
        nombre="tipo_viajero"
        leyenda="¿Vives aquí o estás de visita?"
        opciones={TIPOS}
        valor={form.tipo_viajero}
        alCambiar={(v) => cambiar('tipo_viajero', v)}
        error={errores.tipo_viajero}
      />
      <div className={['campo', errores.acepta_terminos && 'campo--error'].filter(Boolean).join(' ')}>
        <label className="casilla">
          <input
            type="checkbox"
            checked={form.acepta}
            onChange={(e) => cambiar('acepta', e.target.checked)}
            aria-invalid={errores.acepta_terminos ? true : undefined}
          />
          <span>
            Tengo 18 años o más y acepto la{' '}
            <a href={POLITICA_URL} target="_blank" rel="noopener noreferrer" className="enlace">
              política de tratamiento de datos
            </a>
            .
          </span>
        </label>
        {errores.acepta_terminos && (
          <p className="campo__error">
            <Icon nombre="info" tamano={16} /> {errores.acepta_terminos}
          </p>
        )}
      </div>
      {general && (
        <CajaInfo tono="error" icono="aviso" role="alert">
          {espera > 0 ? `Demasiados registros desde esta red, intenta en ${espera} s.` : general.message}
        </CajaInfo>
      )}
      <Boton type="submit" bloque cargando={enviando} disabled={espera > 0}>
        {espera > 0 ? `Espera ${espera} s` : 'Crear cuenta'}
      </Boton>
      <p className="nota">
        ¿Ya tienes cuenta? <Link to="/cuenta/entrar">Entra aquí</Link>.
      </p>
    </form>
  );
}
