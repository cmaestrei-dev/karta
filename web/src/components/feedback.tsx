/**
 * Avisos (snackbars) y diálogos de confirmación. Los avisos van en una región aria-live; los diálogos usan
 * <dialog> nativo, que ya atrapa el foco, cierra con Escape y devuelve el foco al botón que lo abrió.
 */
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import { Boton } from './ui';

// ------------------------------------------------------------------ avisos

export interface Aviso {
  id: number;
  mensaje: string;
  tono: 'info' | 'error' | 'exito';
  accion?: { etiqueta: string; alHacer: () => void };
}

type MostrarAviso = (mensaje: string, opciones?: Partial<Omit<Aviso, 'id' | 'mensaje'>>) => void;

const AvisosContext = createContext<MostrarAviso>(() => {});

export function useAviso(): MostrarAviso {
  return useContext(AvisosContext);
}

export function AvisosProvider({ children }: { children: ReactNode }) {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const siguiente = useRef(1);

  const quitar = useCallback((id: number) => setAvisos((lista) => lista.filter((a) => a.id !== id)), []);

  const mostrar = useCallback<MostrarAviso>(
    (mensaje, opciones = {}) => {
      const id = siguiente.current++;
      const aviso: Aviso = { id, mensaje, tono: opciones.tono ?? 'info', accion: opciones.accion };
      // Máximo dos a la vez: con mala señal pueden llegar varios errores seguidos.
      setAvisos((lista) => [...lista.filter((a) => a.mensaje !== mensaje).slice(-1), aviso]);
      window.setTimeout(() => quitar(id), aviso.accion ? 8000 : 5000);
    },
    [quitar],
  );

  return (
    <AvisosContext.Provider value={mostrar}>
      {children}
      <div className="avisos" aria-live="polite" aria-atomic="false">
        {avisos.map((a) => (
          <div key={a.id} className={`aviso aviso--${a.tono}`} role={a.tono === 'error' ? 'alert' : 'status'}>
            <Icon nombre={a.tono === 'error' ? 'aviso' : a.tono === 'exito' ? 'check' : 'info'} tamano={20} />
            <span className="aviso__texto">{a.mensaje}</span>
            {a.accion && (
              <button
                type="button"
                className="aviso__accion"
                onClick={() => {
                  a.accion?.alHacer();
                  quitar(a.id);
                }}
              >
                {a.accion.etiqueta}
              </button>
            )}
            <button type="button" className="aviso__cerrar" aria-label="Cerrar aviso" onClick={() => quitar(a.id)}>
              <Icon nombre="cerrar" tamano={18} />
            </button>
          </div>
        ))}
      </div>
    </AvisosContext.Provider>
  );
}

// ------------------------------------------------------------------ diálogo

interface DialogoProps {
  abierto: boolean;
  titulo: string;
  alCerrar: () => void;
  children: ReactNode;
  pie?: ReactNode;
  ancho?: 'normal' | 'amplio';
}

export function Dialogo({ abierto, titulo, alCerrar, children, pie, ancho = 'normal' }: DialogoProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const idTitulo = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (abierto && !d.open) d.showModal?.();
    if (!abierto && d.open) d.close();
  }, [abierto]);
  return (
    <dialog
      ref={ref}
      className={`dialogo dialogo--${ancho}`}
      aria-labelledby={idTitulo}
      onCancel={(e) => {
        e.preventDefault();
        alCerrar();
      }}
    >
      {abierto && (
        <>
          <h2 id={idTitulo} className="dialogo__titulo">
            {titulo}
          </h2>
          <div className="dialogo__cuerpo">{children}</div>
          {pie && <div className="dialogo__pie">{pie}</div>}
        </>
      )}
    </dialog>
  );
}

// ------------------------------------------------------------------ confirmación

interface Confirmacion {
  titulo: string;
  mensaje: string;
  confirmar: string;
  cancelar?: string;
  peligro?: boolean;
}

type Confirmar = (c: Confirmacion) => Promise<boolean>;
const ConfirmarContext = createContext<Confirmar>(async () => false);

export function useConfirmar(): Confirmar {
  return useContext(ConfirmarContext);
}

export function ConfirmarProvider({ children }: { children: ReactNode }) {
  const [pendiente, setPendiente] = useState<(Confirmacion & { responder: (si: boolean) => void }) | null>(null);

  const confirmar = useCallback<Confirmar>(
    (c) => new Promise<boolean>((responder) => setPendiente({ ...c, responder })),
    [],
  );
  const responder = (si: boolean) => {
    pendiente?.responder(si);
    setPendiente(null);
  };
  const valor = useMemo(() => confirmar, [confirmar]);

  return (
    <ConfirmarContext.Provider value={valor}>
      {children}
      <Dialogo
        abierto={pendiente !== null}
        titulo={pendiente?.titulo ?? ''}
        alCerrar={() => responder(false)}
        pie={
          <>
            <Boton variante="neutro" onClick={() => responder(false)} autoFocus>
              {pendiente?.cancelar ?? 'Cancelar'}
            </Boton>
            <Boton variante={pendiente?.peligro ? 'peligro' : 'primario'} onClick={() => responder(true)}>
              {pendiente?.confirmar ?? 'Aceptar'}
            </Boton>
          </>
        }
      >
        <p>{pendiente?.mensaje}</p>
      </Dialogo>
    </ConfirmarContext.Provider>
  );
}
