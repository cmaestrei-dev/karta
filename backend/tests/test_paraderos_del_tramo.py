"""Qué paradero oficial se le dice al viajero al subir y al bajar, cuando en la misma calle hay uno por sentido."""
from src.application.trip_service import TripService
from src.domain.models import RutaTransporte
from src.domain.paraderos import ParaderoOficial
from src.domain.trip_planning import Tramo

RUTA = RutaTransporte(id="A999", nombre="Prueba", tipo="alimentadora", coordenadas=[(-75.55, 10.40), (-75.50, 10.40)],
                      cortes_en_osm=0)


def _paradero(sentido, orden, nombre, lon):
    return ParaderoOficial(ruta="A999", sentido=sentido, orden=orden, nombre=nombre, estacion=None, modulo=None,
                           precision="oficial", longitud=lon, latitud=10.40)


# Dos paraderos enfrentados en cada esquina: en la ida (oeste → este) y en la vuelta (este → oeste).
PARADEROS = [
    _paradero("ida", 1, "Tienda A, ida", -75.540), _paradero("ida", 2, "Iglesia B, ida", -75.510),
    _paradero("vuelta", 1, "Iglesia B, vuelta", -75.5101), _paradero("vuelta", 2, "Tienda A, vuelta", -75.5401),
]


def _tramo(desde_lon, hasta_lon):
    return Tramo(modo="bus", coordenadas=((desde_lon, 10.40), (hasta_lon, 10.40)), distancia_m=3300, duracion_min=13,
                 ruta=RUTA)


def test_hacia_el_este_se_toman_los_paraderos_de_la_ida():
    subida, bajada = TripService(None, None, None)._paraderos_del_tramo(_tramo(-75.5401, -75.5101), None, None,
                                                                        PARADEROS)
    assert (subida.nombre, bajada.nombre) == ("Tienda A, ida", "Iglesia B, ida")


def test_hacia_el_oeste_se_toman_los_de_la_vuelta():
    subida, bajada = TripService(None, None, None)._paraderos_del_tramo(_tramo(-75.510, -75.540), None, None,
                                                                        PARADEROS)
    assert (subida.nombre, bajada.nombre) == ("Iglesia B, vuelta", "Tienda A, vuelta")


def test_lejos_de_todo_paradero_no_se_inventa_uno():
    subida, bajada = TripService(None, None, None)._paraderos_del_tramo(_tramo(-75.525, -75.520), None, None,
                                                                        PARADEROS)
    assert subida is None and bajada is None
