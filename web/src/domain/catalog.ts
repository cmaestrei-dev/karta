/** Ilustraciones y colores de cada grupo y tipo de reporte (DESIGN.md · Códigos de grupo de reporte). */
import accidente from '../assets/ilustraciones/accidente.svg';
import acoso from '../assets/ilustraciones/acoso.svg';
import busLleno from '../assets/ilustraciones/bus_lleno.svg';
import busNoPasa from '../assets/ilustraciones/bus_no_pasa.svg';
import busVarado from '../assets/ilustraciones/bus_varado.svg';
import calleInundada from '../assets/ilustraciones/calle_inundada.svg';
import calleSola from '../assets/ilustraciones/calle_sola.svg';
import estacionCerrada from '../assets/ilustraciones/estacion_cerrada.svg';
import robo from '../assets/ilustraciones/robo.svg';
import trancon from '../assets/ilustraciones/trancon.svg';

const ILUSTRACIONES: Record<string, string> = {
  accidente,
  acoso,
  bus_lleno: busLleno,
  bus_no_pasa: busNoPasa,
  bus_varado: busVarado,
  calle_inundada: calleInundada,
  calle_sola: calleSola,
  estacion_cerrada: estacionCerrada,
  robo,
  trancon,
};

export function ilustracionDe(tipo: string): string | undefined {
  return ILUSTRACIONES[tipo];
}

export type Grupo = 'servicio' | 'via' | 'seguridad';

export function grupoValido(grupo: string): Grupo {
  return grupo === 'via' || grupo === 'seguridad' ? grupo : 'servicio';
}

/** Variables CSS del color pleno y suave del grupo. */
export function colorDeGrupo(grupo: string): { pleno: string; suave: string } {
  const g = grupoValido(grupo);
  return { pleno: `var(--${g})`, suave: `var(--${g}-suave)` };
}
