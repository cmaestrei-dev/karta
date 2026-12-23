"""Paraderos oficiales: en qué módulo para cada ruta según el sentido del viaje, y hacia dónde va."""
from src.domain.paraderos import ParaderoOficial, abordaje

HACIA = {"T101-ida": "Centro", "T101-vuelta": "Patio Portal", "A107-ida": "Blas de Lezo", "A107-vuelta": "Santa Lucía"}


def _p(ruta, sentido, orden, estacion, modulo=None):
    return ParaderoOficial(ruta, sentido, orden, f"{estacion} {modulo or ''}".strip(), estacion, modulo, "estacion", 0, 0)


PARADEROS = [
    _p("T101", "ida", 1, "portal", "A2"), _p("T101", "ida", 3, "madre-bernarda", "A1"),
    _p("T101", "ida", 7, "la-castellana", "B1"), _p("T101", "ida", 20, "la-bodeguita", "A1"),
    _p("T101", "vuelta", 1, "la-bodeguita", "A2"), _p("T101", "vuelta", 14, "la-castellana", "B2"),
    _p("T101", "vuelta", 18, "madre-bernarda", "A2"), _p("T101", "vuelta", 21, "portal", "A1"),
    _p("A107", "ida", 1, "santa-lucia"), _p("A107", "vuelta", 43, "santa-lucia"),
]


def test_el_modulo_y_el_sentido_salen_del_orden_de_las_dos_estaciones():
    assert abordaje("T101", "madre-bernarda", "la-bodeguita", PARADEROS, HACIA).modulo == "A1"
    hacia_el_portal = abordaje("T101", "la-castellana", "madre-bernarda", PARADEROS, HACIA)
    assert (hacia_el_portal.modulo, hacia_el_portal.hacia) == ("B2", "Patio Portal")
    assert abordaje("T101", "madre-bernarda", "la-bodeguita", PARADEROS, HACIA).hacia == "Centro"


def test_una_alimentadora_que_baja_en_santa_lucia_va_de_vuelta():
    como = abordaje("A107", None, "santa-lucia", PARADEROS, HACIA)
    assert (como.modulo, como.hacia) == (None, "Santa Lucía")
    assert abordaje("A107", "santa-lucia", None, PARADEROS, HACIA).hacia == "Blas de Lezo"
    assert abordaje("A107", None, None, PARADEROS, HACIA) is None
    assert abordaje("X999", "portal", "centro", PARADEROS, HACIA) is None


def test_las_opciones_dicen_el_modulo_y_hacia_donde_va_el_bus(api):
    # De Madre Bernarda a La Bodeguita en la troncal, un día hábil por la mañana.
    respuesta = api.post("/api/v1/routes/suggest", json={
        "origen": {"lat": 10.395141, "lon": -75.478607}, "destino": {"lat": 10.420019, "lon": -75.55141},
        "salida": "2026-10-27T08:00:00-05:00", "criterio": "sin_transbordo"}).json()
    # La T101 viene junto con la T103 («el que pase primero»): las dos paran en el módulo A1.
    buses = [t for o in respuesta["opciones"] for t in o["tramos"]
             if t["modo"] == "bus" and "T101" in [t["ruta"], *t["alternativas"]]]
    assert buses and buses[0]["modulo"] == "A1" and "el Centro" in buses[0]["hacia"]


def test_al_subir_en_madre_bernarda_advierte_que_santa_lucia_es_de_alimentadoras(api, monkeypatch):
    # Solo con Transcaribe: con las busetas, la mejor opción de estos viajes puede no pasar por Santa Lucía.
    import src.application.trip_service as servicio
    monkeypatch.setattr(servicio, "planificable", lambda ruta: ruta.tipo != "buseta")
    from src.domain.trip_planning import advertencia_de_estacion
    assert "Santa Lucía" in advertencia_de_estacion("madre-bernarda", "troncal")
    assert advertencia_de_estacion("madre-bernarda", "alimentadora") is None
    assert "Santa Lucía" in advertencia_de_estacion("santa-lucia", "alimentadora")
    assert advertencia_de_estacion("la-bodeguita", "troncal") is None

    # Llegando desde la calle a Madre Bernarda para tomar la troncal hacia La Bodeguita.
    viaje = lambda origen, destino: api.post("/api/v1/routes/suggest", json={
        "origen": origen, "destino": destino, "salida": "2026-10-27T08:00:00-05:00"}).json()["opciones"]
    opciones = viaje({"lat": 10.395141, "lon": -75.478607}, {"lat": 10.420019, "lon": -75.55141})
    primer_bus = next(t for t in opciones[0]["tramos"] if t["modo"] == "bus")
    assert primer_bus["advertencia"].startswith("Ojo: Santa Lucía")
    # De la A107 al Centro se cambia en Santa Lucía y se cruza: el segundo bus ya trae su indicación, sin advertencia.
    con_cambio = [o for o in viaje({"lat": 10.380317, "lon": -75.490698}, {"lat": 10.42304, "lon": -75.549219})
                  if o["transbordos"] == 1 and o["tramos"][1]["ruta"] == "A107"]
    segundo = [t for t in con_cambio[0]["tramos"] if t["modo"] == "bus"][1]
    assert segundo["desde"] == "Estación Madre Bernarda" and segundo["advertencia"] is None


def _q(ruta, sentido, orden, estacion, lon, modulo=None):
    return ParaderoOficial(ruta, sentido, orden, estacion, estacion, modulo, "estacion", lon, 10.41)


# Una pretroncal que pasa por Bazurto en los dos sentidos: de ida, del Portal (este) al Centro (oeste).
PRETRONCAL = [
    _q("X103", "ida", 1, "portal", -75.47, "A2"), _q("X103", "ida", 4, "bazurto", -75.52, "A1"),
    _q("X103", "ida", 6, "centro", -75.55, "A1"),
    _q("X103", "vuelta", 1, "centro", -75.55, "A2"), _q("X103", "vuelta", 3, "bazurto", -75.52, "A2"),
    _q("X103", "vuelta", 6, "portal", -75.47, "A1"),
]
HACIA_X103 = {"X103-ida": "el Centro", "X103-vuelta": "el Portal"}


def test_con_una_sola_estacion_el_sentido_sale_de_hacia_donde_avanza_el_bus():
    # Sube en Bazurto y se baja en un paradero de la calle, al este: va hacia el Portal, módulo A2.
    al_este = abordaje("X103", "bazurto", None, PRETRONCAL, HACIA_X103, rumbo=((-75.52, 10.41), (-75.517, 10.41)))
    assert (al_este.modulo, al_este.hacia) == ("A2", "el Portal")
    al_oeste = abordaje("X103", "bazurto", None, PRETRONCAL, HACIA_X103, rumbo=((-75.52, 10.41), (-75.523, 10.41)))
    assert (al_oeste.modulo, al_oeste.hacia) == ("A1", "el Centro")
    # Se sube en la calle y se baja en Bazurto viniendo del oeste: también va hacia el Portal.
    llega = abordaje("X103", None, "bazurto", PRETRONCAL, HACIA_X103, rumbo=((-75.523, 10.41), (-75.52, 10.41)))
    assert llega.hacia == "el Portal"


def test_sin_coordenadas_o_con_un_rumbo_que_no_decide_se_usa_el_orden_de_la_estacion():
    # Los paraderos de las alimentadoras sin coordenadas: se mantiene la regla del orden.
    assert abordaje("A107", "santa-lucia", None, PARADEROS, HACIA, rumbo=((0, 0), (1, 0))).hacia == "Blas de Lezo"
    # Un rumbo de norte a sur no coincide con ninguno de los dos sentidos (este-oeste).
    norte_sur = abordaje("X103", "bazurto", None, PRETRONCAL, HACIA_X103, rumbo=((-75.52, 10.42), (-75.52, 10.40)))
    assert norte_sur.hacia == "el Portal"  # la regla del orden: Bazurto va antes en la vuelta (3) que en la ida (4)
