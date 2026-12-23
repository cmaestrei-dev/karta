"""El cliente web (React) servido por la misma API, sin quitarle nada a /api/v1."""
import base64

import pytest

LETRA = bytes(range(256)) * 4  # binario de verdad: no es UTF-8 válido


@pytest.fixture
def web(tmp_path, monkeypatch):
    """Una compilación mínima del cliente, como la deja `npm run build` en web/dist."""
    from src.infrastructure import config
    (tmp_path / "index.html").write_text('<!doctype html><div id="root">Karta web</div>', encoding="utf-8")
    (tmp_path / "favicon.svg").write_text("<svg xmlns='http://www.w3.org/2000/svg'/>", encoding="utf-8")
    (tmp_path / ".env").write_text("SECRETO=1", encoding="utf-8")
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "index-abc123.js").write_text("console.log('karta')", encoding="utf-8")
    (tmp_path / "assets" / "manrope-abc123.woff2").write_bytes(LETRA)
    monkeypatch.setattr(config, "WEB_DIR", tmp_path)
    return tmp_path


@pytest.fixture
def sin_web(tmp_path, monkeypatch):
    from src.infrastructure import config
    monkeypatch.setattr(config, "WEB_DIR", tmp_path / "no-existe")


def test_sin_el_cliente_la_raiz_lleva_a_swagger(api, sin_web):
    respuesta = api.get("/", follow_redirects=False)
    assert respuesta.status_code == 307 and respuesta.headers["location"] == "/api/v1/docs"
    assert api.get("/index.html").status_code == 404
    assert api.get("/assets/index-abc123.js").status_code == 404
    assert api.get("/favicon.svg").json() == {"detail": "Not Found"}


def test_con_el_cliente_la_raiz_entrega_la_app(api, web):
    respuesta = api.get("/")
    assert respuesta.status_code == 200 and "Karta web" in respuesta.text
    assert respuesta.headers["content-type"].startswith("text/html")
    assert respuesta.headers["cache-control"] == "no-cache"
    politica = respuesta.headers["content-security-policy"]
    assert "script-src 'self'" in politica and "frame-ancestors 'none'" in politica
    assert "https://tiles.openfreemap.org" in politica and "worker-src 'self' blob:" in politica
    assert respuesta.headers["x-content-type-options"] == "nosniff"
    assert api.get("/index.html").text == respuesta.text
    assert api.head("/").status_code == 200


def test_los_assets_y_los_archivos_de_la_raiz(api, web):
    js = api.get("/assets/index-abc123.js")
    assert js.status_code == 200 and js.text == "console.log('karta')"
    assert "javascript" in js.headers["content-type"]
    assert "immutable" in js.headers["cache-control"]
    letra = api.get("/assets/manrope-abc123.woff2")
    assert letra.status_code == 200 and letra.content == LETRA
    assert api.get("/favicon.svg").status_code == 200
    # Nada fuera de lo publicado: ni ocultos, ni carpetas, ni lo que no existe.
    assert api.get("/.env").status_code == 404
    assert api.get("/assets").status_code == 404
    assert api.get("/assets/no-existe.js").json() == {"detail": "Not Found"}


def test_la_web_se_puede_instalar_desde_el_navegador(api, web):
    """El manifiesto y los íconos de la raíz: «Agregar a la pantalla principal» mientras la app no esté en Play."""
    (web / "manifest.webmanifest").write_text('{"name": "Karta", "start_url": "/"}', encoding="utf-8")
    (web / "icon-512.png").write_bytes(b"\x89PNG\r\n\x1a\n" + LETRA)
    manifiesto = api.get("/manifest.webmanifest")
    assert manifiesto.status_code == 200 and manifiesto.json()["start_url"] == "/"
    assert manifiesto.headers["content-type"].startswith("application/manifest+json")
    icono = api.get("/icon-512.png")
    assert icono.status_code == 200 and icono.headers["content-type"] == "image/png"
    assert icono.content.endswith(LETRA)


def test_la_api_no_cambia_con_el_cliente(api, web):
    salud = api.get("/api/v1/health")
    assert salud.status_code == 200 and salud.json()["database"] == "up"
    assert "content-security-policy" not in salud.headers  # Swagger y la API siguen como estaban
    desconocida = api.get("/api/v1/xyz")
    assert desconocida.status_code == 404 and desconocida.json() == {"detail": "Not Found"}
    assert api.post("/api/v1/xyz", json={}).status_code == 404
    assert api.get("/api").json() == {"detail": "Not Found"}
    # La barra final se sigue corrigiendo como antes, y Swagger sigue en su sitio.
    assert api.get("/api/v1/incidents", follow_redirects=False).status_code == 307
    assert api.get("/api/v1/docs").status_code == 200


def test_en_lambda_los_binarios_van_en_base64(api, web):
    from src.infrastructure.lambda_handler import handler
    from tests.test_lambda import evento

    inicio = handler(evento("GET", "/"), None)
    assert inicio["statusCode"] == 200 and not inicio["isBase64Encoded"] and "Karta web" in inicio["body"]
    letra = handler(evento("GET", "/assets/manrope-abc123.woff2"), None)
    assert letra["statusCode"] == 200 and letra["isBase64Encoded"]
    assert base64.b64decode(letra["body"]) == LETRA
