# Ejecutar Karta localmente

Guía corta para levantar la API de Karta con su base de datos en un equipo propio, probarla y restaurar la base entregada. Los detalles de desarrollo están en [desarrollo.md](desarrollo.md).

## Requisitos

- **Docker** con Docker Compose v2 (Docker Desktop en Windows o macOS; `docker` y el plugin `compose` en Linux).
- Para las pruebas automáticas: **Python 3.12**.
- Para la colección Postman en la terminal: **Node.js 18** o más reciente (o la app de Postman).
- Los puertos **8000** (API) y **27017** (MongoDB) libres.

## Levantar la API y la base

Desde la raíz del repositorio:

```bash
docker compose up --build
```

Esto levanta dos contenedores:

| Servicio | Qué es | Dirección |
|---|---|---|
| `mongo` | MongoDB 8, usuario `karta`, contraseña `karta`, base `karta` | `localhost:27017` (solo desde el mismo equipo) |
| `api` | La API de FastAPI | <http://localhost:8000> |

- **Swagger** (documentación interactiva): <http://localhost:8000/api/v1/docs>. ReDoc: <http://localhost:8000/api/v1/redoc>.
- **Estado:** <http://localhost:8000/api/v1/health> debe responder `"database": "up"`.
- **Usuario de demostración:** `demo@karta.app`, contraseña `KartaDemo2026` (definidos en `docker-compose.yml`). En Swagger, usa **POST /api/v1/auth/login**, copia el `access_token` y pégalo en **Authorize**.
- **Cliente web:** si se compiló (`cd web && npm ci && npm run build`), la API lo sirve en <http://localhost:8000/>. Si no, esa dirección lleva a Swagger.

Para detenerlo: `Ctrl+C` y luego `docker compose down` (con `docker compose down -v` se borra también la base).

## Cómo se crea la base

No hay que crear nada a mano. Al arrancar, el contenedor `api` corre `python -m src.infrastructure.seed`, que:

1. Crea los índices: geoespaciales `2dsphere` en rutas, estaciones, lugares, paraderos y reportes, únicos en correos y votos, y TTL para lo que vence solo (reportes, votos, límites de peticiones).
2. Carga los **datos de referencia** desde los archivos JSON versionados en `backend/data/`:

| Colección | Archivo | Contenido |
|---|---|---|
| `transit_routes` | `transcaribe.json` | 24 rutas de Transcaribe con su trazado (OpenStreetMap) |
| `stations` | `transcaribe.json` | Estaciones con las rutas que paran en cada una |
| `places` | `lugares.json` | Lugares buscables de Cartagena |
| `route_stops`, `route_directions` | `paraderos.json` | 1.012 paraderos oficiales con su ubicación (GTFS de Transcaribe) |
| `route_schedules` | `horarios.json` | Horario de cada ruta |
| `intersections`, `address_crossings` | `cruces.json`, `nomenclatura.json` | Cruces de calles para nombrar paraderos y buscar direcciones |

3. Crea el usuario de demostración y cuatro reportes de ejemplo (vencen según su tipo).

La carga es idempotente: guarda una huella de cada archivo en la colección `reference_data` y solo recarga lo que cambió. Las demás colecciones (`users`, con sus lugares guardados embebidos; `incidents`, `incident_votes`, `incident_thanks`…) se llenan al usar la API.

## Restaurar la base entregada

Con la entrega va la carpeta `base-de-datos/` con las colecciones de referencia exportadas (un archivo `.json` por colección, un documento por línea en JSON extendido de MongoDB). Se generó con:

```bash
cd backend
MONGO_URI="mongodb://karta:karta@localhost:27017/?authSource=admin" MONGO_DB=karta \
  python -m scripts.exportar_bd --salida ../entrega/base-de-datos
```

Para restaurarla en el MongoDB del `docker compose`, con `mongoimport` (viene dentro del contenedor `mongo`):

```bash
docker compose up -d mongo
docker cp base-de-datos "$(docker compose ps -q mongo)":/tmp/bd
docker compose exec mongo sh -c 'cd /tmp/bd && for f in *.json; do
  mongoimport --uri "mongodb://karta:karta@localhost:27017/karta?authSource=admin" \
    --collection "${f%.json}" --mode upsert --file "$f"; done'
```

Con `mongoimport` instalado en el equipo (MongoDB Database Tools), basta el ciclo `for` desde la carpeta `base-de-datos/`. `--mode upsert` permite correrlo varias veces. Después, `docker compose up` crea los índices y, como las huellas coinciden, no recarga nada. Para revisar los datos se puede usar MongoDB Compass con `mongodb://karta:karta@localhost:27017/?authSource=admin`.

## Correr las pruebas

**Pruebas automáticas del backend** (pytest; usan una base aparte y desechable en el mismo MongoDB):

```bash
docker compose up -d mongo
cd backend
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
python -m pytest -q
```

**Colección Postman** (con la API levantada):

```bash
npx --yes newman run postman/Karta.postman_collection.json -e postman/Karta.local.postman_environment.json
```

O en Postman: importa los archivos de [postman/](../postman), elige el entorno «Karta · local» y corre la colección. Detalles en [postman/README.md](../postman/README.md).
