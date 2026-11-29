/** Niveles por reputación (backend/src/domain/reportes.py · NIVELES): todos empiezan en 100, nivel 1. */
const UMBRALES: [number, number][] = [
  [150, 2],
  [200, 3],
  [300, 4],
  [450, 5],
];

export interface AvanceDeNivel {
  nivel: number;
  /** Reputación que pide el siguiente nivel, o null en el nivel 5. */
  siguiente: number | null;
  /** De 0 a 1, cuánto lleva del tramo actual. */
  progreso: number;
}

export function avanceDeNivel(reputacion: number): AvanceDeNivel {
  let nivel = 1;
  let desde = 100;
  for (const [umbral, n] of UMBRALES) {
    if (reputacion >= umbral) {
      nivel = n;
      desde = umbral;
    }
  }
  const siguiente = UMBRALES.find(([, n]) => n === nivel + 1)?.[0] ?? null;
  if (siguiente === null) return { nivel, siguiente: null, progreso: 1 };
  const progreso = Math.min(1, Math.max(0, (reputacion - desde) / (siguiente - desde)));
  return { nivel, siguiente, progreso };
}
