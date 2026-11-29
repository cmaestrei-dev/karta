/**
 * Rutas de la app en modo hash (#/rutas, #/reportes/abc...): el backend sirve solo index.html y /assets, sin
 * redirigir otras rutas a index.html, así que la ruta vive después del «#» y nunca llega al servidor.
 */
import { createHashRouter, Navigate, RouterProvider, useRouteError } from 'react-router';
import { AvisosProvider, ConfirmarProvider } from './components/feedback';
import { Boton } from './components/ui';
import { MapaProvider } from './map/MapContext';
import { AppShell } from './screens/AppShell';
import { Cuenta, Entrar, Registro } from './screens/Cuenta';
import { DetalleReporte, EditarReporte } from './screens/DetalleReporte';
import { Buscar } from './screens/Buscar';
import { Inicio } from './screens/Inicio';
import { FormLugar, Lugares } from './screens/Lugares';
import { PuntoElegido } from './screens/PuntoElegido';
import { Reportar } from './screens/Reportar';
import { DetalleRuta, Rutas } from './screens/Rutas';
import { SessionProvider } from './session/SessionContext';
import { GeoProvider, PlanProvider, ReportesProvider, TemaProvider } from './state/AppState';
import { LugaresProvider } from './state/LugaresContext';

/** Los proveedores que necesitan el router (la sesión navega a «Entrar» cuando expira). */
function Raiz() {
  return (
    <AvisosProvider>
      <ConfirmarProvider>
        <SessionProvider>
          <TemaProvider>
            <GeoProvider>
              <ReportesProvider>
                <LugaresProvider>
                  <PlanProvider>
                    <MapaProvider>
                      <AppShell />
                    </MapaProvider>
                  </PlanProvider>
                </LugaresProvider>
              </ReportesProvider>
            </GeoProvider>
          </TemaProvider>
        </SessionProvider>
      </ConfirmarProvider>
    </AvisosProvider>
  );
}

function ErrorGeneral() {
  const error = useRouteError();
  console.error(error);
  return (
    <div className="error-general" role="alert">
      <h1>Algo salió mal</h1>
      <p>Karta tuvo un problema al mostrar esta pantalla. Recargar suele arreglarlo.</p>
      <Boton
        icono="recargar"
        onClick={() => {
          window.location.hash = '#/';
          window.location.reload();
        }}
      >
        Volver a empezar
      </Boton>
    </div>
  );
}

const router = createHashRouter([
  {
    path: '/',
    element: <Raiz />,
    errorElement: <ErrorGeneral />,
    children: [
      { index: true, element: <Inicio /> },
      { path: 'buscar', element: <Buscar /> },
      { path: 'punto', element: <PuntoElegido /> },
      { path: 'rutas', element: <Rutas /> },
      { path: 'rutas/:indice', element: <DetalleRuta /> },
      { path: 'reportar', element: <Reportar /> },
      { path: 'reportes/:id', element: <DetalleReporte /> },
      { path: 'reportes/:id/editar', element: <EditarReporte /> },
      { path: 'cuenta', element: <Cuenta /> },
      { path: 'cuenta/entrar', element: <Entrar /> },
      { path: 'cuenta/registro', element: <Registro /> },
      { path: 'lugares', element: <Lugares /> },
      { path: 'lugares/nuevo', element: <FormLugar /> },
      { path: 'lugares/:id', element: <FormLugar /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
