"""El CRUD completo de los reportes: el autor los corrige (PATCH) y los retira (DELETE); nadie más puede."""
from bson import ObjectId

BAZURTO = {"latitud": 10.4139, "longitud": -75.5244}


def _auth(token):
    return {"Authorization": f"Bearer {token}"}


def _reportar(api, token, tipo="bus_no_pasa", detalles=None):
    cuerpo = {"tipo": tipo, "detalles": {"ruta": "T103"} if detalles is None else detalles, **BAZURTO}
    respuesta = api.post("/api/v1/incidents/", headers=_auth(token), json=cuerpo)
    assert respuesta.status_code == 201, respuesta.text
    return respuesta.json()


def _corregir(api, token, incidente_id, detalles):
    return api.patch(f"/api/v1/incidents/{incidente_id}", headers=_auth(token) if token else {},
                     json={"detalles": detalles})


def _retirar(api, token, incidente_id):
    return api.delete(f"/api/v1/incidents/{incidente_id}", headers=_auth(token) if token else {})


def test_el_autor_corrige_los_detalles_de_su_reporte(api, registrar):
    token, _ = registrar()
    reporte = _reportar(api, token, detalles={"ruta": "T103", "espera": "10"})

    respuesta = _corregir(api, token, reporte["id"], {"ruta": "t102", "espera": "30"})
    assert respuesta.status_code == 200, respuesta.text
    corregido = respuesta.json()
    assert corregido["id"] == reporte["id"]
    assert corregido["detalles"] == {"ruta": "T102", "espera": "30"}  # limpio, como al reportar
    # El tipo, el sitio y la vigencia no cambian (MongoDB guarda las horas al milisegundo).
    assert (corregido["tipo"], corregido["latitud"]) == (reporte["tipo"], reporte["latitud"])
    assert corregido["expira_en"][:23] == reporte["expira_en"][:23]
    assert api.get(f"/api/v1/incidents/{reporte['id']}").json()["detalles"] == {"ruta": "T102", "espera": "30"}


def test_corregir_valida_los_detalles_con_el_catalogo(api, registrar):
    token, _ = registrar()
    reporte = _reportar(api, token)
    assert _corregir(api, token, reporte["id"], {}).status_code == 422  # falta la ruta, que es obligatoria
    assert _corregir(api, token, reporte["id"], {"ruta": "Z999"}).status_code == 422
    assert _corregir(api, token, reporte["id"], {"ruta": "T103", "motivo": "lleno"}).status_code == 422  # de otro tipo
    assert _corregir(api, token, reporte["id"], {"ruta": "T103", "espera": "x" * 21}).status_code == 422
    demasiados = {f"campo{i}": "1" for i in range(7)}
    assert _corregir(api, token, reporte["id"], demasiados).status_code == 422
    malicioso = api.patch(f"/api/v1/incidents/{reporte['id']}", headers=_auth(token),
                          json={"detalles": {"ruta": {"$ne": None}}})
    assert malicioso.status_code == 422  # un objeto nunca llega a MongoDB
    assert api.get(f"/api/v1/incidents/{reporte['id']}").json()["detalles"] == {"ruta": "T103"}


def test_solo_el_autor_corrige_o_retira(api, registrar):
    token_autor, _ = registrar()
    token_otro, _ = registrar()
    reporte = _reportar(api, token_autor)

    assert _corregir(api, token_otro, reporte["id"], {"ruta": "T102"}).status_code == 403
    assert _retirar(api, token_otro, reporte["id"]).status_code == 403
    # Sigue intacto y en el mapa.
    assert api.get(f"/api/v1/incidents/{reporte['id']}").json()["detalles"] == {"ruta": "T103"}


def test_corregir_y_retirar_exigen_sesion(api, registrar):
    reporte = _reportar(api, registrar()[0])
    assert _corregir(api, None, reporte["id"], {"ruta": "T102"}).status_code == 401
    assert _retirar(api, None, reporte["id"]).status_code == 401
    assert _retirar(api, "no-es-un-jwt", reporte["id"]).status_code == 401


def test_un_reporte_que_no_existe_da_404(api, registrar):
    token, _ = registrar()
    for incidente_id in (str(ObjectId()), "no-es-un-id"):
        assert _corregir(api, token, incidente_id, {"ruta": "T102"}).status_code == 404
        assert _retirar(api, token, incidente_id).status_code == 404


def test_el_autor_retira_su_reporte_sin_perder_reputacion(api, registrar):
    token, _ = registrar()
    reporte = _reportar(api, token)

    respuesta = _retirar(api, token, reporte["id"])
    assert respuesta.status_code == 204 and respuesta.content == b""
    # Sale del mapa y del detalle, como uno que la comunidad desmintió.
    assert reporte["id"] not in {i["id"] for i in api.get("/api/v1/incidents/").json()}
    assert api.get(f"/api/v1/incidents/{reporte['id']}").status_code == 404
    # Ya retirado: ni se corrige ni se retira otra vez.
    assert _retirar(api, token, reporte["id"]).status_code == 404
    assert _corregir(api, token, reporte["id"], {"ruta": "T102"}).status_code == 404
    perfil = api.get("/api/v1/users/me", headers=_auth(token)).json()
    assert perfil["reputacion"] == 100


def test_corregir_tiene_limite_por_viajero(api, registrar, monkeypatch):
    from src.infrastructure import config
    monkeypatch.setattr(config, "LIMITE_REPORTES", (2, 3600))
    token, _ = registrar()
    reporte = _reportar(api, token)
    assert _corregir(api, token, reporte["id"], {"ruta": "T102"}).status_code == 200
    assert _corregir(api, token, reporte["id"], {"ruta": "T103"}).status_code == 200
    tercero = _corregir(api, token, reporte["id"], {"ruta": "T102"})
    assert tercero.status_code == 429 and int(tercero.headers["Retry-After"]) > 0


def _limpiar_limites(prefijo):
    from src.infrastructure.database import get_database
    get_database().rate_limits.delete_many({"_id": {"$regex": f"^{prefijo}:"}})


def test_iniciar_sesion_demasiado_seguido_da_429(api, registrar, monkeypatch):
    from src.infrastructure import config
    _, usuario = registrar()
    _limpiar_limites("login")
    monkeypatch.setattr(config, "LIMITE_LOGIN", (2, 3600))
    intentos = [api.post("/api/v1/auth/login", json={"email": usuario["email"], "password": "OtraClave999"})
                for _ in range(3)]
    assert [r.status_code for r in intentos] == [401, 401, 429]
    assert int(intentos[2].headers["Retry-After"]) > 0
    _limpiar_limites("login")


def test_registrarse_demasiado_seguido_da_429(api, monkeypatch):
    from src.infrastructure import config
    _limpiar_limites("registro")
    monkeypatch.setattr(config, "LIMITE_REGISTRO", (1, 3600))
    datos = {"password": "ClaveSegura123", "nombre": "Viajera", "tipo_viajero": "Residente",
             "acepta_terminos": True}
    primero = api.post("/api/v1/auth/register", json={**datos, "email": f"limite-{ObjectId()}@karta.app"})
    segundo = api.post("/api/v1/auth/register", json={**datos, "email": f"limite-{ObjectId()}@karta.app"})
    assert (primero.status_code, segundo.status_code) == (201, 429)
    assert int(segundo.headers["Retry-After"]) > 0
    _limpiar_limites("registro")
