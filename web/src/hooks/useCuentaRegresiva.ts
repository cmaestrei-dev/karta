import { useEffect, useState } from 'react';

/**
 * Segundos que faltan para poder reintentar después de un 429 (Retry-After). Se reinicia con cada error nuevo;
 * 0 = ya se puede.
 */
export function useCuentaRegresiva(segundos: number | null, clave: unknown): number {
  const [restantes, setRestantes] = useState(0);
  useEffect(() => {
    if (!segundos) {
      setRestantes(0);
      return;
    }
    const fin = Date.now() + segundos * 1000;
    setRestantes(segundos);
    const id = window.setInterval(() => {
      const r = Math.max(0, Math.ceil((fin - Date.now()) / 1000));
      setRestantes(r);
      if (r === 0) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [segundos, clave]);
  return restantes;
}
