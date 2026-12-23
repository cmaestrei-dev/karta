"""
Traza los recorridos de las rutas de buseta (transporte público colectivo, TPC) a partir de su descripción en los
actos administrativos del DATT («Transversal 54, Calle 30, Avenida Pedro de Heredia…»).

Entrada: backend/data/fuentes/busetas/recorridos.json, escrito a mano a partir de los decretos. Cada sentido es una
lista ordenada de puntos de paso:
  {"cruce": ["Transversal 54", "Calle 30"]}        el cruce de dos vías con nombre en OpenStreetMap
  {"via": "Avenida Luis Carlos López", "cerca_de": "India Catalina"}
                                                   el punto de esa vía más cercano a una referencia: "cerca_de"
                                                   (un lugar) o "cerca": [lon, lat]; sin referencia, al punto anterior
  {"lugar": "Glorieta Santander"}                  un lugar con nombre en lugares.json o en OpenStreetMap
  {"punto": [lon, lat], "nota": "..."}             un punto fijo, cuando no hay otro modo de nombrarlo
Los "cruce" también aceptan "cerca_de" o "cerca" cuando las dos vías se cruzan en varios sitios.
Salida: backend/data/busetas.json, con la geometría de cada sentido y las vías por las que pasa, para comparar con
el decreto. Las respuestas de OSRM se guardan en ~/.cache/karta-osrm y las consultas nuevas salen como máximo una
por segundo entre todos los procesos que lo usen a la vez.

Necesita red: las vías de OpenStreetMap (Overpass, guardadas en karta-datos/osm/vias-cartagena.json) y el ruteador
OSRM, que une los puntos de paso por calles reales y respeta los sentidos viales.

Uso:
    python -m scripts.trazar_busetas                      # todas las rutas
    python -m scripts.trazar_busetas --ruta B15           # una sola
    python -m scripts.trazar_busetas --entrada otro.json --salida /tmp/x.json
"""
import argparse
import fcntl
import hashlib
import json
import os
import math
import re
import time
import unicodedata
from collections import defaultdict
from pathlib import Path
from urllib.parse import quote
from urllib.request import Request, urlopen

DATA_DIR = Path(__file__).resolve().parents[1] / "data"
ENTRADA = DATA_DIR / "fuentes" / "busetas" / "recorridos.json"
SALIDA = DATA_DIR / "busetas.json"
VIAS_POR_DEFECTO = Path.home() / "Proyectos" / "karta-datos" / "osm" / "vias-cartagena.json"
CACHE_OSRM = Path(os.environ.get("KARTA_OSRM_CACHE", Path.home() / ".cache" / "karta-osrm"))
OSRM_URL = "https://router.project-osrm.org/route/v1/driving/"
USER_AGENT = "Karta/1.0"

ABREVIATURAS = {
    "cra": "carrera", "cr": "carrera", "kr": "carrera", "kra": "carrera", "carr": "carrera",
    "cl": "calle", "cll": "calle",
    "tv": "transversal", "tr": "transversal", "trans": "transversal", "transv": "transversal",
    "dg": "diagonal", "diag": "diagonal",
    "av": "avenida", "avda": "avenida",
}


def normalizar(nombre: str) -> str:
    """«Cra. 50A», «Carrera 50 A» y «KR 50a» quedan iguales: «carrera 50a». Sin tildes ni signos."""
    texto = unicodedata.normalize("NFD", nombre.lower())
    texto = "".join(c for c in texto if unicodedata.category(c) != "Mn")
    texto = re.sub(r"[.,;:#°º]", " ", texto)
    texto = re.sub(r"(\d)\s+([a-z])\b", r"\1\2", texto)  # «50 A» → «50a»
    return " ".join(ABREVIATURAS.get(p, p) for p in texto.split())


def distancia_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    (lon1, lat1), (lon2, lat2) = a, b
    x = math.radians(lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2))
    y = math.radians(lat2 - lat1)
    return 6_371_000 * math.hypot(x, y)


class Vias:
    """Las vías de OpenStreetMap indexadas por cada nombre con que se conocen (name, alt_name, old_name, ref…)."""

    CLAVES = ("name", "alt_name", "old_name", "official_name", "short_name", "ref", "loc_name")

    def __init__(self, ruta: Path):
        self.por_nombre: dict[str, list[dict]] = defaultdict(list)
        for via in json.load(open(ruta))["elements"]:
            if via.get("type") != "way" or "geometry" not in via:
                continue
            # Los nodos por su posición: en OSM dos vías que se cruzan comparten el nodo, y con él la coordenada.
            via["puntos"] = [(p["lon"], p["lat"]) for p in via["geometry"]]
            for clave in self.CLAVES:
                for nombre in str(via.get("tags", {}).get(clave, "")).split(";"):
                    if nombre.strip():
                        self.por_nombre[normalizar(nombre)].append(via)

    def de(self, nombre: str) -> list[dict]:
        return self.por_nombre.get(normalizar(nombre), [])

    def cruces(self, a: str, b: str) -> list[tuple[float, float]]:
        """Los nodos que comparten las vías llamadas `a` y `b`."""
        nodos_a = {p for via in self.de(a) for p in via["puntos"]}
        return sorted({p for via in self.de(b) for p in via["puntos"] if p in nodos_a})

    def punto_mas_cercano(self, nombre: str, referencia: tuple[float, float]) -> tuple[float, float] | None:
        """El punto de la vía llamada `nombre` más cercano a `referencia` (proyectado sobre sus segmentos)."""
        mejor = None
        for via in self.de(nombre):
            for a, b in zip(via["puntos"], via["puntos"][1:]):
                p = _proyectar(referencia, a, b)
                d = distancia_m(p, referencia)
                if mejor is None or d < mejor[0]:
                    mejor = (d, p)
        return mejor[1] if mejor else None


def _proyectar(p, a, b):
    """La proyección de p sobre el segmento a-b, en coordenadas locales (sirve para distancias de una ciudad)."""
    k = math.cos(math.radians(a[1]))
    ax, ay, bx, by, px, py = a[0] * k, a[1], b[0] * k, b[1], p[0] * k, p[1]
    dx, dy = bx - ax, by - ay
    largo = dx * dx + dy * dy
    t = 0.0 if largo == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / largo))
    return ((ax + t * dx) / k, ay + t * dy)


def _referencia(paso: dict, lugares: dict, anterior):
    if "cerca" in paso:
        return tuple(paso["cerca"]), ""
    if "cerca_de" in paso:
        ref = lugares.get(normalizar(paso["cerca_de"]))
        return (ref, "") if ref else (anterior, f"lugar de referencia desconocido: {paso['cerca_de']}")
    return anterior, ""


def resolver(punto: dict, vias: Vias, lugares: dict[str, tuple[float, float]],
             anterior: tuple[float, float] | None) -> tuple[tuple[float, float] | None, str]:
    """Las coordenadas de un punto de paso y una nota si es dudoso (varios cruces, nombre desconocido…)."""
    if "punto" in punto:
        return tuple(punto["punto"]), ""
    if "lugar" in punto:
        encontrado = lugares.get(normalizar(punto["lugar"]))
        return (encontrado, "") if encontrado else (None, f"lugar desconocido: {punto['lugar']}")
    if "via" in punto:
        if not vias.de(punto["via"]):
            return None, f"vía desconocida en OSM: {punto['via']}"
        referencia, aviso = _referencia(punto, lugares, anterior)
        if referencia is None:
            return None, "vía sin referencia: falta cerca_de o cerca"
        elegido = vias.punto_mas_cercano(punto["via"], referencia)
        lejos = distancia_m(elegido, referencia)
        if lejos > 400:
            aviso = (aviso + "; " if aviso else "") + f"la vía queda a {lejos:.0f} m de la referencia"
        return elegido, aviso
    a, b = punto["cruce"]
    for nombre in (a, b):
        if not vias.de(nombre):
            return None, f"vía desconocida en OSM: {nombre}"
    candidatos = vias.cruces(a, b)
    if not candidatos:
        return None, f"{a} y {b} no se cruzan en OSM"
    if len(candidatos) == 1:
        return candidatos[0], ""
    # Varias intersecciones (una vía doble, una glorieta, o dos vías que se cruzan dos veces): la más cercana al
    # punto anterior, o la indicada con "cerca": [lon, lat].
    referencia, _ = _referencia(punto, lugares, anterior)
    if referencia is None:
        return candidatos[0], f"{len(candidatos)} cruces posibles y sin referencia; se tomó el primero"
    elegido = min(candidatos, key=lambda c: distancia_m(c, referencia))
    lejos = [c for c in candidatos if distancia_m(c, elegido) > 150]
    return elegido, (f"{len(lejos) + 1} cruces separados entre sí; se tomó el más cercano" if lejos else "")


def rutear(puntos: list[tuple[float, float]], giros_en_u: bool = False) -> dict:
    """
    Une los puntos por calles con OSRM; devuelve la geometría y las vías recorridas, en orden. Por defecto OSRM no
    da la vuelta en U en un punto de paso (rodea la manzana); con giros_en_u=True sí, para los retornos.
    """
    coordenadas = ";".join(f"{lon:.6f},{lat:.6f}" for lon, lat in puntos)
    url = f"{OSRM_URL}{quote(coordenadas, safe=';,.-')}?overview=full&geometries=geojson&steps=true"
    if giros_en_u:
        url += "&continue_straight=false"
    datos = _consultar_osrm(url)
    if datos.get("code") != "Ok":
        raise RuntimeError(f"OSRM: {datos.get('code')} {datos.get('message', '')}")
    ruta = datos["routes"][0]
    nombres: list[str] = []
    for tramo in ruta["legs"]:
        for paso in tramo["steps"]:
            nombre = paso.get("name") or paso.get("ref") or ""
            if nombre and (not nombres or nombres[-1] != nombre):
                nombres.append(nombre)
    return {"coordenadas": [[round(lon, 6), round(lat, 6)] for lon, lat in ruta["geometry"]["coordinates"]],
            "distancia_m": round(ruta["distance"]), "vias_recorridas": nombres}


def _consultar_osrm(url: str) -> dict:
    """Con caché en disco y, para lo nuevo, una consulta por segundo como pide el servidor público de OSRM."""
    CACHE_OSRM.mkdir(parents=True, exist_ok=True)
    archivo = CACHE_OSRM / (hashlib.sha256(url.encode()).hexdigest() + ".json")
    if archivo.exists():
        return json.loads(archivo.read_text())
    with open(CACHE_OSRM / ".candado", "a+") as candado:
        fcntl.flock(candado, fcntl.LOCK_EX)
        ultima = CACHE_OSRM / ".ultima"
        espera = 1.1 - (time.time() - float(ultima.read_text() or 0)) if ultima.exists() else 0
        if espera > 0:
            time.sleep(espera)
        for intento in range(4):
            try:
                with urlopen(Request(url, headers={"User-Agent": USER_AGENT}), timeout=60) as respuesta:
                    datos = json.load(respuesta)
                break
            except OSError:
                time.sleep(2 ** (intento + 1))
        else:
            raise RuntimeError("OSRM no respondió")
        ultima.write_text(str(time.time()))
    if datos.get("code") == "Ok":
        archivo.write_text(json.dumps(datos))
    return datos


def cargar_lugares(vias_json: Path) -> dict[str, tuple[float, float]]:
    """Los lugares con nombre: los de lugares.json de Karta y, si existe, lugares-cartagena.json de OSM."""
    lugares: dict[str, tuple[float, float]] = {}
    for lugar in json.load(open(DATA_DIR / "lugares.json"))["lugares"]:
        lugares.setdefault(normalizar(lugar["nombre"]), tuple(lugar["ubicacion"]["coordinates"]))
    extra = vias_json.with_name("lugares-cartagena.json")
    if extra.exists():
        for elemento in json.load(open(extra))["elements"]:
            nombre = elemento.get("tags", {}).get("name")
            centro = elemento.get("center") or ({"lon": elemento["lon"], "lat": elemento["lat"]} if "lon" in elemento else None)
            if nombre and centro:
                lugares.setdefault(normalizar(nombre), (centro["lon"], centro["lat"]))
    return lugares


def trazar(ruta: dict, vias: Vias, lugares: dict) -> dict:
    resultado = {k: v for k, v in ruta.items() if k not in ("sentidos", "giros_en_u")}
    resultado["sentidos"] = {}
    for sentido, pasos in ruta["sentidos"].items():
        puntos, avisos, anterior = [], [], None
        for i, paso in enumerate(pasos):
            punto, aviso = resolver(paso, vias, lugares, anterior)
            if aviso:
                avisos.append(f"punto {i + 1} {json.dumps(paso, ensure_ascii=False)}: {aviso}")
            if punto:
                puntos.append(punto)
                anterior = punto
        trazado = rutear(puntos, ruta.get("giros_en_u", False)) if len(puntos) >= 2 else {"coordenadas": [], "distancia_m": 0, "vias_recorridas": []}
        resultado["sentidos"][sentido] = {**trazado, "puntos_de_paso": [list(p) for p in puntos], "avisos": avisos}
    return resultado


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--ruta", help="Solo esta ruta (por su _id)")
    parser.add_argument("--vias", type=Path, default=VIAS_POR_DEFECTO)
    parser.add_argument("--entrada", type=Path, default=ENTRADA)
    parser.add_argument("--salida", type=Path, default=SALIDA)
    args = parser.parse_args()

    entrada = json.load(open(args.entrada))
    vias = Vias(args.vias)
    lugares = cargar_lugares(args.vias)
    anteriores = {r["_id"]: r for r in json.load(open(args.salida))["rutas"]} if args.salida.exists() else {}
    rutas = []
    for ruta in entrada["rutas"]:
        if args.ruta and ruta["_id"] != args.ruta:
            if ruta["_id"] in anteriores:
                rutas.append(anteriores[ruta["_id"]])
            continue
        print(f"Trazando {ruta['_id']}…")
        trazada = trazar(ruta, vias, lugares)
        for sentido, datos in trazada["sentidos"].items():
            print(f"  {sentido}: {datos['distancia_m'] / 1000:.1f} km por {' → '.join(datos['vias_recorridas'])}")
            for aviso in datos["avisos"]:
                print(f"    ⚠ {aviso}")
        rutas.append(trazada)
    salida = {"atribucion": entrada["atribucion"], "tarifas": entrada.get("tarifas", {}), "rutas": rutas}
    args.salida.write_text(json.dumps(salida, ensure_ascii=False, indent=1) + "\n")
    print(f"Escrito {args.salida}")


if __name__ == "__main__":
    main()
