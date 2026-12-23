"""Configuración leída del entorno (archivo .env en desarrollo). Falla rápido si falta algo crítico."""
import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()


def _required(name: str) -> str:
    value = os.getenv(name)
    if not value:
        raise ValueError(f"Error Crítico: {name} no está configurada en el entorno.")
    return value


MONGO_URI = _required("MONGO_URI")
MONGO_DB = os.getenv("MONGO_DB", "karta")

JWT_SECRET = _required("JWT_SECRET")
if len(JWT_SECRET) < 32:
    raise ValueError("Error Crítico: JWT_SECRET debe tener al menos 32 caracteres.")
JWT_EXPIRE_MINUTES = int(os.getenv("JWT_EXPIRE_MINUTES", "10080"))  # 7 días

# Política de tratamiento de datos: fecha de vigencia y contacto del responsable. Van en la configuración del
# servidor, no en el repositorio público.
POLITICA_VIGENTE_DESDE = os.getenv("POLITICA_VIGENTE_DESDE", "[por definir]")
RESPONSABLE_CORREO = os.getenv("RESPONSABLE_CORREO", "[por definir]")
RESPONSABLE_TELEFONO = os.getenv("RESPONSABLE_TELEFONO", "[por definir]")
RESPONSABLE_DIRECCION = os.getenv("RESPONSABLE_DIRECCION", "[por definir]")

# Orígenes permitidos separados por coma (ej: "https://karta.app,http://localhost:5173").
CORS_ORIGINS = os.getenv("CORS_ORIGINS", "*").split(",")

# Límites de peticiones (OWASP API4): (máximo, ventana en segundos). Se leen en cada petición,
# así las pruebas pueden cambiarlos sin reiniciar la app.
LIMITE_REGISTRO = (int(os.getenv("LIMITE_REGISTRO_POR_HORA", "10")), 3600)  # por IP
LIMITE_LOGIN = (int(os.getenv("LIMITE_LOGIN_POR_MINUTO", "10")), 60)  # por IP
# Cuentas invisibles: una red con muchos teléfonos (la universidad) las crea seguido la primera vez.
LIMITE_CUENTAS_INVISIBLES = (int(os.getenv("LIMITE_CUENTAS_INVISIBLES_POR_HORA", "60")), 3600)  # por IP
LIMITE_REPORTES = (int(os.getenv("LIMITE_REPORTES_POR_10_MIN", "6")), 600)  # por viajero
LIMITE_VOTOS = (int(os.getenv("LIMITE_VOTOS_POR_10_MIN", "30")), 600)  # por viajero
LIMITE_AVISTAMIENTOS = (int(os.getenv("LIMITE_AVISTAMIENTOS_POR_10_MIN", "20")), 600)  # por viajero
# Un viaje compartido envía una posición cada ~30 s: 40 en 10 min dejan margen sin permitir abuso.
LIMITE_RESPUESTAS_PARADA = (int(os.getenv("LIMITE_RESPUESTAS_PARADA_POR_10_MIN", "5")), 600)  # por viajero
LIMITE_MARCAS = (int(os.getenv("LIMITE_MARCAS_POR_10_MIN", "10")), 600)  # por viajero
LIMITE_VIAJES_DE_MAPEO = (int(os.getenv("LIMITE_VIAJES_DE_MAPEO_POR_HORA", "6")), 3600)  # por viajero
LIMITE_POSICIONES = (int(os.getenv("LIMITE_POSICIONES_POR_10_MIN", "40")), 600)  # por viajero
LIMITE_APODOS = (int(os.getenv("LIMITE_APODOS_POR_10_MIN", "10")), 600)  # por viajero (intentos)
LIMITE_RESULTADOS_DE_VIAJE = (int(os.getenv("LIMITE_RESULTADOS_DE_VIAJE_POR_HORA", "6")), 3600)  # por viajero

# Por IP, en memoria y para todas las rutas (limite_en_memoria.py): (por minuto, ráfaga). Un viajero activo hace
# menos de 10 peticiones por minuto (la llegada y la posición, cada 30 s); planificar y buscar cuestan más.
LIMITE_IP_GENERAL = (int(os.getenv("LIMITE_IP_POR_MINUTO", "240")), 60)
LIMITE_IP_PLANIFICAR = (int(os.getenv("LIMITE_IP_PLANIFICAR_POR_MINUTO", "30")), 10)
LIMITE_IP_BUSCAR = (int(os.getenv("LIMITE_IP_BUSCAR_POR_MINUTO", "120")), 30)

# Cada cuántos segundos se guardan en la base los conteos del piloto (0: en cada petición). En Lambda se juntan en
# memoria para no escribir en Atlas por cada consulta de llegada.
CONTADORES_CADA_S = int(os.getenv("CONTADORES_CADA_S", "0"))

# La clave de las huellas que cuentan personas distintas por estadística (aportes.py). La pone el despliegue.
CLAVE_DE_APORTES = os.getenv("CLAVE_DE_APORTES", "")

# El bucket privado de S3 de la copia diaria (respaldo.py). Lo pone el despliegue.
RESPALDOS_BUCKET = os.getenv("RESPALDOS_BUCKET", "")

# El cliente web (web/, React) ya compilado: index.html y assets/. Si la carpeta existe, la API lo sirve en «/»
# (web_estatico.py); si no, «/» lleva a Swagger. Por defecto, web_estatico/ junto a src/ y data/: backend/ en el
# equipo, /app en Docker y la raíz del paquete en Lambda (deploy/aws/empaquetar.sh la copia de web/dist).
WEB_DIR = Path(os.getenv("WEB_DIR") or Path(__file__).resolve().parents[2] / "web_estatico")
# Servidores de teselas del mapa que puede usar el cliente web, separados por coma (la Política de Seguridad de
# Contenido los permite). Los mismos de la app: frontend/assets/mapa/*.json.
WEB_MAPA_HOSTS = [h.strip() for h in os.getenv("WEB_MAPA_HOSTS", "https://tiles.openfreemap.org").split(",")
                  if h.strip()]
