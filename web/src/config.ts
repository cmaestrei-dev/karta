/** Configuración de la app web. Todo lo que cambia entre entornos sale de variables VITE_*. */
const base = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || '/api/v1';

/** URL base de la API: por defecto el mismo origen (/api/v1), porque el backend sirve esta app. */
export const API_BASE_URL = base.replace(/\/+$/, '');

/** La política de tratamiento de datos en una página que cualquiera puede abrir. */
export const POLITICA_URL = `${API_BASE_URL}/legal/politica.html`;

/** Tiempo máximo de espera de una petición antes de darla por perdida (mala señal). */
export const TIMEOUT_MS = 15_000;
