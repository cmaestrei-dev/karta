# Fuentes originales

| Archivo | Qué es | Licencia |
|---|---|---|
| `paradero_transcaribe_2025.xlsx` | «Paraderos del Sistema Integrado de Transporte Masivo Transcaribe S.A.», Portal de Datos Abiertos de Cartagena (descargado el 25 de octubre de 2026) | CC BY: Transcaribe S.A. / Alcaldía de Cartagena |

`scripts/importar_paraderos.py` lo convierte en `../paraderos.json`.

Desde el 29 de noviembre de 2026, `../paraderos.json`, `../horarios.json` y las rutas de cada estación en `../transcaribe.json` salen del GTFS que Transcaribe entregó el 18 de noviembre de 2026 en respuesta a un derecho de petición, con `scripts/importar_gtfs.py` (ver `docs/fuentes-de-paraderos.md`). La licencia de reutilización sigue en trámite; el .zip original no se guarda aquí hasta que Transcaribe la aclare. El archivo de 2025 se queda como fuente de los nombres y del historial.
