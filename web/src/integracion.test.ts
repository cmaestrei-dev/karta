// @vitest-environment node
/**
 * Prueba de integración del cliente HTTP contra un backend real. No corre con `npm test`: solo si se da la URL.
 *
 *   VITE_INTEGRACION_API=http://localhost:8000/api/v1 npx vitest run src/integracion.test.ts
 *
 * Recorre los flujos principales con las mismas funciones que usa la app (api/karta.ts) y verifica que las
 * formas de los datos y el mapeo de errores (401, 403, 404, 409, 422, 429) coinciden con lo que espera la interfaz.
 */
import { describe, expect, it } from 'vitest';
import { createApiClient } from './api/client';
import { ApiError } from './api/errors';
import { createKartaApi } from './api/karta';
import type { GrupoReporte } from './api/types';
import { validarReporte } from './domain/validation';
import { nuevoSecreto } from './session/storage';
import { armarPeticion, planInicial } from './state/plan';

const BASE = import.meta.env.VITE_INTEGRACION_API as string | undefined;
const BAZURTO = { lat: 10.413958, lon: -75.524358 };

function cliente() {
  const sesion: { token: string | null; expiro: number } = { token: null, expiro: 0 };
  const api = createKartaApi(
    createApiClient({
      baseUrl: BASE ?? '',
      getToken: () => sesion.token,
      onUnauthorized: () => {
        sesion.expiro++;
      },
    }),
  );
  return { api, sesion };
}

async function falla(promesa: Promise<unknown>): Promise<ApiError> {
  try {
    await promesa;
  } catch (e) {
    if (e instanceof ApiError) return e;
    throw e;
  }
  throw new Error('Se esperaba un error');
}

describe.skipIf(!BASE)('integración con el backend', () => {
  const ana = cliente();
  const beto = cliente();
  let version = '';
  let catalogo: GrupoReporte[] = [];
  let reporteId = '';
  const correo = `web.${Date.now()}@karta-pruebas.com`;

  it('política y cuentas invisibles (con y sin aviso aceptado)', async () => {
    const p = await ana.api.politica();
    version = p.version;
    expect(version).toMatch(/^\d+\.\d+$/);
    const r = await ana.api.anonymous(nuevoSecreto(), version);
    expect(r.usuario.sin_cuenta).toBe(true);
    expect(r.usuario.autorizacion).toBe(version);
    ana.sesion.token = r.access_token;
    // Beto entra sin aceptar la política: sus acciones darán 403 «policy_required».
    const b = await beto.api.anonymous(nuevoSecreto(), null);
    beto.sesion.token = b.access_token;
  });

  it('catálogo de tipos con las preguntas que valida el cliente', async () => {
    catalogo = await ana.api.incidentTypes();
    expect(catalogo.map((g) => g.clave)).toEqual(['servicio', 'via', 'seguridad']);
    const trancon = catalogo[1].tipos.find((t) => t.clave === 'trancon')!;
    expect(validarReporte(trancon, { estado: 'lento' }, BAZURTO)).toEqual({});
    const busNoPasa = catalogo[0].tipos.find((t) => t.clave === 'bus_no_pasa')!;
    expect(validarReporte(busNoPasa, {}, BAZURTO).ruta).toBeDefined();
  });

  it('reportar, ver el detalle como autor y como otro viajero', async () => {
    const creado = await ana.api.createIncident({ tipo: 'trancon', detalles: { estado: 'lento' }, ...{ latitud: BAZURTO.lat, longitud: BAZURTO.lon } });
    reporteId = creado.id;
    expect(creado.grupo).toBe('via');
    const mio = await ana.api.incident(reporteId);
    expect(mio.es_mio).toBe(true);
    expect(mio.mi_voto).toBeNull();
    const ajeno = await beto.api.incident(reporteId);
    expect(ajeno.es_mio).toBe(false);
    const enElMapa = await ana.api.incidents({ lonMin: -75.6, latMin: 10.3, lonMax: -75.4, latMax: 10.5 });
    expect(enElMapa.some((r) => r.id === reporteId)).toBe(true);
  });

  it('el servidor rechaza lo que el cliente también rechaza (422)', async () => {
    const fuera = await falla(ana.api.createIncident({ tipo: 'trancon', detalles: {}, latitud: 4.71, longitud: -74.07 }));
    expect(fuera.kind).toBe('validation');
    expect(Object.values(fuera.fieldErrors)[0]).toMatch(/Cartagena/);
    const ruta = await falla(ana.api.createIncident({ tipo: 'bus_no_pasa', detalles: { ruta: 'X999' }, latitud: BAZURTO.lat, longitud: BAZURTO.lon }));
    expect(ruta.kind).toBe('validation');
    expect(ruta.message).toMatch(/X999/);
  });

  it('votar: el autor no puede (403); sin política se pide (403 policy_required); dos veces da 409', async () => {
    expect((await falla(ana.api.vote(reporteId, true))).kind).toBe('forbidden');
    const sinPolitica = await falla(beto.api.vote(reporteId, true));
    expect(sinPolitica.kind).toBe('policy_required');
    await beto.api.authorize(version);
    const voto = await beto.api.vote(reporteId, true);
    expect(voto.retirado).toBe(false);
    expect(voto.incidente.votos_si).toBe(1);
    expect((await falla(beto.api.vote(reporteId, false))).kind).toBe('conflict');
    const gracias = await beto.api.thanks(reporteId);
    expect(gracias.gracias).toBe(1);
  });

  it('editar (PATCH) y retirar (DELETE) el propio reporte', async () => {
    const editado = await ana.api.updateIncident(reporteId, { estado: 'detenido' });
    expect(editado.detalles).toEqual({ estado: 'detenido' });
    expect((await falla(beto.api.updateIncident(reporteId, { estado: 'lento' }))).kind).toBe('forbidden');
    expect((await falla(beto.api.deleteIncident(reporteId))).kind).toBe('forbidden');
    await ana.api.deleteIncident(reporteId);
    expect((await falla(ana.api.incident(reporteId))).kind).toBe('not_found');
  });

  it('buscar lugares, estaciones, troncal y rutas sugeridas', async () => {
    const lugares = await ana.api.searchPlaces('bazurto');
    expect(lugares[0].nombre).toMatch(/Bazurto/);
    const punto = await ana.api.reverse(10.42, -75.54);
    expect(punto.nombre).toBeTruthy();
    const estaciones = await ana.api.nearbyStops(10.410151, -75.512, 5000, 20);
    expect(estaciones.length).toBeGreaterThanOrEqual(17);
    const troncal = await ana.api.routes('troncal');
    expect(troncal.every((r) => r.geometria.type === 'LineString')).toBe(true);
    const plan = {
      ...planInicial,
      origen: { lat: 10.3955, lon: -75.4766, nombre: 'Portal', fuente: 'busqueda' as const },
      destino: { lat: 10.4005, lon: -75.553, nombre: 'Bocagrande', fuente: 'mapa' as const },
    };
    const rutas = await ana.api.suggest(armarPeticion({ ...plan, salida: '2026-12-01T08:00' }));
    expect(rutas.opciones.length).toBeGreaterThan(0);
    const bus = rutas.opciones[0].tramos.find((t) => t.modo === 'bus')!;
    expect(bus.ruta).toMatch(/^[ATXC]\d{3}E?$/);
    expect(bus.geometria.coordinates.length).toBeGreaterThan(1);
    const madrugada = await ana.api.suggest(armarPeticion({ ...plan, salida: '2026-12-01T02:30' }));
    expect(madrugada.opciones).toHaveLength(0);
    expect(madrugada.motivo_del_aviso).toBe('horario');
  });

  it('registrarse desde la cuenta invisible, 409 con el mismo correo, 422 por campo', async () => {
    const r = await ana.api.register({ email: correo, password: 'Bazurto2026', nombre: 'Ana Pérez', tipo_viajero: 'Residente', acepta_terminos: true });
    expect(r.usuario.sin_cuenta).toBe(false);
    expect(r.usuario.alias).toBe('Ana P.');
    ana.sesion.token = r.access_token;
    const repetido = await falla(beto.api.register({ email: correo, password: 'Bazurto2026', nombre: 'Otra', tipo_viajero: 'Turista', acepta_terminos: true }));
    expect(repetido.kind).toBe('conflict');
    const malo = await falla(
      beto.api.register({ email: 'malo', password: '123', nombre: '', tipo_viajero: 'X' as 'Turista', acepta_terminos: false as true }),
    );
    expect(Object.keys(malo.fieldErrors).sort()).toEqual(['acepta_terminos', 'email', 'nombre', 'password', 'tipo_viajero']);
  });

  it('lugares guardados: crear, listar, renombrar, eliminar; fuera de Cartagena da 422', async () => {
    const casa = await ana.api.createPlace({ nombre: 'Casa', icono: 'casa', latitud: BAZURTO.lat, longitud: BAZURTO.lon });
    expect((await ana.api.savedPlaces()).map((l) => l.id)).toContain(casa.id);
    const renombrado = await ana.api.updatePlace(casa.id, { nombre: 'Mi casa' });
    expect(renombrado.nombre).toBe('Mi casa');
    expect((await falla(ana.api.createPlace({ nombre: 'Bogotá', icono: 'favorito', latitud: 4.71, longitud: -74.07 }))).kind).toBe('validation');
    await ana.api.deletePlace(casa.id);
    expect((await falla(ana.api.deletePlace(casa.id))).kind).toBe('not_found');
  });

  it('entrar, perfil y sesión inválida (401 limpia la sesión)', async () => {
    const malo = await falla(beto.api.login({ email: correo, password: 'no-es' }));
    expect(malo.kind).toBe('unauthorized');
    expect(malo.message).toBe('Correo o contraseña incorrectos.');
    const ok = await beto.api.login({ email: correo, password: 'Bazurto2026' });
    beto.sesion.token = ok.access_token;
    expect((await beto.api.me()).email).toBe(correo);
    beto.sesion.token = 'token.que.no.sirve';
    expect((await falla(beto.api.me())).kind).toBe('unauthorized');
    expect(beto.sesion.expiro).toBe(1);
  });

  it('429 con Retry-After después de muchos intentos de entrar', async () => {
    let ultimo: ApiError | null = null;
    for (let i = 0; i < 15 && ultimo?.kind !== 'rate_limited'; i++) {
      ultimo = await falla(beto.api.login({ email: correo, password: `mala-${i}` }));
    }
    expect(ultimo?.kind).toBe('rate_limited');
    expect(ultimo?.retryAfter).toBeGreaterThan(0);
    expect(ultimo?.message).toMatch(/^Demasiados intentos, intenta en \d+ (s|min)\.$/);
  });
});
