/** Cómo se dicen en pantalla tiempos, distancias y respuestas, en español de Colombia. */
import type { GrupoReporte, Incident, TipoReporte } from '../api/types';

const MINUTO = 60_000;

/** «justo ahora», «hace 5 min», «hace 2 h», «hace 1 día». */
export function haceCuanto(fechaIso: string, ahora: number = Date.now()): string {
  const t = Date.parse(fechaIso);
  if (Number.isNaN(t)) return '';
  const min = Math.floor((ahora - t) / MINUTO);
  if (min < 1) return 'justo ahora';
  if (min < 60) return `hace ${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  return dias === 1 ? 'hace 1 día' : `hace ${dias} días`;
}

/** Cuánto le queda visible a un reporte: «Visible 40 min más», «Visible 2 h más», o «Por vencer». */
export function quedaVisible(expiraIso: string, ahora: number = Date.now()): string {
  const t = Date.parse(expiraIso);
  if (Number.isNaN(t)) return '';
  const min = Math.ceil((t - ahora) / MINUTO);
  if (min <= 1) return 'Por vencer';
  if (min < 60) return `Visible ${min} min más`;
  const horas = Math.floor(min / 60);
  const resto = min % 60;
  return resto >= 10 ? `Visible ${horas} h ${resto} min más` : `Visible ${horas} h más`;
}

/** «45 min», «1 h 5 min». */
export function minutos(valor: number): string {
  if (valor < 60) return `${Math.max(0, Math.round(valor))} min`;
  const h = Math.floor(valor / 60);
  const m = Math.round(valor % 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** «660 m», «1,2 km» (coma decimal). */
export function metros(valor: number): string {
  if (valor < 1000) return `${Math.round(valor / 10) * 10} m`;
  return `${(valor / 1000).toFixed(1).replace('.', ',')} km`;
}

/** «1 hora», «30 min», «12 horas»: cuánto vive un reporte si nadie lo confirma. */
export function vigenciaEnPalabras(vigenciaMin: number): string {
  if (vigenciaMin < 60) return `${vigenciaMin} min`;
  const horas = Math.floor(vigenciaMin / 60);
  const resto = vigenciaMin % 60;
  const enHoras = horas === 1 ? '1 hora' : `${horas} horas`;
  return resto === 0 ? enHoras : `${enHoras} y ${resto} min`;
}

/** Lo que dice el botón de enviar, con la ruta si ya se eligió: «el T103 no pasa», «trancón». */
export function fraseDeEnvio(tipo: TipoReporte, respuestas: Record<string, string>): string {
  const ruta = respuestas.ruta?.trim().toUpperCase();
  if (tipo.clave === 'bus_no_pasa') return ruta ? `el ${ruta} no pasa` : 'el bus no pasa';
  if (tipo.clave === 'bus_lleno') return ruta ? `el ${ruta} no paró` : 'el bus no paró';
  if (tipo.clave === 'bus_varado' && ruta) return `bus ${ruta} varado`;
  return tipo.nombre ? tipo.nombre[0].toLowerCase() + tipo.nombre.slice(1) : '';
}

/** «Ruta T103 · 20 min»: las respuestas del reporte en palabras, en el orden de las preguntas. */
export function resumenDetalles(tipo: TipoReporte | undefined, detalles: Record<string, string>): string {
  if (!tipo) return Object.values(detalles).join(' · ');
  const partes: string[] = [];
  for (const campo of tipo.campos) {
    const valor = detalles[campo.clave];
    if (!valor) continue;
    if (campo.tipo === 'ruta') partes.push(`Ruta ${valor}`);
    else partes.push(campo.opciones.find((o) => o.valor === valor)?.etiqueta ?? valor);
  }
  return partes.join(' · ');
}

export function buscarTipo(catalogo: GrupoReporte[] | null, clave: string): TipoReporte | undefined {
  for (const grupo of catalogo ?? []) {
    const tipo = grupo.tipos.find((t) => t.clave === clave);
    if (tipo) return tipo;
  }
  return undefined;
}

/** Nombre del tipo aunque el catálogo no haya cargado: «calle_inundada» → «Calle inundada». */
export function nombreDeTipo(catalogo: GrupoReporte[] | null, clave: string): string {
  return buscarTipo(catalogo, clave)?.nombre ?? (clave.charAt(0).toUpperCase() + clave.slice(1)).replace(/_/g, ' ');
}

/** Para el lector de pantalla: «Trancón en Av. Pedro de Heredia, 3 confirmaciones». */
export function etiquetaDeReporte(catalogo: GrupoReporte[] | null, i: Incident): string {
  const partes = [nombreDeTipo(catalogo, i.tipo)];
  if (i.lugar) partes[0] += ` en ${i.lugar}`;
  if (i.votos_si > 0) partes.push(i.votos_si === 1 ? '1 confirmación' : `${i.votos_si} confirmaciones`);
  return partes.join(', ');
}

/** Iniciales para el avatar: «Ana P.» → «AP», «Viajero sin cuenta» → «VS». */
export function iniciales(alias: string | null | undefined): string {
  const partes = (alias ?? '').replace(/\./g, '').split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  return (partes[0][0] + (partes[1]?.[0] ?? '')).toUpperCase();
}

/** Hora de Colombia (UTC−5 todo el año, sin horario de verano) de una fecha ISO: «5:15 p. m.». */
export function horaColombia(fechaIso: string): string {
  const t = Date.parse(fechaIso);
  if (Number.isNaN(t)) return '';
  const d = new Date(t - 5 * 3_600_000);
  const h = d.getUTCHours();
  const m = d.getUTCMinutes().toString().padStart(2, '0');
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${h < 12 ? 'a. m.' : 'p. m.'}`;
}
