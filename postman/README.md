# Colección Postman de Karta

Las pruebas de la API de Karta, listas para correr en Postman o en la terminal con `newman`.

| Archivo | Qué es |
|---|---|
| `Karta.postman_collection.json` | La colección (formato v2.1): 53 peticiones en 7 carpetas, cada una con sus pruebas (`pm.test`) |
| `Karta.local.postman_environment.json` | Entorno «Karta · local»: `baseUrl` = `http://localhost:8000/api/v1` |
| `Karta.produccion.postman_environment.json` | Entorno «Karta · producción»: cambia `REEMPLAZAR` en `baseUrl` por la Function URL de AWS Lambda |

## Qué prueba

| Carpeta | Peticiones |
|---|---|
| Sistema | Salud del servicio y versión vigente de la política de datos |
| Autenticación | Cuenta invisible, registro con correo aleatorio, correo repetido (409), contraseña débil (422), inicio de sesión, contraseña incorrecta (401), inyección NoSQL `{"$ne": null}` (422), mi perfil con y sin token |
| Lugares | Buscador, nombre de un punto del mapa, texto muy corto y punto fuera de Cartagena (422) |
| Rutas | Troncales, página de la T103, paraderos oficiales de la A107, rutas sugeridas Mandela → Bocagrande, fuera de Cartagena (422), estaciones cercanas, rutas que pasan cerca, riesgo de una ruta |
| Incidentes | El CRUD completo: tipos, reportar, listar por área, detalle, corregir (PATCH), corregir con datos inválidos (422), el de otro (403) y sin sesión (401), «¿Sigue ahí?» de otro viajero, sobre el propio (403) y repetido (409), «Gracias», reputación del autor, retirar el de otro (403), retirar el propio (DELETE, 204), detalle después (404), reportar fuera de Cartagena (422) y sin sesión (401) |
| Lugares guardados | Guardar, listar, editar (PATCH), el de otro (404), fuera de Cartagena (422), eliminar (DELETE) y comprobar que ya no está |
| Usuario | Aceptar el aviso de privacidad, una versión vieja (409) y el perfil con impacto e insignias |

Las peticiones van encadenadas: las pruebas guardan en variables de la colección lo que usan las siguientes (`politica`, `token`, `tokenVecino`, `incidenteId`, `lugarId`). Por eso la colección **se corre completa y en orden**. Cada corrida registra una viajera nueva con un correo aleatorio y una cuenta invisible nueva: se puede repetir sobre la misma base.

## Antes: levantar la API

Desde la raíz del repositorio:

```bash
docker compose up --build
```

La API queda en `http://localhost:8000` (Swagger en `http://localhost:8000/api/v1/docs`). Ver [docs/ejecutar-localmente.md](../docs/ejecutar-localmente.md).

## En Postman

1. **Import** → arrastra los tres archivos `.json` de esta carpeta.
2. Arriba a la derecha, elige el entorno **Karta · local**.
3. Clic derecho en la colección **Karta API** → **Run collection** → **Run Karta API**.
4. Las 53 peticiones deben salir en verde (89 pruebas).

Para probar una petición suelta, corre antes «Sistema» y «Autenticación», que dejan la versión de la política y los tokens.

## En la terminal (newman)

Con Node.js 18 o más reciente, desde la raíz del repositorio:

```bash
npx --yes newman run postman/Karta.postman_collection.json -e postman/Karta.local.postman_environment.json
```

Debe terminar con `failed 0` en `requests` y en `assertions`.

## Límites de peticiones

La API limita los intentos por IP y por viajero (OWASP API4) y responde `429` con el encabezado `Retry-After`. El `docker-compose.yml` de desarrollo sube los de registro (60 por hora), inicio de sesión (30 por minuto) y el general por IP (1.200 por minuto) para que la colección se pueda correr muchas veces seguidas. Contra producción, que usa los límites normales (10 registros por hora y 10 inicios de sesión por minuto por IP), córrela pocas veces por hora: si una petición da 429, espera los segundos que indica `Retry-After`.
