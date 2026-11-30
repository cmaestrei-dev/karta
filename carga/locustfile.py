"""
Prueba de carga de la API de Karta con Locust, contra una COPIA del sistema (nunca contra producción).

Cada usuario virtual es un viajero que abre el mapa, busca un destino y pide rutas, con pausas de 1 a 3 s entre
acciones. La carga sube en escalones (10, 25, 50 y 100 usuarios simultáneos, un minuto cada uno).

Uso (ver carga/README.md):
    locust -f carga/locustfile.py --host http://localhost:8003 --headless --html carga/informe.html \
           --csv carga/resultados
"""
import random

from locust import HttpUser, LoadTestShape, between, task

# Puntos reales de Cartagena (lat, lon) para orígenes y destinos.
PUNTOS = [
    (10.413958, -75.524358),  # Estación Bazurto
    (10.3990, -75.5545),      # Bocagrande
    (10.3885, -75.4705),      # Mandela
    (10.4005, -75.4950),      # Olaya Herrera
    (10.4236, -75.5491),      # Centro
    (10.3990, -75.5250),      # El Bosque
    (10.4120, -75.5400),      # Manga
    (10.4440, -75.5160),      # Crespo
    (10.3790, -75.4830),      # Ternera
    (10.3954, -75.4724),      # Patio Portal
]
BUSQUEDAS = ["bocagrande", "centro", "manga", "bazurto", "castillo", "popa", "crespo", "olaya", "portal",
             "ternera", "chambacu", "getsemani", "india catalina", "universidad", "clinica"]
CAJA_CENTRO = {"lon_min": -75.56, "lat_min": 10.38, "lon_max": -75.50, "lat_max": 10.43}


class Viajero(HttpUser):
    wait_time = between(1, 3)

    @task(4)
    def ver_reportes_del_mapa(self):
        self.client.get("/api/v1/incidents/", params=CAJA_CENTRO, name="GET /incidents (mapa)")

    @task(4)
    def buscar_lugar(self):
        self.client.get("/api/v1/places/search", params={"q": random.choice(BUSQUEDAS)}, name="GET /places/search")

    @task(3)
    def estaciones_cercanas(self):
        lat, lon = random.choice(PUNTOS)
        self.client.get("/api/v1/stops/nearby", params={"lat": lat, "lon": lon}, name="GET /stops/nearby")

    @task(2)
    def rutas_que_pasan_cerca(self):
        lat, lon = random.choice(PUNTOS)
        self.client.get("/api/v1/routes/nearby", params={"lat": lat, "lon": lon}, name="GET /routes/nearby")

    @task(3)
    def rutas_sugeridas(self):
        (olat, olon), (dlat, dlon) = random.sample(PUNTOS, 2)
        self.client.post("/api/v1/routes/suggest", name="POST /routes/suggest", json={
            "origen": {"lat": olat, "lon": olon}, "destino": {"lat": dlat, "lon": dlon},
            "salida": "2026-12-01T10:00:00-05:00"})

    @task(1)
    def salud(self):
        self.client.get("/api/v1/health", name="GET /health")


class Escalones(LoadTestShape):
    """10, 25, 50 y 100 viajeros simultáneos, un minuto cada escalón."""
    escalones = [(60, 10), (120, 25), (180, 50), (240, 100)]

    def tick(self):
        t = self.get_run_time()
        for fin, usuarios in self.escalones:
            if t < fin:
                return usuarios, 10
        return None
