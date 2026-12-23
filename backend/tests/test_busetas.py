"""Las rutas de buseta (transporte público colectivo): circuito en un solo sentido, espera según el acto, pasaje."""
import json

import pytest

from src.domain.models import RutaTransporte
from src.domain.trip_planning import ESPERA_ESTIMADA_MIN, aviso_de_buseta, espera_de, mejor_opcion_en_ruta
from src.infrastructure import reference_data
from src.infrastructure.reference_data import espera_segun_servicio, horarios_de_busetas, rutas_de_busetas

METROS_POR_GRADO_LAT = 110_600

# Un circuito: sale hacia el este por la latitud 10.400 y vuelve hacia el oeste 600 m más al norte, como una buseta
# que va por una avenida y regresa por otra.
IDA = [(-75.55, 10.400), (-75.50, 10.400)]
VUELTA = [(-75.50, 10.4054), (-75.55, 10.4054)]


def _buseta(**cambios):
    datos = dict(id="B99", nombre="Buseta de prueba", tipo="buseta", coordenadas=IDA + VUELTA, cortes_en_osm=0,
                 circular=True, pasaje=4000, fuente="Decreto 1 de 1990")
    return RutaTransporte(**(datos | cambios))


def _al_sur(lon, metros):
    return (lon, 10.400 - metros / METROS_POR_GRADO_LAT)


def test_una_buseta_circular_solo_se_toma_en_su_sentido():
    # Por la avenida de la ida, hacia el este, se puede ir directo.
    hacia_el_este = mejor_opcion_en_ruta(_buseta(), [], _al_sur(-75.545, 150), _al_sur(-75.505, 150))
    assert hacia_el_este is not None
    bus = hacia_el_este.tramos[1]
    assert bus.coordenadas[0][0] < bus.coordenadas[-1][0]

    # Hacia el oeste no se va en contravía por esa avenida: el bus sigue al este, da la vuelta y regresa por la otra.
    hacia_el_oeste = mejor_opcion_en_ruta(_buseta(), [], _al_sur(-75.505, 150), _al_sur(-75.545, 150))
    bus = hacia_el_oeste.tramos[1]
    assert bus.coordenadas[0][0] < bus.coordenadas[1][0]          # arranca hacia el este, en su sentido
    assert max(lat for _, lat in bus.coordenadas) > 10.405        # y vuelve por la avenida del regreso


def test_la_misma_ruta_sin_circular_se_toma_en_los_dos_sentidos():
    hacia_el_oeste = mejor_opcion_en_ruta(_buseta(circular=False), [], _al_sur(-75.505, 150), _al_sur(-75.545, 150))
    assert hacia_el_oeste is not None and hacia_el_oeste.tramos[1].distancia_m < 5000


def test_la_espera_sale_de_la_frecuencia_del_acto_o_de_su_tipo():
    assert espera_de(_buseta(espera_min=3.5)) == 3.5
    assert espera_de(_buseta()) == ESPERA_ESTIMADA_MIN["buseta"]
    opcion = mejor_opcion_en_ruta(_buseta(espera_min=3.5), [], _al_sur(-75.545, 150), _al_sur(-75.505, 150))
    assert opcion.tramos[1].espera_min == 3.5


def test_espera_segun_el_servicio_del_acto():
    assert espera_segun_servicio({"frecuencias": [{"cada_min": 8}, {"cada_min": 12}, {"cada_min": 20}]}) == 6.0
    # Las frecuencias de 1 o 2 minutos de los actos de los 80 no dan esperas de medio minuto.
    assert espera_segun_servicio({"frecuencias": [{"cada_min": 2}, {"cada_min": 1}]}) == 3.0
    # Despachos fijos cada hora y media.
    assert espera_segun_servicio({"despachos": ["05:00", "06:30", "08:00"]}) == 45.0
    assert espera_segun_servicio({}) is None


def test_el_aviso_dice_de_donde_sale_el_recorrido_y_el_pasaje():
    aviso = aviso_de_buseta(_buseta())
    assert "Recorrido: Decreto 1 de 1990." in aviso and "$4.000" in aviso and "aparte" in aviso
    assert "Recorrido: Resolución 729 de 1981." in aviso_de_buseta(_buseta(fuente="Resolución 729 de 1981"))
    rural = aviso_de_buseta(_buseta(pasajes_rurales=(("Bayunca y Pontezuela", 4200),)))
    assert "$4.000 en la ciudad; $4.200 desde Bayunca y Pontezuela" in rural
    assert aviso_de_buseta(RutaTransporte(id="X103", nombre="X", tipo="pretroncal", coordenadas=IDA,
                                          cortes_en_osm=0)) is None


@pytest.fixture
def busetas_json(tmp_path, monkeypatch):
    monkeypatch.setattr(reference_data, "DATA_DIR", tmp_path)
    (tmp_path / "busetas.json").write_text(json.dumps({
        "atribucion": "prueba", "tarifas": {"urbana": 4000},
        "rutas": [{
            "_id": "B99", "codigo": "99", "nombre": "Uno – Centro", "desde": "Uno", "hasta": "Centro",
            "empresas": ["Empresa"], "vehiculos": 12, "confianza": "media",
            "fuente": {"acto": "Decreto 1 de 1990", "fecha": "1990-01-01"},
            "servicio": {"inicio": "05:00", "fin": "22:00", "frecuencias": [{"desde": "05:00", "hasta": "22:00",
                                                                             "cada_min": 8}]},
            "sentidos": {"circuito": {"coordenadas": [list(c) for c in IDA + VUELTA], "distancia_m": 11000}},
        }, {
            "_id": "B98", "nombre": "Sin horario", "pasaje": 5000,
            "sentidos": {"ida": {"coordenadas": [list(c) for c in IDA]},
                         "vuelta": {"coordenadas": [list(IDA[-1])] + [list(c) for c in VUELTA]}},
        }],
    }))


def test_las_busetas_se_cargan_como_rutas_circulares(busetas_json):
    b99, b98 = rutas_de_busetas()
    assert b99["tipo"] == "buseta" and b99["circular"] is True
    assert b99["espera_min"] == 4.0 and b99["pasaje"] == 4000
    assert b99["geometria"]["coordinates"] == [list(c) for c in IDA + VUELTA]
    # Ida y vuelta se unen en un solo recorrido, sin repetir el punto donde se juntan.
    assert len(b98["geometria"]["coordinates"]) == 4 and b98["pasaje"] == 5000 and b98["espera_min"] is None


def test_el_horario_de_una_buseta_es_el_del_acto_todos_los_dias(busetas_json):
    b99, b98 = horarios_de_busetas()
    assert b99 == {"_id": "B99", "lunes_a_viernes": ["05:00", "22:00"], "sabado": ["05:00", "22:00"],
                   "domingo_y_festivos": ["05:00", "22:00"]}
    # Sin período en el acto, el típico de las busetas: no se sugiere de madrugada.
    assert b98["lunes_a_viernes"] == ["05:00", "22:00"]


def test_cambiar_a_o_desde_una_buseta_cuesta_otro_pasaje():
    from src.domain.trip_planning import PENALIZACION_PASAJE_APARTE_MIN, _pasaje_aparte
    buseta, troncal = _buseta(), RutaTransporte(id="T103", nombre="T103", tipo="troncal", coordenadas=[(0, 0), (1, 1)],
                                              cortes_en_osm=0)
    assert _pasaje_aparte(troncal, buseta) and _pasaje_aparte(buseta, troncal) and _pasaje_aparte(buseta, buseta)
    assert not _pasaje_aparte(troncal, troncal)
    assert PENALIZACION_PASAJE_APARTE_MIN > 0
