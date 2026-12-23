from dataclasses import dataclass
from datetime import datetime, timezone
from typing import TYPE_CHECKING

from src.domain.geo import corredor_de_ruta
from src.domain.models import Incidente, Usuario
from src.domain.indicadores import dia, inicio_del_dia
from src.domain.politica import VERSION_POLITICA
from src.domain.ports import Contadores, IncidentRepository, PlaceRepository, TransitRepository, UserRepository
from src.domain.reportes import (
    CATALOGO, REPUTACION_POR_CONFIRMACION, REPUTACION_POR_RETIRO, REPUTACION_POR_VOTAR, DetallesInvalidos,
    IncidenteNoEncontrado, NoEsElAutor, TipoReporte, VotoPropio, debe_retirarse, expiracion_al_confirmar,
    validar_detalles,
)
from src.domain.route_risk import RADIO_BUSQUEDA_M, ResultadoRiesgo, evaluar_riesgo
from src.domain.schemas.route_schema import RouteRiskRequest


@dataclass(frozen=True)
class DetalleDeIncidente:
    """Lo que ve un viajero al tocar un reporte: el reporte, quién lo hizo y si ya lo validó."""
    incidente: Incidente
    alias_autor: str
    es_mio: bool
    mi_voto: bool | None
    mis_gracias: bool = False


@dataclass(frozen=True)
class ResultadoDeVoto:
    incidente: Incidente
    retirado: bool


if TYPE_CHECKING:
    from src.application.corona_service import CoronaService


class IncidentService:
    MAX_INCIDENTES_EN_MAPA = 500
    RADIO_NOMBRE_M = 300  # el sitio se nombra por el lugar conocido más cercano dentro de este radio
    MISMO_LUGAR_M = 75

    def __init__(self, incidents: IncidentRepository, users: UserRepository,
                 places: PlaceRepository, transit: TransitRepository, contadores: Contadores | None = None,
                 coronas: "CoronaService | None" = None):
        self.incidents = incidents
        self.users = users
        self.places = places
        self.transit = transit
        self.contadores = contadores
        self.coronas = coronas

    def _aporte_de_corona(self, usuario_id: str, incidente: Incidente, ahora: datetime) -> None:
        """Un aporte validado para la corona de la estación donde fue el reporte, si fue en una (docs/plan-juego.md)."""
        if self.coronas is not None:
            self.coronas.anotar(usuario_id, incidente.longitud, incidente.latitud, ahora)

    def _contar(self, ahora: datetime, campos: dict[str, int]) -> None:
        """Los indicadores del piloto (docs/plan-comunidad.md, §5), sin quién."""
        if self.contadores:
            self.contadores.sumar(dia(ahora), campos)

    def _contar_persona(self, accion: str, usuario: Usuario, ahora: datetime, campo: str) -> None:
        """Una persona más en el día si es su primera vista o su primer «Gracias» de hoy."""
        if self.contadores and self.incidents.actions_since(accion, usuario.id, inicio_del_dia(ahora)) == 1:
            self._contar(ahora, {campo: 1})

    @staticmethod
    def catalogo() -> list[TipoReporte]:
        return list(CATALOGO.values())

    def report(self, usuario: Usuario, *, tipo: str, detalles: dict[str, str],
               latitud: float, longitud: float) -> Incidente:
        """Caso de Uso #5: Reportar. El autor es el usuario de la sesión; los detalles se validan con el catálogo."""
        tipo_reporte = CATALOGO.get(tipo)
        if tipo_reporte is None:
            raise DetallesInvalidos("Ese tipo de reporte no existe.")
        limpios = validar_detalles(tipo_reporte, detalles, self.transit.route_codes())
        ahora = datetime.now(timezone.utc)
        creado = self.incidents.add(
            reportado_por=usuario.id, tipo=tipo_reporte, detalles=limpios, latitud=latitud, longitud=longitud,
            lugar=self._nombrar(latitud, longitud), creado_en=ahora, expira_en=ahora + tipo_reporte.vigencia,
            sin_cuenta=usuario.sin_cuenta, nivel_autor=usuario.nivel,
        )
        self.users.sumar_impacto(usuario.id, "reportes")
        self._contar(ahora, {"reportes.creados": 1})
        return creado

    def edit(self, usuario: Usuario, incidente_id: str, detalles: dict[str, str]) -> Incidente:
        """
        El autor corrige las respuestas de su reporte vigente («era el T102, no el T103»). Se validan con el catálogo
        de su tipo, igual que al reportar. No renueva la vigencia ni toca votos ni reputación.
        """
        incidente = self._propio(usuario, incidente_id)
        limpios = validar_detalles(CATALOGO[incidente.tipo], detalles, self.transit.route_codes())
        return self.incidents.update_details(incidente_id, limpios)

    def withdraw(self, usuario: Usuario, incidente_id: str) -> None:
        """
        El autor retira su reporte («ya se resolvió», «me equivoqué»). Se retira igual que cuando la comunidad lo
        desmiente: vence ya, deja de verse y el índice TTL lo borra. A diferencia de ese caso, no resta reputación,
        porque retirarlo a tiempo es lo que se le pide a un buen reportero. Los indicadores lo cuentan aparte.
        """
        self._propio(usuario, incidente_id)
        ahora = datetime.now(timezone.utc)
        self.incidents.retire(incidente_id, ahora)
        self._contar(ahora, {"reportes.retirados_por_autor": 1})

    def list_active(self, caja: tuple[float, float, float, float] | None = None) -> list[Incidente]:
        """Caso de Uso #6: Ver los reportes vigentes en el mapa (opcionalmente solo el área visible)."""
        return self.incidents.list_active(datetime.now(timezone.utc), self.MAX_INCIDENTES_EN_MAPA, caja)

    def detail(self, incidente_id: str, usuario: Usuario | None) -> DetalleDeIncidente:
        """El reporte con su autor. Si lo abre otro viajero, cuenta como una persona más que lo vio (una vez)."""
        incidente = self._vigente(incidente_id)
        autor = self.users.get_by_id(incidente.reportado_por)
        es_mio = usuario is not None and usuario.id == incidente.reportado_por
        ahora = datetime.now(timezone.utc)
        autorizado = usuario is not None and usuario.autorizacion == VERSION_POLITICA
        if autorizado and not es_mio and self.incidents.register_view(incidente_id, usuario.id, ahora):
            self.users.sumar_impacto(incidente.reportado_por, "vistas")
            self._contar(ahora, {"vistas": 1})
            self._contar_persona("vista", usuario, ahora, "personas.vieron_reportes")
        return DetalleDeIncidente(
            incidente=incidente,
            alias_autor=autor.alias if autor else "Un viajero",
            es_mio=es_mio,
            mi_voto=self.incidents.vote_of(incidente_id, usuario.id) if usuario else None,
            mis_gracias=self.incidents.thanks_of(incidente_id, usuario.id) if usuario else False,
        )

    def thank(self, usuario: Usuario, incidente_id: str) -> Incidente:
        """«Gracias»: quien usó el reporte se lo agradece a quien lo hizo (una vez; nunca al propio)."""
        incidente = self._vigente(incidente_id)
        if incidente.reportado_por == usuario.id:
            raise VotoPropio()
        ahora = datetime.now(timezone.utc)
        actualizado = self.incidents.register_thanks(incidente_id, usuario.id, ahora)
        self.users.sumar_impacto(incidente.reportado_por, "gracias")
        self._contar(ahora, {"gracias": 1})
        self._contar_persona("gracias", usuario, ahora, "personas.agradecieron")
        return actualizado

    def vote(self, usuario: Usuario, incidente_id: str, sigue: bool) -> ResultadoDeVoto:
        """
        Caso de Uso #9: Validar un reporte («¿Sigue ahí?»).
        Un voto por viajero y reporte, nunca sobre el propio. Confirmar renueva la vigencia y da reputación
        a quien reportó; dos «ya no está» seguidos (o uno de alguien con nivel de confianza) lo retiran y le
        restan reputación. Quien vota gana su punto cuando la comunidad le da la razón, no por votar.
        """
        ahora = datetime.now(timezone.utc)
        incidente = self._vigente(incidente_id)
        if incidente.reportado_por == usuario.id:
            raise VotoPropio()
        self.incidents.register_vote(incidente_id, usuario.id, sigue, ahora)  # VotoRepetido si ya votó
        self._contar(ahora, {"reportes.confirmaciones" if sigue else "reportes.desmentidos": 1})

        if sigue:
            nueva = expiracion_al_confirmar(CATALOGO[incidente.tipo], incidente.expira_en, ahora)
            actualizado = self.incidents.apply_confirmation(incidente_id, nueva)
            self.users.ajustar_reputacion(incidente.reportado_por, REPUTACION_POR_CONFIRMACION)
            self.users.sumar_impacto(incidente.reportado_por, "confirmaciones")
            self._aporte_de_corona(incidente.reportado_por, incidente, ahora)
            # Este «sigue ahí» les da la razón a quienes lo dijeron antes.
            for votante in self.incidents.reward_voters(incidente_id, True, excepto=usuario.id):
                self.users.ajustar_reputacion(votante, REPUTACION_POR_VOTAR)
                self._aporte_de_corona(votante, incidente, ahora)
            return ResultadoDeVoto(actualizado, retirado=False)

        actualizado, racha = self.incidents.apply_denial(incidente_id)
        if debe_retirarse(racha, usuario.nivel):
            self.incidents.retire(incidente_id, ahora)
            self.users.ajustar_reputacion(incidente.reportado_por, REPUTACION_POR_RETIRO)
            # El reporte salió: todos los que dijeron «ya no está», incluido este, tenían razón.
            for votante in self.incidents.reward_voters(incidente_id, False):
                self.users.ajustar_reputacion(votante, REPUTACION_POR_VOTAR)
                self._aporte_de_corona(votante, incidente, ahora)
            return ResultadoDeVoto(actualizado, retirado=True)
        return ResultadoDeVoto(actualizado, retirado=False)

    def evaluate_route_risk(self, request: RouteRiskRequest) -> ResultadoRiesgo:
        """
        Caso de Uso: Escanear el riesgo de una ruta.
        Construye un corredor de 500 m alrededor de la ruta y lo consulta en una sola
        búsqueda geoespacial, en lugar de una consulta por cada punto.
        """
        area = corredor_de_ruta([(p.lon, p.lat) for p in request.route], RADIO_BUSQUEDA_M)
        cercanos = self.incidents.find_active_within(area, datetime.now(timezone.utc))
        return evaluar_riesgo(cercanos)

    def _propio(self, usuario: Usuario, incidente_id: str) -> Incidente:
        """El reporte vigente, si es de quien tiene la sesión (IncidenteNoEncontrado o NoEsElAutor si no)."""
        incidente = self._vigente(incidente_id)
        if incidente.reportado_por != usuario.id:
            raise NoEsElAutor()
        return incidente

    def _vigente(self, incidente_id: str) -> Incidente:
        incidente = self.incidents.get_active(incidente_id, datetime.now(timezone.utc))
        if incidente is None:
            raise IncidenteNoEncontrado(incidente_id)
        return incidente

    def _nombrar(self, latitud: float, longitud: float) -> str | None:
        cercano = self.places.nearest(longitud, latitud, self.RADIO_NOMBRE_M)
        if cercano is None:
            return None
        lugar, distancia = cercano
        return lugar.nombre if distancia <= self.MISMO_LUGAR_M else f"Cerca de {lugar.nombre}"
