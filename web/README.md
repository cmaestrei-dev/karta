# Karta web

Cliente web de Karta en React: el mismo producto que la app Flutter (`frontend/`), integrado a la misma API
(`backend/`). Mapa de Cartagena con los reportes de la comunidad y la troncal de Transcaribe, «¿A dónde vas?»,
rutas sugeridas con su riesgo y paso a paso, reportar (y editar o retirar lo propio), cuenta y lugares guardados.

- **Stack:** Vite · React 19 · TypeScript · React Router (modo hash) · MapLibre GL JS · CSS propio (sin kit de UI).
- **Diseño:** sistema «Bahía» de [`DESIGN.md`](../DESIGN.md): mismos colores en los dos temas (noche y día), Manrope,
  el mismo estilo de mapa (`frontend/assets/mapa/*.json`) y las mismas ilustraciones de los tipos de reporte.
- **Idioma:** español de Colombia.

## Scripts

```bash
npm install          # dependencias (Node 20 o más reciente; probado con Node 24)
npm run dev          # desarrollo en http://localhost:5173 (con proxy /api → http://localhost:8000)
npm run build        # verifica tipos (tsc) y compila en dist/ (index.html + assets/)
npm test             # pruebas unitarias (Vitest + Testing Library)
npm run lint         # ESLint
```

Prueba de integración contra un backend que esté corriendo (crea cuentas y reportes de prueba en esa base):

```bash
VITE_INTEGRACION_API=http://localhost:8000/api/v1 npx vitest run src/integracion.test.ts
```

## Variables de entorno

| Variable | Para qué | Por defecto |
| --- | --- | --- |
| `VITE_API_BASE_URL` | URL base de la API (se fija al compilar) | `/api/v1` (el mismo origen) |
| `VITE_INTEGRACION_API` | Solo para la prueba de integración | sin definir: la prueba se salta |

Con la API en otro puerto u otro dominio: `VITE_API_BASE_URL=http://localhost:8001/api/v1 npm run dev` (el backend
debe permitir ese origen en `CORS_ORIGINS`).

## Cómo lo sirve el backend

`npm run build` deja en `dist/` solo `index.html` y `assets/` (con hash en cada nombre). La API sirve esa carpeta en
`/` cuando `WEB_DIR` la apunta (por defecto `backend/web_estatico/`; `deploy/aws/empaquetar.sh` copia `web/dist` ahí
para Lambda), con caché larga para `assets/*` y sin caché para `index.html`:

```bash
cd web && npm ci && npm run build && cd ../backend
WEB_DIR=../web/dist uvicorn src.infrastructure.main:app   # la app en http://localhost:8000/
```

- **Rutas con `#`** (`/#/rutas`, `/#/reportes/abc`): el servidor no tiene que redirigir nada a `index.html`, y
  recargar cualquier pantalla funciona.
- **`base: './'`**: los assets se piden con rutas relativas, así funciona en la raíz o en una subcarpeta.
- **Content-Security-Policy:** todo es del mismo origen salvo el mapa (`https://tiles.openfreemap.org`, permitido en
  `WEB_MAPA_HOSTS`). Las letras, las ilustraciones y el worker de MapLibre van en `assets/`; no hay CDN ni Google Fonts.

## Estructura

```
src/
  api/          cliente HTTP (client.ts), mapeo de errores (errors.ts), un método por endpoint (karta.ts), tipos
  domain/       lógica pura: validaciones, cobertura de Cartagena, formatos, riesgo, colores de ruta, nivel
  session/      sesión (reducer, JWT, localStorage), aviso de privacidad, proveedor con la cuenta invisible
  state/        reducers del plan de viaje, reportes (lista y detalle con voto optimista), búsqueda, lugares
  map/          MapLibre: contexto del mapa, capas (troncal, estaciones, ruta), pines y marcas
  components/   botones, campos, opciones, avisos, diálogos e íconos (SVG en línea)
  screens/      una pantalla por flujo: Inicio, Buscar, PuntoElegido, Rutas, Reportar, DetalleReporte, Cuenta, Lugares
  styles/       tokens del sistema «Bahía» y estilos
```

Pantallas (`#/…`): `/` inicio · `/buscar?para=destino|origen|lugar` · `/punto?lat&lon` · `/rutas` · `/rutas/:i` ·
`/reportar` · `/reportes/:id` · `/reportes/:id/editar` · `/cuenta` · `/cuenta/entrar` · `/cuenta/registro` ·
`/lugares` · `/lugares/nuevo` · `/lugares/:id`.

## Lógica del lado del cliente

- **Cliente HTTP tipado** (`api/client.ts`): añade `Authorization: Bearer` cuando la ruta lo pide, corta a los 15 s
  (mala señal), cancela búsquedas viejas con `AbortController` y convierte cada error en un `ApiError`:
  401 → la sesión expiró (se limpia el token y, si era una cuenta registrada, se ofrece volver a entrar);
  403 → sin permiso, o falta aceptar la política vigente (se muestra el aviso y se reintenta);
  404 → ya no existe (un reporte vencido sale del mapa); 405 → acción aún no disponible en el servidor;
  409 → ya existe / ya votaste; 422 → el mensaje de cada campo a partir del `detail` de FastAPI;
  429 → «Demasiados intentos, intenta en N s» con la cabecera `Retry-After` (el botón cuenta hacia atrás);
  red caída → mensaje claro y botón para reintentar.
- **Sesión** (`session/`): token en `localStorage` con su vencimiento (`exp` del JWT), cuenta invisible
  (`/auth/anonymous` con un secreto aleatorio de este navegador, como el teléfono) o registrada. Registrarse desde la
  cuenta invisible conserva su reputación y sus lugares.
- **Validaciones** (`domain/validation.ts`, funciones puras): correo, contraseña (8 a 128, como el backend),
  confirmación, nombre, tipo de viajero, aceptar la política; preguntas obligatorias y opciones del tipo de reporte,
  código de ruta de Transcaribe (`^[ATXC]\d{3}E?$` y que exista); punto dentro de Cartagena (la misma caja que
  `backend/src/domain/geo.py`); nombre del lugar (1 a 40) y máximo 10 lugares; búsqueda de 2 a 80 letras;
  origen ≠ destino y hora de salida válida.
- **Estado** (React context + `useReducer`): sesión, tema, ubicación, plan de viaje, reportes del mapa y lugares.
  Los reducers son funciones puras probadas; las respuestas que llegan tarde (de una búsqueda o un destino anterior)
  se descartan por clave.
- **UI optimista:** «Sigue ahí / Ya no está» y «Gracias» cambian al instante y se deshacen si el servidor dice que no;
  eliminar un lugar también.
- **Accesibilidad:** cada pantalla enfoca su título y cambia el título de la pestaña; enlace «Saltar al panel»;
  pines del mapa como botones con nombre; opciones como radios nativos; errores unidos a su campo
  (`aria-describedby`, `aria-invalid`); avisos en región `aria-live`; diálogos `<dialog>` nativos; objetivos de
  48 px o más; el riesgo siempre con ícono y texto; respeta «reducir movimiento».
- **Diseño adaptable:** en pantallas anchas (proyector, escritorio) el panel es una columna a la izquierda del mapa;
  en el teléfono, una hoja inferior con tres alturas.

## Licencias de terceros

Manrope (SIL OFL 1.1, `src/assets/fonts/OFL-Manrope.txt`), MapLibre GL JS (BSD-3), íconos de Material Design
(Apache 2.0). Mapa: © OpenFreeMap · © colaboradores de OpenStreetMap (ODbL), con la atribución siempre visible.
