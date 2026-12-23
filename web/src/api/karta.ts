/**
 * Las llamadas de la app a la API, una función tipada por endpoint (contrato en backend/src/infrastructure/routers).
 * Las pantallas nunca escriben URLs: usan `api.<acción>()`.
 */
import { API_BASE_URL, TIMEOUT_MS } from '../config';
import { createApiClient, type ApiClient } from './client';
import type {
  BBox,
  GrupoReporte,
  Incident,
  IncidentCreate,
  IncidentDetail,
  LoginRequest,
  NearbyRoute,
  Place,
  Politica,
  RegisterRequest,
  RouteGeometry,
  RouteSuggestRequest,
  RouteSuggestResponse,
  SavedPlace,
  SavedPlaceInput,
  Stop,
  TokenResponse,
  Usuario,
  VoteResponse,
} from './types';

export function createKartaApi(client: ApiClient) {
  const { request } = client;
  return {
    // --- Legal y sesión
    politica: () => request<Politica>('/legal/politica'),
    anonymous: (secreto: string, politica?: string | null) =>
      request<TokenResponse>('/auth/anonymous', { method: 'POST', body: { secreto, politica: politica ?? null } }),
    /** Con la sesión invisible abierta, el registro le pone correo a esa misma cuenta (conserva reputación y lugares). */
    register: (datos: RegisterRequest) =>
      request<TokenResponse>('/auth/register', { method: 'POST', body: datos, auth: 'optional' }),
    login: (datos: LoginRequest) => request<TokenResponse>('/auth/login', { method: 'POST', body: datos }),
    me: () => request<Usuario>('/users/me', { auth: 'required' }),
    authorize: (version: string) =>
      request<void>('/users/me/autorizacion', { method: 'POST', body: { version }, auth: 'required' }),
    deleteAccount: () => request<void>('/users/me', { method: 'DELETE', auth: 'required' }),

    // --- Reportes de la comunidad
    incidentTypes: () => request<GrupoReporte[]>('/incidents/types'),
    incidents: (bbox: BBox | null, signal?: AbortSignal) =>
      request<Incident[]>('/incidents/', {
        query: bbox
          ? { lon_min: bbox.lonMin, lat_min: bbox.latMin, lon_max: bbox.lonMax, lat_max: bbox.latMax }
          : undefined,
        signal,
      }),
    incident: (id: string, signal?: AbortSignal) =>
      request<IncidentDetail>(`/incidents/${encodeURIComponent(id)}`, { auth: 'optional', signal }),
    createIncident: (datos: IncidentCreate) =>
      request<Incident>('/incidents/', { method: 'POST', body: datos, auth: 'required' }),
    updateIncident: (id: string, detalles: Record<string, string>) =>
      request<Incident>(`/incidents/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { detalles },
        auth: 'required',
      }),
    deleteIncident: (id: string) =>
      request<void>(`/incidents/${encodeURIComponent(id)}`, { method: 'DELETE', auth: 'required' }),
    vote: (id: string, sigue: boolean) =>
      request<VoteResponse>(`/incidents/${encodeURIComponent(id)}/votes`, {
        method: 'POST',
        body: { sigue },
        auth: 'required',
      }),
    thanks: (id: string) =>
      request<Incident>(`/incidents/${encodeURIComponent(id)}/thanks`, { method: 'POST', auth: 'required' }),

    // --- Lugares
    searchPlaces: (q: string, signal?: AbortSignal, limite = 8) =>
      request<Place[]>('/places/search', { query: { q, limite }, signal }),
    reverse: (lat: number, lon: number, signal?: AbortSignal) =>
      request<Place>('/places/reverse', { query: { lat, lon }, signal }),
    savedPlaces: () => request<SavedPlace[]>('/users/me/places', { auth: 'required' }),
    createPlace: (datos: SavedPlaceInput) =>
      request<SavedPlace>('/users/me/places', { method: 'POST', body: datos, auth: 'required' }),
    updatePlace: (id: string, cambios: Partial<SavedPlaceInput>) =>
      request<SavedPlace>(`/users/me/places/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: cambios,
        auth: 'required',
      }),
    deletePlace: (id: string) =>
      request<void>(`/users/me/places/${encodeURIComponent(id)}`, { method: 'DELETE', auth: 'required' }),

    // --- Transcaribe
    nearbyStops: (lat: number, lon: number, radio_m = 1500, limite = 5, signal?: AbortSignal) =>
      request<Stop[]>('/stops/nearby', { query: { lat, lon, radio_m, limite }, signal }),
    nearbyRoutes: (lat: number, lon: number, radio_m = 500, limite = 8, signal?: AbortSignal) =>
      request<NearbyRoute[]>('/routes/nearby', { query: { lat, lon, radio_m, limite }, signal }),
    routes: (tipo?: 'troncal' | 'pretroncal' | 'alimentadora' | 'complementaria' | 'buseta') =>
      request<RouteGeometry[]>('/routes/', { query: { tipo } }),
    suggest: (datos: RouteSuggestRequest, signal?: AbortSignal) =>
      request<RouteSuggestResponse>('/routes/suggest', { method: 'POST', body: datos, signal }),
  };
}

export type KartaApi = ReturnType<typeof createKartaApi>;

/**
 * La sesión (SessionProvider) conecta aquí cómo leer el token y qué hacer cuando expira; así el cliente es un
 * módulo simple que cualquier pantalla importa, sin depender de React.
 */
const auth: { getToken: () => string | null; onUnauthorized: () => void } = {
  getToken: () => null,
  onUnauthorized: () => {},
};

export function connectSession(getToken: () => string | null, onUnauthorized: () => void): void {
  auth.getToken = getToken;
  auth.onUnauthorized = onUnauthorized;
}

export const api = createKartaApi(
  createApiClient({
    baseUrl: API_BASE_URL,
    timeoutMs: TIMEOUT_MS,
    getToken: () => auth.getToken(),
    onUnauthorized: () => auth.onUnauthorized(),
  }),
);
