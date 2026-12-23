/**
 * Tipos de los datos que intercambia la API (espejo de backend/src/domain/schemas/*.py).
 * Los nombres de campo son los del backend, en español, para que el contrato se lea igual en los dos lados.
 */

export type TipoViajero = 'Residente' | 'Turista';
export type IconoLugar = 'casa' | 'trabajo' | 'estudio' | 'favorito';
export type Criterio = 'rapida' | 'segura' | 'sin_transbordo';
export type GrupoClave = 'servicio' | 'via' | 'seguridad';

export interface Impacto {
  reportes: number;
  confirmaciones: number;
  gracias: number;
  paraderos: number;
  vistas: number;
}

export interface Insignia {
  clave: string;
  nombre: string;
  descripcion: string;
}

export interface Avance {
  insignia: Insignia;
  llevas: number;
  meta: number;
  unidad: string;
}

export interface Usuario {
  id: string;
  email: string | null;
  nombre: string | null;
  alias: string;
  tipo_viajero: TipoViajero | null;
  reputacion: number;
  nivel: number;
  sin_cuenta: boolean;
  impacto?: Impacto;
  marco?: string | null;
  insignias?: Insignia[];
  siguiente_insignia?: Avance | null;
  autorizacion?: string | null;
  politica_vigente?: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  usuario: Usuario;
}

export interface RegisterRequest {
  email: string;
  password: string;
  nombre: string;
  tipo_viajero: TipoViajero;
  acepta_terminos: true;
}

export interface LoginRequest {
  email: string;
  password: string;
  politica?: string;
}

export interface Politica {
  version: string;
  vigente_desde: string;
  correo: string;
  texto: string;
}

export interface Opcion {
  valor: string;
  etiqueta: string;
}

export interface Campo {
  clave: string;
  pregunta: string;
  tipo: 'opciones' | 'ruta' | string;
  obligatorio: boolean;
  opciones: Opcion[];
}

export interface TipoReporte {
  clave: string;
  nombre: string;
  vigencia_min: number;
  campos: Campo[];
}

export interface GrupoReporte {
  clave: GrupoClave | string;
  nombre: string;
  tipos: TipoReporte[];
}

export interface Incident {
  id: string;
  grupo: GrupoClave | string;
  tipo: string;
  detalles: Record<string, string>;
  latitud: number;
  longitud: number;
  lugar: string | null;
  votos_si: number;
  votos_no: number;
  creado_en: string;
  expira_en: string;
  por_confirmar?: boolean;
  gracias?: number;
}

export interface IncidentDetail extends Incident {
  reportado_por_alias: string;
  nivel_autor: number;
  marco_autor?: string | null;
  es_mio: boolean;
  mi_voto: boolean | null;
  mis_gracias: boolean;
}

export interface IncidentCreate {
  tipo: string;
  detalles: Record<string, string>;
  latitud: number;
  longitud: number;
}

export interface VoteResponse {
  incidente: Incident;
  retirado: boolean;
}

export interface Place {
  id: string | null;
  nombre: string;
  tipo: string;
  latitud: number;
  longitud: number;
  detalle?: string | null;
}

export interface SavedPlace {
  id: string;
  nombre: string;
  icono: IconoLugar;
  latitud: number;
  longitud: number;
}

export interface SavedPlaceInput {
  nombre: string;
  icono: IconoLugar;
  latitud: number;
  longitud: number;
}

export interface Stop {
  id: string;
  nombre: string;
  latitud: number;
  longitud: number;
  rutas: string[];
  distancia_m: number;
  caminata_m: number;
  caminata_min: number;
}

export interface NearbyRoute {
  ruta: string;
  nombre: string;
  tipo: string;
  paradero: string;
  latitud: number;
  longitud: number;
  distancia_m: number;
  caminata_m: number;
  caminata_min: number;
}

export interface LineString {
  type: 'LineString';
  coordinates: [number, number][];
}

export interface RouteGeometry {
  codigo: string;
  nombre: string;
  tipo: string;
  geometria: LineString;
}

export interface Coordenada {
  lat: number;
  lon: number;
  nombre?: string | null;
}

export interface RouteSuggestRequest {
  origen: Coordenada;
  destino: Coordenada;
  criterio: Criterio;
  salida?: string | null;
  caminata_maxima_m?: number | null;
}

export interface Parada {
  nombre: string;
  latitud: number;
  longitud: number;
}

export interface Vagon {
  letra: string;
  hacia: string;
  latitud: number;
  longitud: number;
}

export interface Tramo {
  modo: 'caminata' | 'bus';
  desde: string;
  hasta: string;
  distancia_m: number;
  duracion_min: number;
  espera_min: number;
  ruta: string | null;
  nombre_ruta: string | null;
  tipo_ruta: string | null;
  paradas: Parada[];
  alternativas: string[];
  modulo: string | null;
  hacia: string | null;
  advertencia: string | null;
  /** En una buseta: el pasaje en pesos (aparte de Transcaribe) y de qué acto sale su recorrido. */
  pasaje?: number | null;
  aviso_buseta?: string | null;
  lado_del_modulo: string | null;
  lado_segun: number;
  vagones: Vagon[];
  indicacion: string | null;
  geometria: LineString;
}

export interface Riesgo {
  score: number;
  nivel: string;
  total_incidentes: number;
}

export interface RouteOption {
  resumen: string;
  tiempo_total_min: number;
  distancia_caminata_m: number;
  transbordos: number;
  tramos: Tramo[];
  riesgo: Riesgo;
}

export interface RouteSuggestResponse {
  opciones: RouteOption[];
  criterio: Criterio;
  salida: string;
  aviso: string | null;
  motivo_del_aviso: 'horario' | 'caminata' | 'caminata_larga' | null;
  nota: string;
  fuente: string;
}

/** Caja visible del mapa: oeste, sur, este, norte. */
export interface BBox {
  lonMin: number;
  latMin: number;
  lonMax: number;
  latMax: number;
}
