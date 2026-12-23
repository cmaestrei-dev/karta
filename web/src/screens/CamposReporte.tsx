/** Las preguntas de un tipo de reporte (opciones o código de ruta), compartidas por «Reportar» y «Editar». */
import { useEffect, useState } from 'react';
import { api } from '../api/karta';
import type { Campo, RouteGeometry, TipoReporte } from '../api/types';
import { Icon } from '../components/Icon';
import { Chips } from '../components/ui';
import type { Punto } from '../domain/geo';
import type { Errores } from '../domain/validation';

let todasLasRutas: Promise<{ codigo: string; nombre: string; tipo: string }[]> | null = null;

/** Todas las rutas de Transcaribe (código, nombre, tipo), pedidas una sola vez. */
export function cargarTodasLasRutas() {
  todasLasRutas ??= api.routes().then(
    (rutas: RouteGeometry[]) =>
      rutas.map((r) => ({ codigo: r.codigo, nombre: r.nombre, tipo: r.tipo })).sort((a, b) => a.codigo.localeCompare(b.codigo)),
    (e) => {
      todasLasRutas = null; // se reintenta la próxima vez
      throw e;
    },
  );
  return todasLasRutas;
}

/** Las rutas que pasan cerca del punto (estaciones a 600 m y paraderos a 500 m), para responder con un toque. */
export function useRutasCerca(punto: Punto | null): string[] {
  const [rutas, setRutas] = useState<string[]>([]);
  const clave = punto ? `${punto.lat.toFixed(4)},${punto.lon.toFixed(4)}` : '';
  useEffect(() => {
    if (!punto) return;
    const controller = new AbortController();
    Promise.allSettled([
      api.nearbyStops(punto.lat, punto.lon, 600, 3, controller.signal),
      api.nearbyRoutes(punto.lat, punto.lon, 500, 8, controller.signal),
    ]).then(([estaciones, paraderos]) => {
      if (controller.signal.aborted) return;
      const codigos = new Set<string>();
      if (estaciones.status === 'fulfilled') estaciones.value.forEach((e) => e.rutas.forEach((r) => codigos.add(r)));
      if (paraderos.status === 'fulfilled') paraderos.value.forEach((r) => codigos.add(r.ruta));
      setRutas([...codigos].sort().slice(0, 10));
    });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);
  return rutas;
}

/** La lista completa de códigos (para validar «Otra» contra rutas que existen). */
export function useTodasLasRutas(activo: boolean) {
  const [rutas, setRutas] = useState<{ codigo: string; nombre: string; tipo: string }[] | null>(null);
  useEffect(() => {
    if (!activo) return;
    let vivo = true;
    cargarTodasLasRutas().then(
      (r) => vivo && setRutas(r),
      () => vivo && setRutas(null),
    );
    return () => {
      vivo = false;
    };
  }, [activo]);
  return rutas;
}

const OTRA = '__otra';

function CampoRuta({
  campo,
  valor,
  alCambiar,
  error,
  cerca,
  todas,
}: {
  campo: Campo;
  valor: string;
  alCambiar: (v: string) => void;
  error?: string;
  cerca: string[];
  todas: { codigo: string; nombre: string; tipo: string }[] | null;
}) {
  const [otra, setOtra] = useState(() => valor !== '' && !cerca.includes(valor));
  const mostrarOtra = otra || cerca.length === 0;
  const opciones = [...cerca.map((c) => ({ valor: c, etiqueta: c })), { valor: OTRA, etiqueta: 'Otra' }];
  const idSelect = `ruta-${campo.clave}`;

  return (
    <div className="pregunta-ruta">
      {cerca.length > 0 ? (
        <Chips
          nombre={campo.clave}
          leyenda={campo.pregunta}
          opcional={!campo.obligatorio}
          opciones={opciones}
          valor={mostrarOtra ? OTRA : valor}
          error={mostrarOtra ? undefined : error}
          alCambiar={(v) => {
            if (v === OTRA) {
              setOtra(true);
              alCambiar('');
            } else {
              setOtra(false);
              alCambiar(v);
            }
          }}
        />
      ) : (
        <p className="pregunta__titulo">
          {campo.pregunta}
          {!campo.obligatorio && <span className="pregunta__opcional"> · opcional</span>}
        </p>
      )}
      {mostrarOtra && (
        <div className={['campo', error && 'campo--error'].filter(Boolean).join(' ')}>
          <label htmlFor={idSelect} className="campo__etiqueta">
            Código de la ruta
          </label>
          {todas ? (
            <select
              id={idSelect}
              className="campo__input"
              value={valor}
              onChange={(e) => alCambiar(e.target.value)}
              aria-invalid={error ? true : undefined}
            >
              <option value="">Elige la ruta…</option>
              {['troncal', 'pretroncal', 'alimentadora', 'complementaria', 'buseta'].map((tipo) => {
                const del_tipo = todas.filter((r) => r.tipo === tipo);
                if (del_tipo.length === 0) return null;
                return (
                  <optgroup key={tipo} label={tipo.charAt(0).toUpperCase() + tipo.slice(1)}>
                    {del_tipo.map((r) => (
                      <option key={r.codigo} value={r.codigo}>
                        {r.codigo} · {r.nombre.replace(/^\S+\s+\S+\s+-\s+/, '')}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          ) : (
            <input
              id={idSelect}
              className="campo__input"
              value={valor}
              placeholder="Ej.: T103, X104, A107"
              maxLength={6}
              autoCapitalize="characters"
              onChange={(e) => alCambiar(e.target.value.toUpperCase())}
              aria-invalid={error ? true : undefined}
            />
          )}
          {error && (
            <p className="campo__error">
              <Icon nombre="info" tamano={16} /> {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function CamposDelTipo({
  tipo,
  respuestas,
  alResponder,
  errores,
  rutasCerca,
  todasLasRutas,
}: {
  tipo: TipoReporte;
  respuestas: Record<string, string>;
  alResponder: (clave: string, valor: string) => void;
  errores: Errores;
  rutasCerca: string[];
  todasLasRutas: { codigo: string; nombre: string; tipo: string }[] | null;
}) {
  return (
    <>
      {tipo.campos.map((campo) =>
        campo.tipo === 'ruta' ? (
          <CampoRuta
            key={campo.clave}
            campo={campo}
            valor={respuestas[campo.clave] ?? ''}
            alCambiar={(v) => alResponder(campo.clave, v)}
            error={errores[campo.clave]}
            cerca={rutasCerca}
            todas={todasLasRutas}
          />
        ) : (
          <Chips
            key={campo.clave}
            nombre={campo.clave}
            leyenda={campo.pregunta}
            opcional={!campo.obligatorio}
            desmarcable={!campo.obligatorio}
            opciones={campo.opciones}
            valor={respuestas[campo.clave] ?? ''}
            alCambiar={(v) => alResponder(campo.clave, v)}
            error={errores[campo.clave]}
          />
        ),
      )}
    </>
  );
}

/** Los errores del servidor (422) llevados a los campos del formulario. */
export function erroresDelServidor(campos: Record<string, string>): Errores {
  const e: Errores = {};
  for (const [campo, mensaje] of Object.entries(campos)) {
    const deUbicacion = campo === 'latitud' || campo === 'longitud' || (campo === '_' && /cobertura|Cartagena/i.test(mensaje));
    if (deUbicacion) e.ubicacion ??= mensaje;
    else if (campo === '_' || campo.startsWith('detalles')) e._ ??= mensaje;
    else e[campo] = mensaje;
  }
  return e;
}
