"""
El cliente web de Karta (web/, React) servido por la misma API: una sola URL, sin CORS ni otro despliegue.

Si config.WEB_DIR tiene index.html, «/» entrega la app y /assets/* sus archivos; si no, «/» lleva a Swagger, como
siempre. La carpeta se mira en cada petición (como los límites en config): basta con copiarla, y las pruebas pueden
cambiarla. La app navega con # (hash), así que no hacen falta más rutas que «/», «/index.html», «/assets/*» y los
archivos sueltos de la raíz (el ícono). Todo se registra después de los routers, así /api/v1/* manda siempre: una
ruta desconocida de la API sigue respondiendo el 404 en JSON, y las de un solo tramo también.

En Lambda, Mangum devuelve en base64 lo que no es texto (letras, imágenes), así que llegan intactos.
"""
from pathlib import Path

from fastapi import APIRouter, FastAPI, HTTPException, status
from fastapi.responses import FileResponse, RedirectResponse
from starlette.staticfiles import StaticFiles

from src.infrastructure import config

router = APIRouter(include_in_schema=False)

# El mismo cuerpo que el 404 de FastAPI para una ruta que no existe.
NO_ESTA = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")
UN_ANO = "public, max-age=31536000, immutable"  # Vite pone el hash del contenido en el nombre de cada asset


def carpeta_web() -> Path | None:
    """La carpeta del cliente compilado, si existe y trae su index.html."""
    carpeta = Path(config.WEB_DIR)
    return carpeta if (carpeta / "index.html").is_file() else None


def politica_de_contenido() -> str:
    """
    Content-Security-Policy de la app web: sus propios scripts y estilos, la API en el mismo origen y el mapa
    (estilo, teselas, letras e íconos de config.WEB_MAPA_HOSTS). Las respuestas de la API no la llevan, porque
    Swagger carga sus archivos de un CDN.
    """
    mapa = " ".join(config.WEB_MAPA_HOSTS)
    return "; ".join([
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",  # MapLibre y React ponen estilos en línea
        f"img-src 'self' data: blob: {mapa}",
        "font-src 'self' data:",
        f"connect-src 'self' {mapa}",
        "worker-src 'self' blob:",  # MapLibre dibuja las teselas en un worker creado desde un blob
        "child-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ])


def _encabezados(cache: str) -> dict[str, str]:
    return {"Cache-Control": cache, "Content-Security-Policy": politica_de_contenido(),
            "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin"}


def _index(carpeta: Path) -> FileResponse:
    # Sin caché, para que cada despliegue llegue de inmediato; los assets que pide sí se guardan.
    return FileResponse(carpeta / "index.html", media_type="text/html", headers=_encabezados("no-cache"))


@router.api_route("/", methods=["GET", "HEAD"])
def inicio():
    carpeta = carpeta_web()
    if carpeta is None:
        return RedirectResponse(url="/api/v1/docs")
    return _index(carpeta)


@router.api_route("/index.html", methods=["GET", "HEAD"])
def index():
    carpeta = carpeta_web()
    if carpeta is None:
        raise NO_ESTA
    return _index(carpeta)


@router.api_route("/{archivo}", methods=["GET", "HEAD"])
def archivo_de_la_raiz(archivo: str):
    """Un archivo suelto de la raíz del cliente (favicon.svg, robots.txt); nunca uno oculto ni de otra carpeta."""
    carpeta = carpeta_web()
    if carpeta is None or archivo.startswith("."):
        raise NO_ESTA
    ruta = carpeta / archivo
    if not ruta.is_file() or ruta.resolve().parent != carpeta.resolve():
        raise NO_ESTA
    return FileResponse(ruta, headers=_encabezados("public, max-age=3600"))


class _ArchivosConHash(StaticFiles):
    def file_response(self, *args, **kwargs):
        respuesta = super().file_response(*args, **kwargs)
        respuesta.headers.update(_encabezados(UN_ANO))
        return respuesta


class _Assets:
    """ASGI montado en /assets: StaticFiles sobre la carpeta assets/ del cliente que diga config.WEB_DIR."""

    def __init__(self):
        self._por_carpeta: dict[Path, StaticFiles] = {}

    async def __call__(self, scope, receive, send):
        carpeta = carpeta_web()
        if carpeta is None or not (carpeta / "assets").is_dir():
            raise NO_ESTA
        archivos = self._por_carpeta.get(carpeta)
        if archivos is None:
            archivos = self._por_carpeta[carpeta] = _ArchivosConHash(directory=carpeta / "assets")
        await archivos(scope, receive, send)


def instalar(app: FastAPI) -> None:
    """Registra el cliente web en la app. Va al final, después de todos los routers de la API."""
    app.mount("/assets", _Assets(), name="web-assets")
    app.include_router(router)
