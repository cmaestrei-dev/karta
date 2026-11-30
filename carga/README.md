# Prueba de carga

Se corre con [Locust](https://locust.io) contra una **copia** del sistema, nunca contra producción: la carga crearía tráfico falso, gastaría la capa gratuita de AWS y Atlas, y los límites por IP la frenarían.

## Cómo correrla

1. Levanta MongoDB: `docker compose up -d mongo`.
2. Levanta la copia de la API, desde `backend/`. Usa una base propia y límites por IP altos, porque toda la carga sale de un solo equipo:

   ```bash
   MONGO_URI='mongodb://karta:karta@localhost:27017/?authSource=admin' MONGO_DB=karta_carga \
   JWT_SECRET=copia-de-carga-secreto-largo-solo-local-123456 CORS_ORIGINS='*' \
   LIMITE_IP_POR_MINUTO=1000000 LIMITE_IP_PLANIFICAR_POR_MINUTO=1000000 LIMITE_IP_BUSCAR_POR_MINUTO=1000000 \
   .venv/bin/uvicorn src.infrastructure.main:app --port 8003 --workers 1
   ```

3. Instala Locust en un entorno aparte (`pip install locust`) y córrelo desde la raíz del repositorio:

   ```bash
   locust -f carga/locustfile.py --host http://localhost:8003 --headless \
          --html carga/informe.html --csv carga/resultados --csv-full-history --only-summary
   ```

El escenario (`locustfile.py`) simula viajeros con pausas de 1 a 3 s entre acciones:

| Acción | Peso |
|---|---|
| Ver los reportes del mapa | 24 % |
| Buscar un lugar | 24 % |
| Ver estaciones cercanas | 18 % |
| Pedir rutas sugeridas | 18 % |
| Ver las rutas que pasan cerca | 12 % |
| Consultar la salud del servicio | 6 % |

Sube en escalones de 10, 25, 50 y 100 usuarios simultáneos, de un minuto cada uno.

## Resultados del 29 de noviembre de 2026

En `resultados-2026-11-29/` están el informe HTML de Locust y los CSV.

- **Montaje:** una copia con el código de `main` (commit 1c432d0) en un solo proceso, como una instancia de Lambda, con MongoDB 8. Todo corrió en el mismo portátil (i5-8250U, 4 núcleos, 3,7 GB de RAM), junto con Locust.
- **Resultado:** 1.666 peticiones con 0 errores.

| Usuarios | Peticiones/s | Mediana | Percentil 95 |
|---|---|---|---|
| 10 | 4,4 | 31 ms | 0,7 s |
| 25 | 8,8 | 72 ms | 3,8 s |
| 50 | 7,7 | 0,6 s | 23 s |
| 100 | 5,3 | 10 s | 32 s |

**Qué muestran:**
- Una instancia sostiene unas 10 peticiones por segundo con esta mezcla.
- El cuello de botella son las rutas sugeridas, que son trabajo de CPU (numpy y shapely).
- En producción hoy limitan dos cosas: Lambda tiene un límite de 10 ejecuciones simultáneas en la cuenta, y MongoDB Atlas M0 admite 100 operaciones por segundo.
- Para miles de usuarios simultáneos hay que subir la concurrencia de Lambda, pasar Atlas a un plan pago y guardar en caché las rutas sugeridas.

El análisis completo está en el documento de la tercera entrega (Paso 5.1).
