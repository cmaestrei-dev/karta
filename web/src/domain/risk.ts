/** Nivel de riesgo de una ruta: nunca solo color (DESIGN.md · The Nunca Solo Color Rule). */
export type NivelRiesgo = 'bajo' | 'medio' | 'alto' | 'critico' | 'sin_datos';

/** «CRÍTICO», «Alto», «sin datos»… → la clave normalizada. Lo desconocido es «sin datos», nunca «bajo». */
export function nivelDeRiesgo(nivel: string | null | undefined): NivelRiesgo {
  const n = (nivel ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
  if (n === 'bajo' || n === 'medio' || n === 'alto' || n === 'critico') return n;
  return 'sin_datos';
}

const ETIQUETAS: Record<NivelRiesgo, string> = {
  bajo: 'Riesgo bajo',
  medio: 'Riesgo medio',
  alto: 'Riesgo alto',
  critico: 'Riesgo crítico',
  sin_datos: 'Riesgo sin datos',
};

/** «Riesgo alto · 3 reportes». */
export function etiquetaDeRiesgo(nivel: string | null | undefined, reportes?: number): string {
  const base = ETIQUETAS[nivelDeRiesgo(nivel)];
  if (reportes === undefined || reportes <= 0) return base;
  return `${base} · ${reportes === 1 ? '1 reporte' : `${reportes} reportes`}`;
}
