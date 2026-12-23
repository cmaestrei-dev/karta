import threading
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from typing import Literal

from src.domain.geo import circulo, corredor_de_ruta, distancia_m
from src.domain.horarios import HorarioRuta, cuando, en_colombia, opera, proximo_servicio, tipo_de_dia
from src.domain.models import Estacion, RutaTransporte
from src.domain.modulos import ESTACIONES_DOBLES, LadoDeModulo, lados_de_la_estacion
from src.domain.paraderos import ParaderoOficial, abordaje
from src.domain.ports import IncidentRepository, PlaceRepository, StopMappingRepository, TransitRepository
from src.domain.route_risk import PENALIZACION_RIESGO_MIN, RADIO_BUSQUEDA_M, ResultadoRiesgo, evaluar_riesgo
from src.domain.trip_planning import (
    CAMINATA_MAXIMA_DE_ACCESO_M, MAX_CORTES_CONFIABLES, RADIO_PARADERO_EN_RUTA_M, OpcionViaje, PasoCercano,
    RutaMuestreada, advertencia_de_estacion, aviso_de_buseta, caminata_entre, carril_de_la_troncal, costo_percibido, con_alternativas, el_que_pase_primero,
    estaciones_en_orden, muestrear, paradas_del_tramo, paso_cercano, planificar,
)

Criterio = Literal["rapida", "segura", "sin_transbordo"]

# Cuánto pesa el riesgo al ordenar, según el criterio que eligió el viajero.
PESO_DEL_RIESGO = {"rapida": 1, "segura": 3, "sin_transbordo": 1}
CAMINATA_LARGA_M = 2500   # si ninguna ruta pasa cerca, se busca caminando hasta esto (a pie de verdad), y se avisa
MotivoDelAviso = Literal["horario", "caminata", "caminata_larga"]


def planificable(r: RutaTransporte) -> bool:
    """
    Una buseta trazada con confianza baja (un acto de 1981 o un recorrido que no se pudo seguir) se muestra en el mapa
    y en su página, pero no se sugiere para viajar hasta que la comunidad confirme por dónde pasa.
    """
    return not (r.ficha and r.ficha.get("confianza") == "baja")


def _huella_de_ruta(r: RutaTransporte) -> int:
    return hash((r.id, r.nombre, r.tipo, r.desde, r.hasta, r.cortes_en_osm, r.circular, r.espera_min,
                 tuple(map(tuple, r.coordenadas))))


class _Muestreos:
    """
    Muestrear una ruta, y cruzarla con las demás para los transbordos, es lo más pesado de planificar y depende solo
    de su recorrido, de las estaciones y del carril de la troncal. Se guarda entre consultas y se rehace si esos datos
    cambian (al recargar los datos de referencia).
    """

    def __init__(self):
        self._candado = threading.Lock()
        self._comun: int | None = None
        self._carril = None
        self._por_ruta: dict[str, tuple[int, RutaMuestreada | None]] = {}

    def de(self, rutas: list[RutaTransporte], troncales: list[RutaTransporte], estaciones: list[Estacion],
           paraderos: dict[str, tuple[tuple[float, float], ...]] | None = None) -> list[RutaMuestreada]:
        comun = hash((tuple((e.id, e.longitud, e.latitud, tuple(e.rutas)) for e in estaciones),
                      tuple(_huella_de_ruta(t) for t in troncales)))
        with self._candado:
            if comun != self._comun:
                self._comun, self._carril, self._por_ruta = comun, carril_de_la_troncal(troncales), {}
            muestras = []
            for r in rutas:
                if r.cortes_en_osm > MAX_CORTES_CONFIABLES or not planificable(r):
                    continue
                suyos = (paraderos or {}).get(r.id, ())
                huella = hash((_huella_de_ruta(r), suyos))
                guardado = self._por_ruta.get(r.id)
                if guardado is None or guardado[0] != huella:
                    guardado = self._por_ruta[r.id] = (huella, muestrear(r, estaciones, self._carril, list(suyos)))
                if guardado[1] is not None:
                    muestras.append(guardado[1])
            return muestras


_MUESTREOS = _Muestreos()


@dataclass(frozen=True)
class Sugerencias:
    opciones: list[tuple[OpcionViaje, ResultadoRiesgo]]
    salida: datetime
    criterio: Criterio
    # Por qué no hay opciones en bus («La primera sale mañana a las 5:30 a. m.»), o qué tienen de raro las que hay.
    aviso: str | None = None
    motivo_del_aviso: MotivoDelAviso | None = None


@dataclass(frozen=True)
class PaginaDeRuta:
    ruta: RutaTransporte
    estaciones: list[Estacion]       # en el orden en que la ruta las recorre
    horario: HorarioRuta | None      # None si Transcaribe no lo publica (C018)
    hoy: str                         # tipo de día de hoy en Cartagena
    opera_ahora: bool | None         # None si no hay horario para saberlo
    buseta: dict | None = None       # de una buseta: su ficha (acto, empresas, frecuencias…) y el aviso


class TripService:
    MAX_OPCIONES = 3
    CANDIDATAS_A_EVALUAR = 8   # el riesgo se calcula solo para las más rápidas
    RADIO_ESTACION_M = 150
    RADIO_CRUCE_M = 120
    RADIO_REFERENCIA_M = 300
    RADIO_PARADERO_OFICIAL_M = 150
    # Se sube y se baja en los paraderos con coordenadas confiables del GTFS de Transcaribe (o ubicados por su dirección).
    PRECISION_PARA_SUBIR = ("oficial", "direccion")

    def __init__(self, transit: TransitRepository, places: PlaceRepository, incidents: IncidentRepository,
                 subidas: StopMappingRepository | None = None):
        self.transit = transit
        self.places = places
        self.incidents = incidents
        self.subidas = subidas
        self._subidas_por_vagon: dict[tuple[str, str], list[tuple[float, float]]] | None = None  # una vez por consulta
        self._para_subir: dict[str, tuple[tuple[float, float], ...]] | None = None                # también

    def suggest(self, origen: tuple[float, float], destino: tuple[float, float],
                nombre_origen: str | None = None, nombre_destino: str | None = None,
                criterio: Criterio = "rapida", salida: datetime | None = None,
                caminata_maxima_m: int | None = None) -> Sugerencias:
        """
        Caso de Uso: Consultar rutas sugeridas.
        1. MongoDB devuelve las rutas que pasan cerca del origen o del destino ($geoIntersects).
        2. Se quitan las que no operan a la hora de salida (horarios oficiales, festivos incluidos).
        3. Se calcula la mejor subida y bajada en cada ruta, los transbordos entre dos rutas (salvo que se
           pida sin transbordo) y la opción a pie si es cerca.
        4. A las más rápidas se les evalúa el riesgo con los reportes vigentes de su corredor.
        5. Se ordenan por tiempo + lo que cuesta cada transbordo + penalización por riesgo, que pesa el
           triple si se pide la más segura.
        6. Si no queda ninguna en bus, se dice por qué; y si es porque ninguna ruta pasa cerca, se busca otra vez
           caminando hasta 2,5 km, avisando que hay que caminar más de lo normal.
        """
        salida = salida or datetime.now(timezone.utc)
        horarios = self.transit.schedules()
        estaciones = self.transit.list_stations()
        cercanas, en_servicio, evaluadas = self._buscar(origen, destino, criterio, salida, caminata_maxima_m,
                                                        horarios, estaciones)
        aviso, motivo = None, None
        if not any(opcion.rutas for opcion, _ in evaluadas):
            aviso = self._aviso_de_horario(cercanas, en_servicio, horarios, estaciones, origen, destino,
                                           criterio, salida)
            motivo = "horario" if aviso else None
            if aviso is None and caminata_maxima_m and any(
                    o.rutas for o in planificar(en_servicio, estaciones, origen, destino,
                                                con_transbordos=criterio != "sin_transbordo",
                                                muestras=self._muestras(en_servicio, estaciones))):
                aviso, motivo = (f"Caminando hasta {caminata_maxima_m} m no hay rutas que te sirvan. "
                                 "Si puedes caminar un poco más, sí las hay."), "caminata"
            elif aviso is None and caminata_maxima_m is None:
                # Ninguna ruta pasa cerca del origen o del destino: mejor una caminata larga que nada.
                _, _, lejanas = self._buscar(origen, destino, criterio, salida, CAMINATA_LARGA_M, horarios, estaciones)
                if any(opcion.rutas for opcion, _ in lejanas):
                    evaluadas = lejanas
                    aviso, motivo = ("Ninguna ruta pasa cerca de tu origen o de tu destino: en estas opciones hay que "
                                     "caminar más de lo normal."), "caminata_larga"

        return Sugerencias(
            opciones=[(self._etiquetar(opcion, estaciones, nombre_origen, nombre_destino), riesgo)
                      for opcion, riesgo in evaluadas[:self.MAX_OPCIONES]],
            salida=en_colombia(salida), criterio=criterio, aviso=aviso, motivo_del_aviso=motivo,
        )

    def _buscar(self, origen, destino, criterio: Criterio, salida: datetime, caminata_maxima_m: int | None,
                horarios, estaciones):
        """Las rutas cerca, las que operan a esa hora y las opciones ordenadas, con su riesgo."""
        radio = max(CAMINATA_MAXIMA_DE_ACCESO_M, caminata_maxima_m or 0)
        areas = [circulo(*origen, radio), circulo(*destino, radio)]
        cercanas = self.transit.routes_intersecting_any(areas)
        en_servicio = [r for r in cercanas if opera(horarios.get(r.id), salida)]

        muestras = self._muestras(en_servicio, estaciones)
        opciones = el_que_pase_primero(planificar(en_servicio, estaciones, origen, destino,
                                                  con_transbordos=criterio != "sin_transbordo",
                                                  caminata_maxima_m=caminata_maxima_m, muestras=muestras), estaciones)
        # Además, en cada bus de un transbordo, las otras rutas que sirven igual en ese tramo.
        opciones = sorted((con_alternativas(o, muestras, estaciones) for o in opciones), key=costo_percibido)
        ahora = datetime.now(timezone.utc)
        evaluadas = []
        for opcion in opciones[:self.CANDIDATAS_A_EVALUAR]:
            corredor = corredor_de_ruta(opcion.coordenadas, RADIO_BUSQUEDA_M)
            evaluadas.append((opcion, evaluar_riesgo(self.incidents.find_active_within(corredor, ahora))))
        peso = PESO_DEL_RIESGO[criterio]
        evaluadas.sort(key=lambda par: costo_percibido(par[0]) + peso * PENALIZACION_RIESGO_MIN[par[1].nivel])
        return cercanas, en_servicio, evaluadas

    def _muestras(self, rutas: list[RutaTransporte], estaciones: list[Estacion]) -> list[RutaMuestreada]:
        return _MUESTREOS.de(rutas, self.transit.list_routes("troncal"), estaciones, self._paraderos_para_subir())

    def _paraderos_para_subir(self) -> dict[str, tuple[tuple[float, float], ...]]:
        """Por ruta, dónde quedan sus paraderos oficiales fuera de las estaciones (lon, lat), en orden."""
        if self._para_subir is None:
            por_ruta: dict[str, list[tuple[float, float]]] = {}
            for p in sorted(self.transit.official_stops(), key=lambda p: (p.ruta, p.sentido, p.orden)):
                if not p.estacion and p.precision in self.PRECISION_PARA_SUBIR:
                    por_ruta.setdefault(p.ruta, []).append((p.longitud, p.latitud))
            self._para_subir = {ruta: tuple(puntos) for ruta, puntos in por_ruta.items()}
        return self._para_subir

    def _aviso_de_horario(self, cercanas, en_servicio, horarios, estaciones, origen, destino,
                          criterio: Criterio, salida: datetime) -> str | None:
        """Si no hay opciones en bus porque las rutas que servirían no operan a esa hora, cuándo sale la primera.
        Si no las hay ni a otra hora, no es cosa del horario y no se avisa nada."""
        fuera_de_horario = [r for r in cercanas if r not in en_servicio]
        if not fuera_de_horario:
            return None
        servirian = planificar(cercanas, estaciones, origen, destino, con_transbordos=criterio != "sin_transbordo",
                               muestras=self._muestras(cercanas, estaciones))
        rutas_utiles = {r.id for opcion in servirian for r in opcion.rutas}
        proximo = proximo_servicio([horarios[r.id] for r in fuera_de_horario
                                    if r.id in rutas_utiles and r.id in horarios], salida)
        if proximo is None:
            return None
        texto = f"A esta hora no pasa ninguna ruta de Transcaribe ni de buseta que te sirva. La primera sale {cuando(proximo, salida)}"
        return texto if texto.endswith(".") else f"{texto}."   # «… a las 5:30 a. m.» ya trae su punto

    def route_page(self, codigo: str, ahora: datetime | None = None) -> PaginaDeRuta | None:
        """Caso de Uso: Ver una ruta: su recorrido, sus estaciones en orden y su horario de servicio."""
        ruta = self.transit.route(codigo)
        if ruta is None:
            return None
        ahora = ahora or datetime.now(timezone.utc)
        horario = self.transit.schedules().get(codigo)
        return PaginaDeRuta(
            ruta=ruta,
            estaciones=estaciones_en_orden(ruta, self.transit.list_stations()),
            horario=horario,
            hoy=tipo_de_dia(en_colombia(ahora).date()),
            opera_ahora=opera(horario, ahora) if horario else None,
            buseta={**ruta.ficha, "aviso": aviso_de_buseta(ruta)} if ruta.ficha else None,
        )

    def routes(self, tipo: str | None = None) -> list[RutaTransporte]:
        """Rutas con su recorrido, para dibujarlas en el mapa (la troncal en el inicio)."""
        return self.transit.list_routes(tipo)

    def nearby_stations(self, lat: float, lon: float, radio_m: float, limite: int) -> list[tuple[Estacion, float]]:
        """Caso de Uso: Ver estaciones de Transcaribe cercanas, de la más cercana a la más lejana."""
        return self.transit.stations_near(lon, lat, radio_m, limite)

    def nearby_routes(self, lat: float, lon: float, radio_m: float, limite: int) -> list[tuple[PasoCercano, str]]:
        """
        Caso de Uso: Ver las rutas que pasan cerca y por dónde tomarlas («Paradero Av. Kennedy con Calle 18»).
        Es el punto de la vía más cercano donde la ruta recoge pasajeros, nombrado por el paradero oficial que quede a
        pocos metros (con las coordenadas del GTFS o ubicado por su dirección) o, si no hay, por el cruce de calles.
        """
        estaciones = self.transit.list_stations()
        cercanas = self.transit.routes_intersecting_any([circulo(lon, lat, radio_m)])
        # Los mismos muestreos que el planificador, con el carril de la troncal: sin él, una pretroncal en la calle
        # cerca de las estaciones (el X103 frente a la Universidad de Cartagena) no salía aunque pare ahí.
        pasos = sorted((p for m in self._muestras(cercanas, estaciones)
                        if (p := paso_cercano(m, (lon, lat), radio_m))),
                       key=lambda p: p.distancia_m)[:limite]
        oficiales = [o for o in self.transit.official_stops([p.ruta.id for p in pasos])
                     if o.precision in ("oficial", "direccion")]

        def nombre(paso: PasoCercano) -> str:
            # El paradero oficial de esa ruta, si hay uno a pocos metros con coordenadas confiables.
            cerca = [(distancia_m((paso.longitud, paso.latitud), (o.longitud, o.latitud)), o)
                     for o in oficiales if o.ruta == paso.ruta.id]
            distancia, oficial = min(cerca, key=lambda par: par[0], default=(None, None))
            if oficial and distancia <= self.RADIO_PARADERO_OFICIAL_M:
                return f"Paradero {oficial.nombre}"
            return self._parada((paso.longitud, paso.latitud), paso.ruta, estaciones)[0]

        return [(p, nombre(p)) for p in pasos]

    def _etiquetar(self, opcion: OpcionViaje, estaciones: list[Estacion],
                   nombre_origen: str | None, nombre_destino: str | None) -> OpcionViaje:
        """Pone nombres legibles a los puntos de subida, bajada y transbordo ("Estación Bazurto")."""
        inicio, fin = nombre_origen or "Tu ubicación", nombre_destino or "Tu destino"
        tramos = list(opcion.tramos)
        buses = [k for k, t in enumerate(tramos) if t.modo == "bus"]
        if not buses:
            tramos[0] = replace(tramos[0], desde=inicio, hasta=fin)
            return OpcionViaje(tramos=tuple(tramos))

        paraderos = self.transit.official_stops([r.id for k in buses for r in (tramos[k].ruta, *tramos[k].alternativas)])
        hacia = self.transit.directions()
        for k in buses:
            ruta = tramos[k].ruta
            subida, estacion_subida = self._parada(tramos[k].coordenadas[0], ruta, estaciones)
            bajada, estacion_bajada = self._parada(tramos[k].coordenadas[-1], ruta, estaciones)
            # Fuera de las estaciones, el paradero oficial donde se sube y donde se baja, en el sentido del viaje.
            # La caminata llega al paradero mismo, no al punto de la vía.
            paradero_subida, paradero_bajada = self._paraderos_del_tramo(tramos[k], estacion_subida, estacion_bajada,
                                                                         paraderos)
            if paradero_subida and not estacion_subida:
                subida = self._nombre_de_paradero(paradero_subida)
                if not tramos[k - 1].integrado:
                    tramos[k - 1] = caminata_entre(tramos[k - 1].coordenadas[0],
                                                   (paradero_subida.longitud, paradero_subida.latitud))
            if paradero_bajada and not estacion_bajada:
                bajada = self._nombre_de_paradero(paradero_bajada)
                if not tramos[k + 1].integrado:
                    tramos[k + 1] = caminata_entre((paradero_bajada.longitud, paradero_bajada.latitud),
                                                   tramos[k + 1].coordenadas[-1])
            # Si se sube o se baja en una estación, la caminata llega a la estación misma: así su distancia
            # coincide con la que muestra /stops/nearby para esa estación.
            # Las caminatas de una integración (Santa Lucía ↔ Madre Bernarda) ya miden lo que se camina de verdad.
            if estacion_subida and not tramos[k - 1].integrado:
                tramos[k - 1] = caminata_entre(tramos[k - 1].coordenadas[0],
                                               (estacion_subida.longitud, estacion_subida.latitud))
            if estacion_bajada and not tramos[k + 1].integrado:
                tramos[k + 1] = caminata_entre((estacion_bajada.longitud, estacion_bajada.latitud),
                                               tramos[k + 1].coordenadas[-1])
            # Con «el que pase primero», el módulo solo se dice si todas las rutas paran en el mismo.
            # Con una sola estación, el sentido sale de hacia dónde avanza el bus junto a ella.
            rumbo = (_rumbo(tramos[k].coordenadas, al_subir=bool(estacion_subida))
                     if bool(estacion_subida) != bool(estacion_bajada) else None)
            comos = [abordaje(r.id, estacion_subida.id if estacion_subida else None,
                              estacion_bajada.id if estacion_bajada else None, paraderos, hacia, rumbo)
                     for r in (ruta, *tramos[k].alternativas)]
            modulos = {c.modulo if c else None for c in comos}
            destinos = list(dict.fromkeys(c.hacia for c in comos if c and c.hacia))  # «Bocagrande o el Centro»
            # Quien llega desde la calle (no de un transbordo integrado) puede entrar a la estación de enfrente.
            advertencia = (advertencia_de_estacion(estacion_subida.id, ruta.tipo)
                           if estacion_subida and not tramos[k - 1].integrado else None)
            modulo = modulos.pop() if len(modulos) == 1 else None
            vagones = self._vagones(estacion_subida, modulo, estaciones) if estacion_subida and modulo else ()
            tramos[k] = replace(tramos[k], desde=subida, hasta=bajada, paradas=paradas_del_tramo(tramos[k], estaciones),
                                modulo=modulo, hacia=" o ".join(destinos) if destinos else None, advertencia=advertencia,
                                vagones=vagones)

        # Cada caminata va del punto anterior al siguiente: el origen, una bajada, una subida o el destino.
        for k, tramo in enumerate(tramos):
            if tramo.modo == "caminata":
                desde = tramos[k - 1].hasta if k > 0 else inicio
                hasta = tramos[k + 1].desde if k + 1 < len(tramos) else fin
                tramos[k] = replace(tramo, desde=desde, hasta=hasta)
        return OpcionViaje(tramos=tuple(tramos))

    def _paraderos_del_tramo(self, tramo, estacion_subida: Estacion | None, estacion_bajada: Estacion | None,
                             paraderos: list[ParaderoOficial]) -> tuple[ParaderoOficial | None, ParaderoOficial | None]:
        """
        Los paraderos oficiales de la ruta donde empieza y termina el tramo: los que quedan a menos de 60 m (o la
        estación, si es una). Si hay de los dos sentidos, como en una calle de doble vía, el del sentido en que el de
        subida va antes que el de bajada.
        """
        propios = [p for p in paraderos if p.ruta == tramo.ruta.id and p.longitud is not None]

        def candidatos(punto, estacion: Estacion | None):
            if estacion:
                return [(0.0, p) for p in propios if p.estacion == estacion.id]
            cerca = ((distancia_m(punto, (p.longitud, p.latitud)), p) for p in propios
                     if not p.estacion and p.precision in self.PRECISION_PARA_SUBIR)
            return sorted((par for par in cerca if par[0] <= RADIO_PARADERO_EN_RUTA_M), key=lambda par: par[0])

        subidas = candidatos(tramo.coordenadas[0], estacion_subida)
        bajadas = candidatos(tramo.coordenadas[-1], estacion_bajada)
        pares = [(ds + db, s, b) for ds, s in subidas for db, b in bajadas
                 if s.sentido == b.sentido and (s.orden < b.orden or s.sentido == "circular")]
        if pares:
            _, subida, bajada = min(pares, key=lambda par: par[0])
            return subida, bajada
        return (subidas[0][1] if subidas else None), (bajadas[0][1] if bajadas else None)

    def _nombre_de_paradero(self, paradero: ParaderoOficial) -> str:
        """«Paradero Coca Cola (Av. Pedro de Heredia con Calle 50)»: el nombre de Transcaribe y, para ubicarlo, el cruce."""
        cruce = self.transit.intersection_near(paradero.longitud, paradero.latitud, self.RADIO_CRUCE_M)
        return f"Paradero {paradero.nombre} ({cruce})" if cruce else f"Paradero {paradero.nombre}"

    def _vagones(self, estacion: Estacion, modulo: str, estaciones: list[Estacion]) -> tuple[LadoDeModulo, ...]:
        """De qué lado de la estación queda el vagón del módulo, y el otro, según las subidas de los viajeros (D18).
        Vacío si los viajeros aún no lo enseñaron."""
        if self.subidas is None or estacion.id not in ESTACIONES_DOBLES:
            return ()
        hacia_el_centro = self._hacia_el_centro(estacion, estaciones)
        if hacia_el_centro is None:
            return ()
        if self._subidas_por_vagon is None:
            self._subidas_por_vagon = self.subidas.station_boardings()
        por_vagon = {letra: puntos for (id_estacion, letra), puntos in self._subidas_por_vagon.items()
                     if id_estacion == estacion.id}
        lados = lados_de_la_estacion(por_vagon, hacia_el_centro)
        if modulo[0] not in lados:
            return ()
        return lados[modulo[0]], *(lado for letra, lado in lados.items() if letra != modulo[0])

    def _hacia_el_centro(self, estacion: Estacion, estaciones: list[Estacion]) -> tuple[float, float] | None:
        """Un punto hacia el Centro desde la estación: la estación siguiente por la que pasa la T101 en su ida (del
        Portal al Centro), o, en la última, el reflejo de la anterior."""
        troncal = self.transit.route("T101")
        orden = estaciones_en_orden(troncal, estaciones, solo_propias=False) if troncal else []
        ids = [e.id for e in orden]
        if estacion.id not in ids:
            return None
        k = ids.index(estacion.id)
        if k + 1 < len(orden):
            return orden[k + 1].longitud, orden[k + 1].latitud
        if k > 0:
            return 2 * estacion.longitud - orden[k - 1].longitud, 2 * estacion.latitud - orden[k - 1].latitud
        return None

    def _parada(self, punto: tuple[float, float], ruta: RutaTransporte,
                estaciones: list[Estacion]) -> tuple[str, Estacion | None]:
        """
        Nombre legible del punto de subida o bajada y, si es una estación de la ruta, la estación.
        Fuera de las estaciones, el cruce de calles más cercano: es el respaldo cuando no hay un paradero oficial
        cerca (ese lo nombra `_nombre_de_paradero`).
        """
        propias = [(distancia_m(punto, (e.longitud, e.latitud)), e) for e in estaciones if ruta.id in e.rutas]
        if propias:
            distancia, estacion = min(propias, key=lambda par: par[0])
            if distancia <= self.RADIO_ESTACION_M:
                return f"Estación {estacion.nombre}", estacion
        cruce = self.transit.intersection_near(punto[0], punto[1], self.RADIO_CRUCE_M)
        if cruce:
            return f"Paradero {cruce}", None
        cercano = self.places.nearest(punto[0], punto[1], self.RADIO_REFERENCIA_M)
        if cercano:
            return f"Paradero cerca de {cercano[0].nombre}", None
        return "Paradero sobre la vía", None


def _rumbo(coordenadas, al_subir: bool, metros: float = 300.0) -> tuple[tuple[float, float], tuple[float, float]] | None:
    """Dos puntos (lon, lat) del tramo, en el orden del viaje: la subida y unos [metros] más adelante, o unos [metros]
    antes de la bajada y la bajada."""
    puntos = [tuple(p) for p in (coordenadas if al_subir else reversed(coordenadas))]
    if len(puntos) < 2:
        return None
    andado, lejano = 0.0, puntos[-1]
    for previo, punto in zip(puntos, puntos[1:]):
        andado += distancia_m(previo, punto)
        if andado >= metros:
            lejano = punto
            break
    return (puntos[0], lejano) if al_subir else (lejano, puntos[0])
