import { describe, expect, it, vi } from 'vitest';
import { buildUrl, createApiClient } from './client';
import { ApiError } from './errors';
import { createKartaApi } from './karta';

function respuesta(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function cliente(token: string | null, fetchImpl: typeof fetch, onUnauthorized = vi.fn()) {
  return { client: createApiClient({ baseUrl: '/api/v1', getToken: () => token, onUnauthorized, fetchImpl }), onUnauthorized };
}

describe('buildUrl', () => {
  it('omite parámetros vacíos y codifica los demás', () => {
    expect(buildUrl('/api/v1', '/places/search', { q: 'el prado', limite: 8, x: undefined, y: null, z: '' })).toBe(
      '/api/v1/places/search?q=el+prado&limite=8',
    );
    expect(buildUrl('https://api.karta.app/api/v1', 'incidents/')).toBe('https://api.karta.app/api/v1/incidents/');
  });
});

describe('createApiClient', () => {
  it('añade el token Bearer solo cuando la ruta lo pide', async () => {
    const fetchImpl = vi.fn(async () => respuesta(200, { ok: true }));
    const { client } = cliente('abc.def.ghi', fetchImpl as unknown as typeof fetch);
    await client.request('/users/me', { auth: 'required' });
    await client.request('/incidents/types');
    const conToken = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>;
    const sinToken = (fetchImpl.mock.calls[1] as unknown as [string, RequestInit])[1].headers as Record<string, string>;
    expect(conToken.Authorization).toBe('Bearer abc.def.ghi');
    expect(sinToken.Authorization).toBeUndefined();
  });

  it('manda el cuerpo en JSON con su Content-Type', async () => {
    const fetchImpl = vi.fn(async () => respuesta(201, { id: '1' }));
    const { client } = cliente(null, fetchImpl as unknown as typeof fetch);
    const r = await client.request<{ id: string }>('/x', { method: 'POST', body: { sigue: true } });
    expect(r.id).toBe('1');
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.body).toBe('{"sigue":true}');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('204 devuelve undefined (DELETE)', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    const { client } = cliente('t', fetchImpl as unknown as typeof fetch);
    await expect(client.request('/incidents/1', { method: 'DELETE', auth: 'required' })).resolves.toBeUndefined();
  });

  it('sin token, una ruta que lo exige falla sin llamar al servidor', async () => {
    const fetchImpl = vi.fn();
    const { client } = cliente(null, fetchImpl as unknown as typeof fetch);
    await expect(client.request('/users/me', { auth: 'required' })).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('un 401 con token avisa a la sesión (expiró); un 401 de login no', async () => {
    const fetchImpl = vi.fn(async () => respuesta(401, { detail: 'Sesión inválida o expirada.' }));
    const conToken = cliente('t', fetchImpl as unknown as typeof fetch);
    await expect(conToken.client.request('/users/me', { auth: 'required' })).rejects.toBeInstanceOf(ApiError);
    expect(conToken.onUnauthorized).toHaveBeenCalledTimes(1);

    const login = cliente(null, fetchImpl as unknown as typeof fetch);
    await expect(login.client.request('/auth/login', { method: 'POST', body: {} })).rejects.toMatchObject({
      kind: 'unauthorized',
    });
    expect(login.onUnauthorized).not.toHaveBeenCalled();
  });

  it('un 429 trae los segundos de Retry-After', async () => {
    const fetchImpl = vi.fn(async () => respuesta(429, { detail: 'x' }, { 'Retry-After': '30' }));
    const { client } = cliente('t', fetchImpl as unknown as typeof fetch);
    await expect(client.request('/incidents/', { method: 'POST', auth: 'required', body: {} })).rejects.toMatchObject({
      kind: 'rate_limited',
      retryAfter: 30,
      message: 'Demasiados intentos, intenta en 30 s.',
    });
  });

  it('un fallo de red se convierte en un error con mensaje claro', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const { client } = cliente(null, fetchImpl as unknown as typeof fetch);
    await expect(client.request('/incidents/')).rejects.toMatchObject({ kind: 'network' });
  });

  it('una petición cancelada por la pantalla se propaga como cancelación, no como error de red', async () => {
    const fetchImpl = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    const { client } = cliente(null, fetchImpl as unknown as typeof fetch);
    const controller = new AbortController();
    const promesa = client.request('/places/search', { signal: controller.signal });
    controller.abort();
    await expect(promesa).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('se agota el tiempo con mala señal', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    const client = createApiClient({ baseUrl: '', getToken: () => null, fetchImpl: fetchImpl as unknown as typeof fetch, timeoutMs: 1000 });
    const promesa = client.request('/lento');
    vi.advanceTimersByTime(1001);
    await expect(promesa).rejects.toMatchObject({ kind: 'network', message: expect.stringMatching(/muy lenta/) });
    vi.useRealTimers();
  });
});

describe('createKartaApi', () => {
  it('arma las rutas y cuerpos de los endpoints nuevos de edición y retiro', async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'DELETE' ? new Response(null, { status: 204 }) : respuesta(200, { id: 'abc' }),
    );
    const api = createKartaApi(
      createApiClient({ baseUrl: '/api/v1', getToken: () => 't', fetchImpl: fetchImpl as unknown as typeof fetch }),
    );
    await api.updateIncident('abc', { ruta: 'T103' });
    await api.deleteIncident('abc');
    await api.incidents({ lonMin: -75.6, latMin: 10.3, lonMax: -75.4, latMax: 10.5 });
    const [patchUrl, patch] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(patchUrl).toBe('/api/v1/incidents/abc');
    expect(patch.method).toBe('PATCH');
    expect(patch.body).toBe('{"detalles":{"ruta":"T103"}}');
    expect((fetchImpl.mock.calls[1] as unknown as [string, RequestInit])[1].method).toBe('DELETE');
    expect((fetchImpl.mock.calls[2] as unknown as [string])[0]).toBe(
      '/api/v1/incidents/?lon_min=-75.6&lat_min=10.3&lon_max=-75.4&lat_max=10.5',
    );
  });
});
