"""
Carga en MongoDB los datos de referencia versionados en backend/data/ (generados con
scripts/importar_osm.py, importar_horarios.py, importar_cruces.py y trazar_busetas.py): rutas, estaciones y horarios
de Transcaribe, rutas de buseta, lugares buscables de Cartagena y cruces de calles para nombrar los paraderos.
"""
import hashlib
import json
import statistics
from pathlib import Path

from pymongo import ReplaceOne
from pymongo.collection import Collection
from pymongo.database import Database

from src.domain.direcciones import vias_del_cruce
from src.infrastructure.repositories import REFERENCIA

DATA_DIR = Path(__file__).resolve().parents[2] / "data"


# Cada grupo de colecciones con los archivos de los que sale: si un archivo cambia, el grupo se recarga.
GRUPOS = {
    "transcaribe": ("transcaribe.json", "lugares.json", "busetas.json"),
    "horarios": ("horarios.json", "busetas.json"),
    "cruces": ("cruces.json",),
    "direcciones": ("nomenclatura.json", "cruces.json"),
    "paraderos": ("paraderos.json",),
}


def cargar_datos_de_referencia(db: Database, forzar: bool = False) -> None:
    """
    Idempotente. Carga lo que esté vacío y recarga lo que haya cambiado en backend/data/ desde la última carga
    (por la huella de sus archivos): así una base que ya existía recibe las estaciones o rutas nuevas al
    actualizar el servidor, sin borrar nada a mano.
    """
    def _cargar_transcaribe():
        transcaribe = _leer("transcaribe.json")
        _reemplazar(db.transit_routes, transcaribe["rutas"] + rutas_de_busetas())
        _reemplazar(db.stations, transcaribe["estaciones"])
        _reemplazar(db.places, _leer("lugares.json")["lugares"])

    def _cargar_paraderos():
        paraderos = _leer("paraderos.json")
        _reemplazar(db.route_stops, paraderos["paraderos"])
        _reemplazar(db.route_directions, [{"_id": k, "hacia": v} for k, v in paraderos["hacia"].items()])

    cargas = {
        "transcaribe": (db.transit_routes, _cargar_transcaribe),
        "horarios": (db.route_schedules, lambda: _reemplazar(
            db.route_schedules, _leer("horarios.json")["horarios"] + horarios_de_busetas())),
        "cruces": (db.intersections, lambda: _reemplazar(db.intersections, _leer("cruces.json")["cruces"])),
        "direcciones": (db.address_crossings, lambda: _reemplazar(db.address_crossings, cruces_para_direcciones())),
        "paraderos": (db.route_stops, _cargar_paraderos),
    }

    for grupo, (coleccion, cargar) in cargas.items():
        huella = _huella(GRUPOS[grupo])
        previa = db.reference_data.find_one({"_id": grupo})
        if forzar or coleccion.estimated_document_count() == 0 or not previa or previa.get("huella") != huella:
            cargar()
            db.reference_data.replace_one({"_id": grupo}, {"_id": grupo, "huella": huella}, upsert=True)
    REFERENCIA.limpiar()


def _huella(archivos: tuple[str, ...]) -> str:
    h = hashlib.sha256()
    for nombre in archivos:
        ruta = DATA_DIR / nombre
        h.update(nombre.encode())
        h.update(ruta.read_bytes() if ruta.exists() else b"")
    return h.hexdigest()


def rutas_de_busetas() -> list[dict]:
    """
    Las rutas de buseta de busetas.json (trazadas desde los actos del DATT) como documentos de ruta: su circuito
    completo como recorrido, la espera según la frecuencia oficial y el pasaje, que se paga aparte de Transcaribe.
    """
    if not (DATA_DIR / "busetas.json").exists():
        return []
    datos = _leer("busetas.json")
    pasaje_urbano = datos.get("tarifas", {}).get("urbana")
    documentos = []
    for ruta in datos["rutas"]:
        sentidos = ruta["sentidos"]
        partes = [sentidos["circuito"]] if "circuito" in sentidos else [sentidos[s] for s in ("ida", "vuelta")
                                                                        if s in sentidos]
        coordenadas = []
        for parte in partes:
            coordenadas.extend(parte["coordenadas"][1:] if coordenadas and coordenadas[-1] == parte["coordenadas"][0]
                               else parte["coordenadas"])
        if len(coordenadas) < 2:
            continue
        documentos.append({
            "_id": ruta["_id"], "nombre": ruta["nombre"], "tipo": "buseta",
            "geometria": {"type": "LineString", "coordinates": coordenadas}, "cortes_en_osm": 0,
            "desde": ruta.get("desde", ""), "hasta": ruta.get("hasta", ""), "circular": True,
            "espera_min": espera_segun_servicio(ruta.get("servicio", {})),
            "pasaje": ruta.get("pasaje", pasaje_urbano),
            **{k: ruta[k] for k in ("codigo", "modo", "empresas", "vehiculos", "fuente", "servicio", "confianza",
                                    "notas", "pasajes_rurales") if k in ruta},
        })
    return documentos


# Cuando el acto no fija el período de servicio (el Decreto 683 de 1990 se lo deja al DATT), el de casi todos los
# demás: así no se sugiere una buseta a las 3 de la mañana.
SERVICIO_TIPICO_DE_BUSETA = ["05:00", "22:00"]
# Los actos de los 80 dan frecuencias de 1 o 2 minutos en hora pico; esperar menos de esto no es realista.
ESPERA_MINIMA_DE_BUSETA_MIN = 3.0


def horarios_de_busetas() -> list[dict]:
    """El período de servicio que fija cada acto (de 05:00 a 22:00…), el mismo todos los días: no distingue."""
    if not (DATA_DIR / "busetas.json").exists():
        return []
    horarios = []
    for ruta in _leer("busetas.json")["rutas"]:
        servicio = ruta.get("servicio", {})
        franja = [servicio["inicio"], servicio["fin"]] if servicio.get("inicio") and servicio.get("fin") \
            else SERVICIO_TIPICO_DE_BUSETA
        horarios.append({"_id": ruta["_id"], "lunes_a_viernes": franja, "sabado": franja, "domingo_y_festivos": franja})
    return horarios


def espera_segun_servicio(servicio: dict) -> float | None:
    """La mitad del intervalo típico entre buses: la mediana de las frecuencias del acto, o de sus despachos fijos."""
    intervalos = [f["cada_min"] for f in servicio.get("frecuencias", []) if f.get("cada_min")]
    despachos = sorted(int(h[:2]) * 60 + int(h[3:5]) for h in servicio.get("despachos", []))
    if not intervalos and len(despachos) >= 2:
        intervalos = [b - a for a, b in zip(despachos, despachos[1:])]
    return max(ESPERA_MINIMA_DE_BUSETA_MIN, round(statistics.median(intervalos) / 2, 1)) if intervalos else None


def cruces_para_direcciones() -> list[dict]:
    """
    Los cruces con alguna vía numerada, con sus vías como claves («calle:9») para buscar direcciones. Salen de
    nomenclatura.json (toda la ciudad) si existe; si no, de los cruces cercanos a las rutas.
    """
    origen = DATA_DIR / "nomenclatura.json"
    cruces = _leer(origen.name)["cruces"] if origen.exists() else _leer("cruces.json")["cruces"]
    resultado = []
    for c in cruces:
        # nomenclatura.json trae todas las vías del cruce; cruces.json, solo las dos principales en el nombre.
        vias = [v for nombre in c.get("vias", []) if (v := vias_del_cruce(nombre))] or [vias_del_cruce(c["nombre"])]
        claves = sorted({via.clave for grupo in vias for via in grupo})
        if claves:
            resultado.append({"_id": c["_id"], "nombre": c["nombre"], "ubicacion": c["ubicacion"], "vias": claves})
    return resultado


def _leer(nombre: str) -> dict:
    return json.loads((DATA_DIR / nombre).read_text(encoding="utf-8"))


def _reemplazar(coleccion: Collection, documentos: list[dict]) -> None:
    """Deja la colección igual a los datos: actualiza o crea cada documento y borra los que ya no están."""
    coleccion.bulk_write([ReplaceOne({"_id": d["_id"]}, d, upsert=True) for d in documentos])
    coleccion.delete_many({"_id": {"$nin": [d["_id"] for d in documentos]}})
