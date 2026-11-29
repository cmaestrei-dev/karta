/** Aviso de privacidad (Ley 1581 de 2012) antes de abrir la cuenta invisible o cuando cambia la política. */
import { useEffect, useState, type MutableRefObject } from 'react';
import { errorMessage } from '../api/errors';
import { api } from '../api/karta';
import type { Politica } from '../api/types';
import { Dialogo } from '../components/feedback';
import { Icon, type NombreIcono } from '../components/Icon';
import { Boton, Cargando, ErrorConReintento } from '../components/ui';
import { POLITICA_URL } from '../config';

interface Props {
  abierto: boolean;
  porCambio: boolean;
  cache: MutableRefObject<Politica | null>;
  alResponder: (version: string | null) => void;
}

const PUNTOS: [NombreIcono, string][] = [
  ['persona', 'No te pedimos nombre ni correo: tu cuenta es un código al azar guardado en este navegador.'],
  ['lugar', 'Tu ubicación sirve para planificar y mostrar lo que está cerca, sin guardarla. Puedes negarla y elegir el punto a mano.'],
  ['megafono', 'Tus reportes se muestran a todos con tu alias y se borran solos en horas.'],
  ['info', 'Los datos se guardan en servidores de Amazon Web Services y MongoDB en Estados Unidos.'],
  ['escudo', 'Con los datos de todos hacemos estadísticas anónimas del transporte. No hay publicidad y nunca vendemos tus datos personales.'],
];

export function PrivacyDialog({ abierto, porCambio, cache, alResponder }: Props) {
  const [politica, setPolitica] = useState<Politica | null>(cache.current);
  const [error, setError] = useState<string | null>(null);
  const [mayorDeEdad, setMayorDeEdad] = useState(false);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    if (!abierto || politica) return;
    let vivo = true;
    api.politica().then(
      (p) => {
        if (!vivo) return;
        cache.current = p;
        setPolitica(p);
        setError(null);
      },
      (e) => vivo && setError(errorMessage(e)),
    );
    return () => {
      vivo = false;
    };
  }, [abierto, politica, cache, intento]);

  const cerrar = () => {
    setMayorDeEdad(false);
    alResponder(null);
  };

  return (
    <Dialogo
      abierto={abierto}
      titulo={porCambio ? 'Actualizamos la política de datos' : 'Antes de empezar'}
      alCerrar={cerrar}
      ancho="amplio"
      pie={
        <>
          <Boton variante="neutro" onClick={cerrar}>
            Ahora no
          </Boton>
          <Boton
            disabled={!politica || !mayorDeEdad}
            onClick={() => {
              if (!politica) return;
              setMayorDeEdad(false);
              alResponder(politica.version);
            }}
          >
            Acepto y continuar
          </Boton>
        </>
      }
    >
      {error ? (
        <ErrorConReintento mensaje={error} alReintentar={() => setIntento((n) => n + 1)} />
      ) : !politica ? (
        <Cargando texto="Cargando la política de datos…" />
      ) : (
        <>
          <p className="texto-suave">
            Karta funciona con lo que comparten sus viajeros. Para reportar, votar o guardar lugares abrimos una cuenta
            sin registro. Esto es lo que necesitas saber sobre tus datos:
          </p>
          <ul className="lista-aviso">
            {PUNTOS.map(([icono, texto]) => (
              <li key={texto}>
                <Icon nombre={icono} tamano={22} />
                <span>{texto}</span>
              </li>
            ))}
            <li>
              <Icon nombre="check" tamano={22} />
              <span>
                Puedes conocer, corregir y borrar tus datos desde «Tu cuenta» o escribiendo a {politica.correo}.
              </span>
            </li>
          </ul>
          <p>
            <a href={POLITICA_URL} target="_blank" rel="noopener noreferrer" className="enlace">
              Leer la política completa (versión {politica.version})
            </a>
          </p>
          <label className="casilla">
            <input type="checkbox" checked={mayorDeEdad} onChange={(e) => setMayorDeEdad(e.target.checked)} />
            <span>Tengo 18 años o más</span>
          </label>
        </>
      )}
    </Dialogo>
  );
}
