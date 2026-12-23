"""
Dibuja las rutas de buseta trazadas por trazar_busetas.py para revisarlas contra el decreto.

  --png DIR    una imagen por ruta, sin conexión: las calles de OSM de fondo (las principales con su nombre), los
               barrios, el recorrido con flechas de sentido y los puntos de paso numerados. Necesita Pillow.
  --html ARCH  un mapa interactivo con todas las rutas (Leaflet sobre OpenStreetMap), para revisarlo en el navegador.

Uso:
    python3 scripts/mapa_busetas.py --png /tmp/busetas-png
    python3 scripts/mapa_busetas.py --png /tmp/p --ruta B25 --salida /tmp/grupo.json
    python3 scripts/mapa_busetas.py --html ~/Proyectos/karta-datos/busetas/mapa.html
"""
import argparse
import html
import json
import math
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parents[1] / "data"
VIAS_POR_DEFECTO = Path.home() / "Proyectos" / "karta-datos" / "osm" / "vias-cartagena.json"
COLORES_SENTIDO = {"ida": (214, 39, 40), "vuelta": (31, 119, 180), "circuito": (214, 39, 40)}
COLORES_HTML = ["#d62728", "#1f77b4", "#2ca02c", "#9467bd", "#ff7f0e", "#8c564b", "#e377c2", "#17becf", "#bcbd22",
                "#393b79", "#ad494a", "#637939", "#7b4173", "#3182bd", "#e6550d", "#31a354", "#756bb1", "#636363"]
GROSOR = {"motorway": 5, "trunk": 5, "primary": 4, "secondary": 3, "tertiary": 2}
FUENTE = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"


def _fuente(tamano):
    from PIL import ImageFont
    try:
        return ImageFont.truetype(FUENTE, tamano)
    except OSError:
        return ImageFont.load_default()


def png_de_ruta(ruta: dict, vias: list[dict], barrios: list[tuple[str, tuple[float, float]]], destino: Path):
    from PIL import Image, ImageDraw

    puntos = [tuple(c) for s in ruta["sentidos"].values() for c in s["coordenadas"] + s["puntos_de_paso"]]
    if not puntos:
        return
    lon0, lon1 = min(p[0] for p in puntos), max(p[0] for p in puntos)
    lat0, lat1 = min(p[1] for p in puntos), max(p[1] for p in puntos)
    k = math.cos(math.radians((lat0 + lat1) / 2))
    ancho_m, alto_m = (lon1 - lon0) * k, (lat1 - lat0)
    lado = max(ancho_m, alto_m) * 1.12 or 0.01
    cx, cy = (lon0 + lon1) / 2 * k, (lat0 + lat1) / 2
    tam = 1600
    escala = tam / lado

    def px(lon, lat):
        return ((lon * k - cx) * escala + tam / 2, (cy - lat) * escala + tam / 2)

    img = Image.new("RGB", (tam, tam), (250, 250, 247))
    d = ImageDraw.Draw(img)
    dentro = lambda x, y: -50 <= x <= tam + 50 and -50 <= y <= tam + 50
    nombres_puestos = []
    for via in sorted(vias, key=lambda v: GROSOR.get(v["tags"].get("highway", "").replace("_link", ""), 1)):
        xy = [px(lon, lat) for lon, lat in via["puntos"]]
        if not any(dentro(x, y) for x, y in xy):
            continue
        clase = via["tags"].get("highway", "").replace("_link", "")
        g = GROSOR.get(clase, 1)
        d.line(xy, fill=(150, 150, 150) if g >= 3 else (205, 205, 205), width=g)
        nombre = via["tags"].get("name")
        if nombre and g >= 2 and len(xy) >= 2:
            x, y = xy[len(xy) // 2]
            if dentro(x, y) and all(math.hypot(x - a, y - b) > 140 or n != nombre for n, a, b in nombres_puestos) \
                    and all(math.hypot(x - a, y - b) > 45 for _, a, b in nombres_puestos):
                d.text((x + 3, y - 14), nombre, fill=(90, 90, 90), font=_fuente(15))
                nombres_puestos.append((nombre, x, y))
    for nombre, (lon, lat) in barrios:
        x, y = px(lon, lat)
        if dentro(x, y):
            d.text((x, y), nombre.upper(), fill=(70, 110, 170), font=_fuente(14), anchor="mm")
    fuente_num = _fuente(18)
    for sentido, datos in ruta["sentidos"].items():
        color = COLORES_SENTIDO.get(sentido, (214, 39, 40))
        xy = [px(lon, lat) for lon, lat in datos["coordenadas"]]
        if len(xy) >= 2:
            d.line(xy, fill=color, width=5, joint="curve")
            recorrido = 0.0
            for (x0, y0), (x1, y1) in zip(xy, xy[1:]):
                seg = math.hypot(x1 - x0, y1 - y0)
                recorrido += seg
                if recorrido > 70 and seg > 0:
                    recorrido = 0.0
                    ux, uy = (x1 - x0) / seg, (y1 - y0) / seg
                    mx, my = (x0 + x1) / 2, (y0 + y1) / 2
                    d.polygon([(mx + ux * 9, my + uy * 9), (mx - ux * 6 - uy * 7, my - uy * 6 + ux * 7),
                               (mx - ux * 6 + uy * 7, my - uy * 6 - ux * 7)], fill=(0, 0, 0))
        for i, (lon, lat) in enumerate(datos["puntos_de_paso"], 1):
            x, y = px(lon, lat)
            d.ellipse([x - 13, y - 13, x + 13, y + 13], fill=(255, 255, 255), outline=color, width=3)
            d.text((x, y), str(i), fill=(0, 0, 0), font=fuente_num, anchor="mm")
    km = " · ".join(f"{s} {v['distancia_m'] / 1000:.1f} km" for s, v in ruta["sentidos"].items())
    d.rectangle([0, 0, tam, 64], fill=(255, 255, 255))
    d.text((16, 8), f"{ruta['_id']} · {ruta.get('nombre', '')}", fill=(0, 0, 0), font=_fuente(24))
    d.text((16, 38), f"{km} · flechas = sentido · rojo ida/circuito, azul vuelta · 1 km = {escala / 111.32:.0f} px",
           fill=(60, 60, 60), font=_fuente(16))
    img.save(destino)


def html_de_todas(salida: dict, destino: Path):
    capas = []
    for i, ruta in enumerate(salida["rutas"]):
        color = COLORES_HTML[i % len(COLORES_HTML)]
        sentidos = []
        for nombre, datos in ruta["sentidos"].items():
            sentidos.append({"nombre": nombre, "coords": [[lat, lon] for lon, lat in datos["coordenadas"]],
                             "km": round(datos["distancia_m"] / 1000, 1), "vias": datos["vias_recorridas"]})
        capas.append({"id": ruta["_id"], "nombre": ruta.get("nombre", ""), "color": color,
                      "fuente": ruta.get("fuente", {}), "servicio": ruta.get("servicio", {}), "sentidos": sentidos,
                      "confianza": ruta.get("confianza"), "notas": ruta.get("notas", [])})
    datos_js = json.dumps(capas, ensure_ascii=False)
    titulo = "Rutas de buseta de Cartagena · borrador para revisar"
    destino.write_text(f"""<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(titulo)}</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
 body{{margin:0;font:14px system-ui,sans-serif;display:flex;height:100vh}}
 #lista{{width:320px;overflow:auto;padding:12px;box-sizing:border-box;border-right:1px solid #ddd}}
 #mapa{{flex:1}} h1{{font-size:16px;margin:0 0 4px}} p.nota{{color:#555;font-size:12px;margin:0 0 10px}}
 label{{display:flex;gap:8px;align-items:center;padding:5px 4px;border-radius:6px;cursor:pointer}}
 label:hover{{background:#f2f2f2}} .barra{{width:22px;height:5px;border-radius:3px;flex:none}}
 .botones button{{margin:0 6px 8px 0}} .nombre{{flex:1}} .nombre:hover{{text-decoration:underline}}
 .conf{{font-size:11px;padding:1px 6px;border-radius:9px;background:#eee;color:#444;flex:none}}
 .conf.baja{{background:#fde2e1;color:#9b1c1c}} .leaflet-popup-content ul{{padding-left:16px;margin:4px 0}}
</style></head><body>
<div id="lista"><h1>{html.escape(titulo)}</h1>
<p class="nota">Trazadas desde los decretos y resoluciones que entregó el DATT. Algunos actos son de los años 80 y 90:
el recorrido real puede haber cambiado. Toca el nombre de una ruta para verla sola, y su línea para ver la fuente
y las dudas. Las de confianza «baja» no se sugieren en los viajes hasta confirmarlas.</p>
<div class="botones"><button onclick="todas(true)">Ver todas</button><button onclick="todas(false)">Ocultar todas</button></div>
<div id="rutas"></div></div>
<div id="mapa"></div>
<script>
const RUTAS = {datos_js};
const mapa = L.map('mapa').setView([10.40, -75.50], 12);
L.tileLayer('https://tile.openstreetmap.org/{{z}}/{{x}}/{{y}}.png', {{maxZoom: 19,
  attribution: '&copy; colaboradores de OpenStreetMap'}}).addTo(mapa);
const capas = {{}};
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}})[c]);
for (const r of RUTAS) {{
  const grupo = L.featureGroup();
  for (const s of r.sentidos) {{
    const linea = L.polyline(s.coords, {{color: r.color, weight: s.nombre === 'vuelta' ? 3 : 5, opacity: .85,
      dashArray: s.nombre === 'vuelta' ? '8 6' : null}});
    const f = r.fuente || {{}};
    linea.bindPopup(`<b>${{esc(r.id)}} · ${{esc(r.nombre)}}</b><br>${{esc(s.nombre)}}: ${{s.km}} km<br>
      <small>${{esc(f.acto || '')}}${{f.fecha ? ' (' + esc(f.fecha) + ')' : ''}}</small><br>
      <small style="color:#666">${{esc(s.vias.slice(0, 18).join(' → '))}}</small>
      ${{r.notas.length ? '<ul>' + r.notas.slice(0, 6).map(n => '<li><small>' + esc(n) + '</small></li>').join('') + '</ul>' : ''}}`,
      {{maxWidth: 420, maxHeight: 360}});
    grupo.addLayer(linea);
  }}
  grupo.addTo(mapa); capas[r.id] = grupo;
  const fila = document.createElement('label');
  fila.innerHTML = `<input type="checkbox" checked><span class="barra" style="background:${{r.color}}"></span>
    <span class="nombre"><b>${{esc(r.id)}}</b> ${{esc(r.nombre)}}</span>
    <span class="conf ${{esc(r.confianza)}}">${{esc(r.confianza || '')}}</span>`;
  const casilla = fila.querySelector('input');
  casilla.onchange = e => e.target.checked ? grupo.addTo(mapa) : mapa.removeLayer(grupo);
  fila.querySelector('.nombre').onclick = e => {{
    e.preventDefault(); todas(false); casilla.checked = true; grupo.addTo(mapa); mapa.fitBounds(grupo.getBounds());
  }};
  document.getElementById('rutas').appendChild(fila);
}}
function todas(ver) {{
  document.querySelectorAll('#rutas input').forEach(i => {{ i.checked = ver; i.onchange({{target: i}}); }});
}}
const todo = L.featureGroup(Object.values(capas)); if (todo.getLayers().length) mapa.fitBounds(todo.getBounds());
</script></body></html>
""")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--salida", type=Path, default=DATA_DIR / "busetas.json", help="El JSON de trazar_busetas")
    parser.add_argument("--vias", type=Path, default=VIAS_POR_DEFECTO)
    parser.add_argument("--ruta", action="append", help="Solo estas rutas (se puede repetir)")
    parser.add_argument("--png", type=Path)
    parser.add_argument("--html", type=Path)
    args = parser.parse_args()

    salida = json.load(open(args.salida))
    rutas = [r for r in salida["rutas"] if not args.ruta or r["_id"] in args.ruta]
    if args.png:
        args.png.mkdir(parents=True, exist_ok=True)
        vias = []
        for via in json.load(open(args.vias))["elements"]:
            if via.get("type") == "way" and "geometry" in via:
                vias.append({"tags": via.get("tags", {}), "puntos": [(p["lon"], p["lat"]) for p in via["geometry"]]})
        barrios = [(l["nombre"], tuple(l["ubicacion"]["coordinates"]))
                   for l in json.load(open(DATA_DIR / "lugares.json"))["lugares"]
                   if l.get("tipo") in ("Barrio", "Corregimiento", "Sector")]
        for ruta in rutas:
            destino = args.png / f"{ruta['_id']}.png"
            png_de_ruta(ruta, vias, barrios, destino)
            print(destino)
    if args.html:
        args.html.parent.mkdir(parents=True, exist_ok=True)
        html_de_todas({**salida, "rutas": rutas}, args.html)
        print(args.html)


if __name__ == "__main__":
    main()
