import { useEffect, useState } from 'react';

/** El valor, pero solo después de `ms` sin cambios (para no pedir a la API con cada tecla). */
export function useDebounced<T>(valor: T, ms = 300): T {
  const [estable, setEstable] = useState(valor);
  useEffect(() => {
    const id = window.setTimeout(() => setEstable(valor), ms);
    return () => window.clearTimeout(id);
  }, [valor, ms]);
  return estable;
}
