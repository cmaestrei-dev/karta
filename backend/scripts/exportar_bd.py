"""
Exporta a JSON las colecciones de referencia de la base de Karta, para entregarla aparte del código (por ejemplo, al
profesor) y restaurarla con mongoimport en cualquier MongoDB.

Son las que carga src/infrastructure/reference_data.py desde backend/data: rutas, estaciones, lugares, horarios,
paraderos, sentidos y cruces de calles, más las huellas de esa carga. No se exporta nada de los viajeros (cuentas,
reportes, votos, lugares guardados): son datos personales, y la API los crea al usarse.

Cada colección va en «<colección>.json», un documento por línea en JSON extendido (conserva los ObjectId, las
fechas y los GeoJSON tal cual), que es lo que lee mongoimport sin opciones extra.

Uso (desde backend/, con MONGO_URI y MONGO_DB de la base que se quiere exportar, después de que la API la cargó):
    python -m scripts.exportar_bd [--salida CARPETA] [--colecciones transit_routes,stations]
Por defecto escribe en entrega/base-de-datos/ en la raíz del repositorio (fuera de git).
Para restaurar: ver docs/ejecutar-localmente.md o el LEEME.txt que queda junto a los archivos.
"""
import argparse
from pathlib import Path

from bson import json_util

from src.infrastructure.database import get_database

RAIZ = Path(__file__).resolve().parents[2]
SALIDA = RAIZ / "entrega" / "base-de-datos"

# Las colecciones de reference_data.cargar_datos_de_referencia, en el orden en que se cargan.
REFERENCIA = {
    "transit_routes": "Rutas de Transcaribe con su trazado (GeoJSON) — transcaribe.json",
    "stations": "Estaciones con las rutas que paran en cada una — transcaribe.json",
    "places": "Lugares buscables de Cartagena — lugares.json",
    "route_schedules": "Horarios de cada ruta (GTFS oficial; fines de semana, datos de 2025) — horarios.json",
    "intersections": "Cruces de calles para nombrar los paraderos — cruces.json",
    "address_crossings": "Cruces con sus vías numeradas, para buscar direcciones — nomenclatura.json y cruces.json",
    "route_stops": "Paraderos oficiales de cada ruta y sentido, en orden y con su ubicación — paraderos.json",
    "route_directions": "Hacia dónde va cada ruta en cada sentido — paraderos.json",
    "reference_data": "Huellas de los archivos cargados: con ellas la API sabe que no tiene que recargar",
}


def exportar(salida: Path, colecciones: list[str]) -> dict[str, int]:
    db = get_database()
    salida.mkdir(parents=True, exist_ok=True)
    exportados = {}
    for nombre in colecciones:
        with open(salida / f"{nombre}.json", "w", encoding="utf-8") as archivo:
            cuantos = 0
            for doc in db[nombre].find().sort("_id", 1):
                archivo.write(json_util.dumps(doc, json_options=json_util.RELAXED_JSON_OPTIONS, ensure_ascii=False))
                archivo.write("\n")
                cuantos += 1
        exportados[nombre] = cuantos
    (salida / "LEEME.txt").write_text(_leeme(db.name, exportados), encoding="utf-8")
    return exportados


def _leeme(base: str, exportados: dict[str, int]) -> str:
    filas = "\n".join(f"  {nombre}.json  ({cuantos} documentos): {REFERENCIA.get(nombre, '')}"
                      for nombre, cuantos in exportados.items())
    return f"""Base de datos de Karta: colecciones de referencia exportadas de la base «{base}».

{filas}

Un documento por línea, en JSON extendido de MongoDB. Para restaurarlas en un MongoDB (por ejemplo, el de
docker compose, usuario karta y contraseña karta), desde esta carpeta:

  for f in *.json; do
    mongoimport --uri "mongodb://karta:karta@localhost:27017/karta?authSource=admin" \\
      --collection "${{f%.json}}" --mode upsert --file "$f"
  done

Con --mode upsert se puede correr varias veces. Luego, al arrancar la API (docker compose up), se crean los
índices (entre ellos los geoespaciales 2dsphere) y, como las huellas coinciden con backend/data, no se recarga
nada. Sin restaurar nada, la API crea y llena estas mismas colecciones sola desde backend/data al arrancar.
Más detalles: docs/ejecutar-localmente.md.
"""


def main():
    argumentos = argparse.ArgumentParser(description=__doc__.split("\n\n")[0].strip())
    argumentos.add_argument("--salida", type=Path, default=SALIDA, help=f"carpeta de salida (por defecto, {SALIDA})")
    argumentos.add_argument("--colecciones", help="separadas por coma; por defecto, todas las de referencia")
    a = argumentos.parse_args()
    colecciones = [c.strip() for c in a.colecciones.split(",") if c.strip()] if a.colecciones else list(REFERENCIA)
    exportados = exportar(a.salida, colecciones)
    for nombre, cuantos in exportados.items():
        print(f"  {nombre}: {cuantos}")
    print(f"✅ {len(exportados)} colecciones, {sum(exportados.values())} documentos en {a.salida}")


if __name__ == "__main__":
    main()
