/** Proveedor de los lugares guardados: se cargan cuando hay sesión y se vacían al salir. */
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, type ReactNode } from 'react';
import { errorMessage } from '../api/errors';
import { api } from '../api/karta';
import type { SavedPlace, SavedPlaceInput } from '../api/types';
import { useSesion } from '../session/SessionContext';
import { lugaresInicial, lugaresReducer, type LugaresState } from './lugares';

interface LugaresApi {
  estado: LugaresState;
  cargar: () => void;
  crear: (datos: SavedPlaceInput) => Promise<SavedPlace>;
  actualizar: (id: string, cambios: Partial<SavedPlaceInput>) => Promise<SavedPlace>;
  eliminar: (id: string) => Promise<void>;
}

const LugaresContext = createContext<LugaresApi | null>(null);

export function useLugares(): LugaresApi {
  const ctx = useContext(LugaresContext);
  if (!ctx) throw new Error('useLugares fuera de LugaresProvider');
  return ctx;
}

export function LugaresProvider({ children }: { children: ReactNode }) {
  const [estado, dispatch] = useReducer(lugaresReducer, lugaresInicial);
  const { conSesion, conSesionYPolitica, state } = useSesion();

  const cargar = useCallback(() => {
    dispatch({ type: 'cargando' });
    api.savedPlaces().then(
      (lista) => dispatch({ type: 'cargados', lista }),
      (e) => dispatch({ type: 'fallo', error: errorMessage(e) }),
    );
  }, []);

  // Cada vez que cambia la cuenta (entrar, registrarse, salir) se recargan.
  useEffect(() => {
    if (conSesion) cargar();
    else dispatch({ type: 'sin_sesion' });
  }, [conSesion, state.token, cargar]);

  const crear = useCallback(
    async (datos: SavedPlaceInput) => {
      const lugar = await conSesionYPolitica(() => api.createPlace(datos));
      dispatch({ type: 'creado', lugar });
      cargar(); // si la sesión se abrió justo ahora, la carga inicial pudo no traerlo
      return lugar;
    },
    [conSesionYPolitica, cargar],
  );

  const actualizar = useCallback(
    async (id: string, cambios: Partial<SavedPlaceInput>) => {
      const lugar = await conSesionYPolitica(() => api.updatePlace(id, cambios));
      dispatch({ type: 'actualizado', lugar });
      return lugar;
    },
    [conSesionYPolitica],
  );

  const eliminar = useCallback(async (id: string) => {
    dispatch({ type: 'quitando', id });
    try {
      await api.deletePlace(id);
      dispatch({ type: 'quitado', id });
    } catch (e) {
      dispatch({ type: 'devolver', id });
      throw e;
    }
  }, []);

  const valor = useMemo(() => ({ estado, cargar, crear, actualizar, eliminar }), [estado, cargar, crear, actualizar, eliminar]);
  return <LugaresContext.Provider value={valor}>{children}</LugaresContext.Provider>;
}
