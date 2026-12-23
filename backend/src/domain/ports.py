"""Puertos (interfaces) que la capa de aplicación necesita. La infraestructura los implementa."""
from datetime import datetime, timedelta
from typing import Protocol

from src.domain.horarios import HorarioRuta
from src.domain.conocimiento import ComoSePidio, RespuestaDeParada
from src.domain.direcciones import Cruce
from src.domain.mapeo import EstadoDeMarca, Marca, Voto
from src.domain.paraderos import ParaderoOficial
from src.domain.precision import ResultadoDeViaje
from src.domain.coronas import AportesDe, Corona
from src.domain.models import (
    AjustesDeCorona, Estacion, IconoLugar, Incidente, Lugar, LugarGuardado, RutaTransporte, TipoViajero, Usuario,
)
from src.domain.reportes import TipoReporte
from src.domain.tiempo_real import Observacion, Ocupacion


class UserRepository(Protocol):
    def add(self, *, email: str, password_hash: str, nombre: str, alias: str, tipo_viajero: TipoViajero,
            creado_en: datetime, terminos_aceptados_en: datetime) -> Usuario: ...

    def get_by_email(self, email: str) -> Usuario | None: ...

    def get_by_id(self, user_id: str) -> Usuario | None: ...

    def ajustar_reputacion(self, user_id: str, delta: int) -> None:
        """Suma (o resta) puntos de reputación de forma atómica."""
        ...

    def sumar_impacto(self, user_id: str, campo: str, cantidad: int = 1) -> None:
        """Suma al contador de impacto del viajero («reportes», «confirmaciones», «gracias», «vistas»)."""
        ...

    def add_invisible(self, *, huella: str, creado_en: datetime) -> Usuario:
        """Crea la cuenta invisible de un teléfono, identificada por la huella de su secreto."""
        ...

    def get_by_secret(self, huella: str) -> Usuario | None: ...

    def autorizar(self, user_id: str, version: str, en: datetime) -> None:
        """Guarda que el viajero aceptó esa versión de la política de datos, y cuándo (prueba de la autorización)."""
        ...

    def erase(self, user_id: str) -> None:
        """
        Borra la cuenta y todo lo que la identifica (derecho de supresión, Ley 1581). Lo que aportó al mapa común
        (reportes y marcas de paraderos) queda, sin nada que lo ligue a la persona.
        """
        ...

    def touch(self, user_id: str, ahora: datetime) -> None:
        """Marca que la cuenta invisible sigue en uso (las abandonadas se borran solas)."""
        ...

    def upgrade(self, user_id: str, *, email: str, password_hash: str, nombre: str, alias: str,
                tipo_viajero: TipoViajero, terminos_aceptados_en: datetime) -> Usuario:
        """Le pone correo a una cuenta invisible: deja de ser anónima y se desliga del teléfono."""
        ...

    def ajustar_corona(self, user_id: str, ajustes: AjustesDeCorona, en: datetime) -> None:
        """Guarda si participa en las coronas y cómo se muestra. Responder «sí» queda como prueba de la
        autorización para esa finalidad (Decreto 1377 de 2013, art. 5, parágrafo)."""
        ...


class CrownRepository(Protocol):
    """Las coronas de las estaciones (src/domain/coronas.py)."""

    def anotar_aporte(self, usuario_id: str, estacion: str, dia: str, expira_en: datetime) -> None:
        """Un aporte de ese viajero en esa estación ese día (uno por día; vence solo)."""
        ...

    def aportes(self, estacion: str, desde: str, hasta: str) -> dict[str, AportesDe]:
        """Por viajero, los días con aportes en la estación entre [desde] y [hasta], sin incluirlo (AAAA-MM-DD)."""
        ...

    def dias_de(self, usuario_id: str, estacion: str, desde: str) -> int: ...

    def corona(self, estacion: str) -> Corona | None: ...

    def guardar(self, corona: Corona) -> None: ...

    def vetados(self, ahora: datetime) -> set[str]: ...

    def vetar(self, usuario_id: str, hasta: datetime) -> None: ...

    def olvidar(self, usuario_id: str) -> None:
        """Deja de participar: sus aportes se borran y, si reinaba, la corona queda libre."""
        ...


class IncidentRepository(Protocol):
    def add(self, *, reportado_por: str, tipo: TipoReporte, detalles: dict[str, str], latitud: float,
            longitud: float, lugar: str | None, creado_en: datetime, expira_en: datetime,
            sin_cuenta: bool = False, nivel_autor: int = 1) -> Incidente: ...

    def get_active(self, incidente_id: str, ahora: datetime) -> Incidente | None: ...

    def list_active(self, ahora: datetime, limite: int, caja: tuple[float, float, float, float] | None = None
                    ) -> list[Incidente]:
        """Vigentes, los más recientes primero; `caja` = (lon_min, lat_min, lon_max, lat_max)."""
        ...

    def active_for_route(self, tipo: str, ruta: str, ahora: datetime) -> list[Incidente]:
        """Reportes vigentes de un tipo sobre una ruta («bus_varado» del T103)."""
        ...

    def find_active_within(self, area: dict, ahora: datetime) -> list[Incidente]:
        """Incidentes vigentes dentro de un polígono GeoJSON."""
        ...

    def register_vote(self, incidente_id: str, usuario_id: str, sigue: bool, ahora: datetime) -> None:
        """Guarda el voto; lanza VotoRepetido si ese usuario ya votó ese reporte."""
        ...

    def apply_confirmation(self, incidente_id: str, nueva_expiracion: datetime) -> Incidente:
        """Suma un «sigue ahí», reinicia la racha de «ya no» y extiende la vigencia (sin acortarla)."""
        ...

    def apply_denial(self, incidente_id: str) -> tuple[Incidente, int]:
        """Suma un «ya no está» y devuelve el incidente con la racha de «ya no» seguidos."""
        ...

    def retire(self, incidente_id: str, ahora: datetime) -> None:
        """Lo da por vencido ya: deja de verse y el índice TTL lo elimina."""
        ...

    def update_details(self, incidente_id: str, detalles: dict[str, str]) -> Incidente:
        """Reemplaza los detalles (ya validados con el catálogo) y devuelve el reporte actualizado."""
        ...

    def reward_voters(self, incidente_id: str, sigue: bool, excepto: str | None = None) -> list[str]:
        """Quienes votaron [sigue] y aún no recibieron su punto (salvo [excepto]); quedan marcados como premiados."""
        ...

    def register_thanks(self, incidente_id: str, usuario_id: str, ahora: datetime) -> Incidente:
        """Un «Gracias» por viajero y reporte. Lanza GraciasRepetidas si ya lo dio."""
        ...

    def thanks_of(self, incidente_id: str, usuario_id: str) -> bool: ...

    def actions_since(self, accion: str, usuario_id: str, desde: datetime) -> int:
        """Cuántas vistas («vista») o «Gracias» («gracias») dio el viajero desde ese momento."""
        ...

    def register_view(self, incidente_id: str, usuario_id: str, ahora: datetime) -> bool:
        """Anota que el viajero abrió el reporte. True si es la primera vez."""
        ...

    def vote_of(self, incidente_id: str, usuario_id: str) -> bool | None:
        """El voto de ese usuario en ese reporte (True = sigue ahí), o None si no ha votado."""
        ...


class PlaceRepository(Protocol):
    def search(self, tokens: list[str], limite: int) -> list[Lugar]:
        """Lugares cuyo nombre tiene palabras que empiezan por cada token."""
        ...

    def nearest(self, lon: float, lat: float, radio_m: float, tipo: str | None = None) -> tuple[Lugar, float] | None:
        """Lugar más cercano dentro del radio (opcionalmente, de un tipo) y su distancia en metros."""
        ...

    def crossings_on(self, via_clave: str) -> list[Cruce]:
        """Los cruces de una vía numerada («calle:9»), para ubicar direcciones."""
        ...


class TransitRepository(Protocol):
    def routes_intersecting_all(self, areas: list[dict]) -> list[RutaTransporte]:
        """Rutas cuyo recorrido pasa por todas las áreas (polígonos GeoJSON)."""
        ...

    def routes_intersecting_any(self, areas: list[dict]) -> list[RutaTransporte]:
        """Rutas cuyo recorrido pasa por al menos una de las áreas (polígonos GeoJSON)."""
        ...

    def schedules(self) -> dict[str, HorarioRuta]:
        """Horario de servicio de cada ruta que lo tiene publicado, por código."""
        ...

    def intersection_near(self, lon: float, lat: float, radio_m: float) -> str | None:
        """Nombre del cruce de calles más cercano («Av. Pedro de Heredia con Cra. 28»), si hay uno en el radio."""
        ...

    def list_stations(self) -> list[Estacion]: ...

    def official_stops(self, rutas: list[str] | None = None) -> list[ParaderoOficial]:
        """Los paraderos oficiales ubicados (todas las rutas, o solo esas)."""
        ...

    def directions(self) -> dict[str, str]:
        """Hacia dónde va cada ruta en cada sentido («T103-ida» → «Bocagrande»)."""
        ...

    def stations_near(self, lon: float, lat: float, radio_m: float, limite: int) -> list[tuple[Estacion, float]]: ...

    def list_routes(self, tipo: str | None = None) -> list[RutaTransporte]: ...

    def route_codes(self) -> set[str]: ...

    def route(self, codigo: str) -> RutaTransporte | None: ...


class SavedPlaceRepository(Protocol):
    def list(self, user_id: str) -> list[LugarGuardado]: ...

    def add(self, user_id: str, *, nombre: str, icono: IconoLugar, latitud: float, longitud: float,
            maximo: int) -> LugarGuardado:
        """Lanza LimiteLugaresGuardados si el usuario ya tiene `maximo` lugares."""
        ...

    def update(self, user_id: str, place_id: str, cambios: dict) -> LugarGuardado:
        """Lanza LugarGuardadoNoEncontrado si el lugar no es de ese usuario."""
        ...

    def delete(self, user_id: str, place_id: str) -> None: ...


class PasswordHasher(Protocol):
    dummy_hash: str

    def hash(self, password: str) -> str: ...

    def verify(self, password: str, password_hash: str) -> bool: ...


class TokenIssuer(Protocol):
    def issue(self, user_id: str) -> str: ...


class RateLimiter(Protocol):
    def hit(self, clave: str, limite: int, ventana: timedelta) -> int | None:
        """Cuenta una petición; si la ventana ya llegó al límite devuelve los segundos que faltan."""
        ...


class StopMappingRepository(Protocol):
    """«Marca este paradero»: las marcas de la comunidad y las subidas anónimas que sirven de pista."""

    def route_stop_list(self, ruta: str) -> list[ParaderoOficial]:
        """Todos los paraderos oficiales de la ruta, en orden, con los que ubicó la comunidad."""
        ...

    def official_stop(self, paradero_id: str) -> ParaderoOficial | None: ...

    def pending_mark(self, paradero_id: str) -> Marca | None: ...

    def pending_marks(self, ruta: str) -> list[Marca]: ...

    def get_mark(self, marca_id: str) -> Marca | None: ...

    def add_mark(self, *, paradero: str, ruta: str, longitud: float, latitud: float, propuesto_por: str,
                 peso: int, en: datetime) -> Marca: ...

    def add_vote(self, marca_id: str, voto: Voto) -> Marca | None:
        """Suma el voto si ese viajero no había votado ni es quien marcó; None si no se pudo."""
        ...

    def resolve(self, marca_id: str, estado: EstadoDeMarca, en: datetime) -> None: ...

    def add_boarding(self, ruta: str, longitud: float, latitud: float, en: datetime,
                     estacion: str | None = None, modulo: str | None = None) -> None: ...

    def boardings(self, ruta: str) -> list[tuple[float, float]]:
        """Las subidas fuera de las estaciones: pistas de paraderos."""
        ...

    def station_boardings(self) -> dict[tuple[str, str], list[tuple[float, float]]]:
        """Las subidas en estaciones, por (estación, vagón): «("madre-bernarda", "A")»."""
        ...


class RealtimeRepository(Protocol):
    """Lo que los viajeros ven de los buses. Nada guarda quién lo envió y todo vence solo (TTL)."""

    def add_sighting(self, ruta: str, longitud: float, latitud: float, ocupacion: Ocupacion | None,
                     en: datetime) -> None: ...

    def start_trip(self, ruta: str, longitud: float, latitud: float, en: datetime) -> str:
        """Crea un viaje compartido anónimo y devuelve su identificador aleatorio."""
        ...

    def update_trip(self, viaje: str, longitud: float, latitud: float, ocupacion: Ocupacion | None,
                    en: datetime) -> bool:
        """Mueve el viaje; False si ya no existe (terminó o venció)."""
        ...

    def end_trip(self, viaje: str) -> None: ...

    def observations(self, ruta: str, desde: datetime, ahora: datetime) -> list[Observacion]:
        """Avistamientos desde ese momento y los viajes compartidos que siguen vivos."""
        ...

    def add_stop_answer(self, ruta: str, longitud: float, latitud: float, como: ComoSePidio, en: datetime) -> None:
        """«¿Cómo pediste la parada?»: la respuesta, sin quién la dio."""
        ...

    def stop_answers(self, ruta: str, longitud: float, latitud: float, radio_m: float) -> list[RespuestaDeParada]:
        ...

    def add_trip_result(self, resultado: ResultadoDeViaje, en: datetime, aportante: str) -> None:
        """
        Cuánto estimó Karta y cuánto tardó el viaje, sin quién lo hizo ni por dónde. El aportante solo cuenta, aparte,
        como una persona más detrás de cada cifra.
        """
        ...

    def contributors(self, desde: datetime) -> dict[str, int]:
        """Cuántas personas distintas aportaron a cada cifra (celdas_de) desde ese mes."""
        ...

    def trip_results(self, desde: datetime) -> list[ResultadoDeViaje]: ...


class Contadores(Protocol):
    """Los indicadores del piloto: conteos por día de Colombia («2026-11-18»), sin cuentas ni puntos."""

    def sumar(self, dia: str, campos: dict[str, int]) -> None:
        """Suma cada campo («reportes.creados», «llegadas.troncal.consultas.7») en el día."""
        ...

    def dias(self, desde: str, hasta: str) -> list[dict]: ...
