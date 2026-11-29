/** Piezas de interfaz del sistema «Bahía»: botones, campos, opciones, encabezados y estados de carga/error. */
import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router';
import { colorDeGrupo, ilustracionDe } from '../domain/catalog';
import { etiquetaDeRiesgo, nivelDeRiesgo } from '../domain/risk';
import { colorDeRuta, tipoPorCodigo } from '../domain/rutas';
import { Icon, type NombreIcono } from './Icon';

// ------------------------------------------------------------------ botones

type Variante = 'primario' | 'neutro' | 'contorno' | 'texto' | 'peligro';

interface BotonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: Variante;
  icono?: NombreIcono;
  cargando?: boolean;
  bloque?: boolean;
}

export function Boton({
  variante = 'primario',
  icono,
  cargando = false,
  bloque = false,
  className,
  children,
  disabled,
  type = 'button',
  ...resto
}: BotonProps) {
  const clases = ['btn', `btn--${variante}`, bloque && 'btn--bloque', className].filter(Boolean).join(' ');
  return (
    <button type={type} className={clases} disabled={disabled || cargando} aria-busy={cargando || undefined} {...resto}>
      {cargando ? <span className="girador" aria-hidden="true" /> : icono && <Icon nombre={icono} tamano={22} />}
      <span>{children}</span>
    </button>
  );
}

interface BotonIconoProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icono: NombreIcono;
  etiqueta: string;
  sobreMapa?: boolean;
}

/** Botón redondo de 48 px con solo un ícono: la etiqueta es obligatoria (lector de pantalla y tooltip). */
export function BotonIcono({ icono, etiqueta, sobreMapa = false, className, type = 'button', ...resto }: BotonIconoProps) {
  return (
    <button
      type={type}
      className={['btn-icono', sobreMapa && 'btn-icono--mapa', className].filter(Boolean).join(' ')}
      aria-label={etiqueta}
      title={etiqueta}
      {...resto}
    >
      <Icon nombre={icono} />
    </button>
  );
}

// ------------------------------------------------------------------ campos

interface CampoTextoProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  etiqueta: string;
  error?: string | null;
  ayuda?: ReactNode;
}

export function CampoTexto({ etiqueta, error, ayuda, className, ...resto }: CampoTextoProps) {
  const id = useId();
  const idAyuda = `${id}-ayuda`;
  const idError = `${id}-error`;
  const describe = [ayuda ? idAyuda : null, error ? idError : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={['campo', error && 'campo--error', className].filter(Boolean).join(' ')}>
      <label htmlFor={id} className="campo__etiqueta">
        {etiqueta}
      </label>
      <input id={id} className="campo__input" aria-invalid={error ? true : undefined} aria-describedby={describe} {...resto} />
      {ayuda && (
        <p id={idAyuda} className="campo__ayuda">
          {ayuda}
        </p>
      )}
      {error && (
        <p id={idError} className="campo__error">
          <Icon nombre="info" tamano={16} /> {error}
        </p>
      )}
    </div>
  );
}

export interface OpcionChip<T extends string> {
  valor: T;
  etiqueta: string;
  icono?: NombreIcono;
}

interface ChipsProps<T extends string> {
  nombre: string;
  leyenda: ReactNode;
  opciones: OpcionChip<T>[];
  valor: T | '' | null;
  alCambiar: (valor: T) => void;
  error?: string | null;
  opcional?: boolean;
  /** Permite desmarcar tocando la opción elegida (preguntas opcionales). */
  desmarcable?: boolean;
}

/** Grupo de opciones (radios nativos con forma de chip): teclado y lector de pantalla funcionan solos. */
export function Chips<T extends string>({
  nombre,
  leyenda,
  opciones,
  valor,
  alCambiar,
  error,
  opcional,
  desmarcable,
}: ChipsProps<T>) {
  const id = useId();
  return (
    <fieldset className={['pregunta', error && 'pregunta--error'].filter(Boolean).join(' ')} aria-describedby={error ? `${id}-e` : undefined}>
      <legend className="pregunta__titulo">
        {leyenda}
        {opcional && <span className="pregunta__opcional"> · opcional</span>}
      </legend>
      <div className="chips">
        {opciones.map((o) => (
          <label key={o.valor} className={['chip', valor === o.valor && 'chip--elegido'].filter(Boolean).join(' ')}>
            <input
              type="radio"
              className="sr-only"
              name={`${nombre}-${id}`}
              value={o.valor}
              checked={valor === o.valor}
              onChange={() => alCambiar(o.valor)}
              onClick={() => {
                if (desmarcable && valor === o.valor) alCambiar('' as T);
              }}
            />
            {o.icono && <Icon nombre={o.icono} tamano={20} />}
            <span>{o.etiqueta}</span>
          </label>
        ))}
      </div>
      {error && (
        <p id={`${id}-e`} className="campo__error">
          <Icon nombre="info" tamano={16} /> {error}
        </p>
      )}
    </fieldset>
  );
}

// ------------------------------------------------------------------ estructura del panel

interface EncabezadoProps {
  titulo: string;
  subtitulo?: ReactNode;
  /** Ruta a la que vuelve la flecha; sin ella no hay flecha. `-1` = atrás en el historial; o una función. */
  volver?: string | -1 | (() => void);
  acciones?: ReactNode;
}

/**
 * Título de cada pantalla del panel. Recibe el foco al abrir la pantalla: quien usa teclado o lector de pantalla
 * sabe dónde está sin recorrer toda la página.
 */
export function Encabezado({ titulo, subtitulo, volver, acciones }: EncabezadoProps) {
  const navigate = useNavigate();
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    document.title = `${titulo} · Karta`;
  }, [titulo]);
  return (
    <header className="encabezado">
      {volver !== undefined && (
        <BotonIcono
          icono="atras"
          etiqueta="Volver"
          onClick={() => {
            if (typeof volver === 'function') return volver();
            if (volver !== -1) return navigate(volver);
            // Atrás en el historial solo si hay una pantalla anterior de la app (no al abrir un enlace directo).
            const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
            return idx > 0 ? navigate(-1) : navigate('/');
          }}
        />
      )}
      <div className="encabezado__textos">
        <h1 ref={ref} tabIndex={-1} className="encabezado__titulo">
          {titulo}
        </h1>
        {subtitulo && <p className="encabezado__subtitulo">{subtitulo}</p>}
      </div>
      {acciones}
    </header>
  );
}

export function CajaInfo({
  icono = 'info',
  tono = 'normal',
  children,
  role,
}: {
  icono?: NombreIcono;
  tono?: 'normal' | 'aviso' | 'error' | 'exito';
  children: ReactNode;
  role?: 'alert' | 'status';
}) {
  return (
    <div className={`caja-info caja-info--${tono}`} role={role}>
      <Icon nombre={icono} tamano={22} />
      <div>{children}</div>
    </div>
  );
}

export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <div className="estado" role="status">
      <span className="girador girador--grande" aria-hidden="true" />
      <p>{texto}</p>
    </div>
  );
}

/** Esqueletos mientras carga una lista (la forma de lo que viene, sin saltos al llegar). */
export function Esqueleto({ filas = 3, alto = 76 }: { filas?: number; alto?: number }) {
  return (
    <div className="esqueletos" aria-hidden="true">
      {Array.from({ length: filas }, (_, i) => (
        <div key={i} className="esqueleto" style={{ height: alto }} />
      ))}
    </div>
  );
}

export function Vacio({ icono = 'info', titulo, children }: { icono?: NombreIcono; titulo: string; children?: ReactNode }) {
  return (
    <div className="estado">
      <span className="estado__icono">
        <Icon nombre={icono} tamano={28} />
      </span>
      <p className="estado__titulo">{titulo}</p>
      {children && <div className="estado__texto">{children}</div>}
    </div>
  );
}

export function ErrorConReintento({ mensaje, alReintentar }: { mensaje: string; alReintentar?: () => void }) {
  return (
    <div className="estado" role="alert">
      <span className="estado__icono estado__icono--error">
        <Icon nombre="aviso" tamano={28} />
      </span>
      <p className="estado__titulo">{mensaje}</p>
      {alReintentar && (
        <Boton variante="neutro" icono="recargar" onClick={alReintentar}>
          Reintentar
        </Boton>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ piezas de Karta

export function CapsulaRuta({ codigo, tipo, grande = false }: { codigo: string; tipo?: string | null; grande?: boolean }) {
  const color = colorDeRuta(tipo ?? tipoPorCodigo(codigo));
  return (
    <span className={['capsula-ruta', grande && 'capsula-ruta--grande'].filter(Boolean).join(' ')} style={{ background: color }}>
      {codigo}
    </span>
  );
}

const ICONO_RIESGO: Record<string, NombreIcono> = {
  bajo: 'escudo',
  medio: 'aviso',
  alto: 'aviso',
  critico: 'aviso',
  sin_datos: 'info',
};

/** Insignia de riesgo: color + ícono + texto (nunca solo color). */
export function InsigniaRiesgo({ nivel, reportes }: { nivel: string; reportes?: number }) {
  const clave = nivelDeRiesgo(nivel);
  return (
    <span className={`riesgo riesgo--${clave}`}>
      <Icon nombre={ICONO_RIESGO[clave]} tamano={14} />
      {etiquetaDeRiesgo(nivel, reportes)}
    </span>
  );
}

/** La ilustración del tipo de reporte sobre el círculo suave de su grupo. */
export function Ilustracion({ tipo, grupo, tamano = 56 }: { tipo: string; grupo: string; tamano?: number }) {
  const src = ilustracionDe(tipo);
  const { suave } = colorDeGrupo(grupo);
  return (
    <span className="ilustracion" style={{ width: tamano, height: tamano, background: suave }} aria-hidden="true">
      {src ? <img src={src} alt="" width={tamano * 0.78} height={tamano * 0.78} /> : <Icon nombre="aviso" tamano={tamano * 0.5} />}
    </span>
  );
}
