import { describe, expect, it } from 'vitest';
import type { Incident, IncidentDetail, RouteSuggestResponse, Usuario } from '../api/types';
import { avanceDeNivel } from '../domain/nivel';
import { decodeJwtPayload, jwtExpiry, tokenVigente } from '../session/jwt';
import { esRegistrada, haySesion, paraGuardar, sesionVacia, sessionReducer } from '../session/sessionReducer';
import { detalleInicial, detalleReducer, mapaInicial, mapaReducer, reportesVigentes } from './incidents';
import { lugaresInicial, lugaresReducer } from './lugares';
import {
  ahoraEnColombia,
  armarPeticion,
  clavePeticion,
  planInicial,
  planReducer,
  salidaAIso,
  validarPlan,
  type PlanState,
  type PuntoDeViaje,
} from './plan';
import { busquedaInicial, busquedaReducer, debeBuscar } from './search';

// ---------------------------------------------------------------- sesión

function jwt(payload: object): string {
  const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.firma`;
}

const usuario = (sin_cuenta: boolean): Usuario => ({
  id: 'u1',
  email: sin_cuenta ? null : 'ana@correo.com',
  nombre: sin_cuenta ? null : 'Ana Pérez',
  alias: sin_cuenta ? 'Viajero sin cuenta' : 'Ana P.',
  tipo_viajero: null,
  reputacion: 100,
  nivel: 1,
  sin_cuenta,
});

describe('JWT', () => {
  it('lee exp en milisegundos y tolera tokens raros', () => {
    const token = jwt({ sub: 'u1', exp: 1_900_000_000 });
    expect(decodeJwtPayload(token)?.sub).toBe('u1');
    expect(jwtExpiry(token)).toBe(1_900_000_000_000);
    expect(jwtExpiry('no-es-un-jwt')).toBeNull();
    expect(jwtExpiry(jwt({ sub: 'u1' }))).toBeNull();
  });

  it('da el token por vencido un minuto antes', () => {
    const ahora = 1_000_000;
    expect(tokenVigente(null, ahora)).toBe(true);
    expect(tokenVigente(ahora + 120_000, ahora)).toBe(true);
    expect(tokenVigente(ahora + 30_000, ahora)).toBe(false);
  });
});

describe('sessionReducer', () => {
  const token = jwt({ sub: 'u1', exp: 4_000_000_000 });

  it('entrar con la cuenta invisible y luego registrarse', () => {
    const anonima = sessionReducer(sesionVacia, { type: 'entro', token, usuario: usuario(true) });
    expect(anonima.cuenta).toBe('anonima');
    expect(anonima.exp).toBe(4_000_000_000_000);
    expect(haySesion(anonima)).toBe(true);
    expect(esRegistrada(anonima)).toBe(false);
    const registrada = sessionReducer(anonima, { type: 'entro', token, usuario: usuario(false) });
    expect(esRegistrada(registrada)).toBe(true);
    expect(paraGuardar(registrada)).toEqual({ token, exp: 4_000_000_000_000, cuenta: 'registrada' });
  });

  it('no restaura una sesión guardada que ya venció', () => {
    const vencida = sessionReducer(sesionVacia, {
      type: 'restaurada',
      sesion: { token, exp: 1_000, cuenta: 'registrada' },
      ahora: 2_000_000,
    });
    expect(vencida).toEqual(sesionVacia);
    const vigente = sessionReducer(sesionVacia, {
      type: 'restaurada',
      sesion: { token, exp: 4_000_000_000_000, cuenta: 'registrada' },
      ahora: 2_000_000,
    });
    expect(vigente.token).toBe(token);
  });

  it('al expirar limpia el token y avisa solo si había sesión', () => {
    const dentro = sessionReducer(sesionVacia, { type: 'entro', token, usuario: usuario(false) });
    const expirada = sessionReducer(dentro, { type: 'expiro' });
    expect(expirada.token).toBeNull();
    expect(expirada.usuario).toBeNull();
    expect(expirada.aviso).toBe('expirada');
    expect(sessionReducer(sesionVacia, { type: 'expiro' }).aviso).toBeNull();
    const anonima = sessionReducer(sesionVacia, { type: 'entro', token, usuario: usuario(true) });
    expect(sessionReducer(anonima, { type: 'expiro' }).aviso).toBeNull();
    expect(sessionReducer(dentro, { type: 'salio' }).aviso).toBe('salio');
  });

  it('el perfil no revive una sesión cerrada', () => {
    expect(sessionReducer(sesionVacia, { type: 'perfil', usuario: usuario(false) })).toBe(sesionVacia);
  });
});

// ---------------------------------------------------------------- plan de viaje

const BAZURTO: PuntoDeViaje = { lat: 10.413958, lon: -75.524358, nombre: 'Estación Bazurto', fuente: 'busqueda' };
const BOCAGRANDE: PuntoDeViaje = { lat: 10.4005, lon: -75.553, nombre: 'Bocagrande', fuente: 'mapa' };
const respuesta = (n: number): RouteSuggestResponse => ({
  opciones: Array.from({ length: n }, (_, i) => ({
    resumen: `Opción ${i}`,
    tiempo_total_min: 30 + i,
    distancia_caminata_m: 500,
    transbordos: 0,
    tramos: [],
    riesgo: { score: 0, nivel: 'BAJO', total_incidentes: 0 },
  })),
  criterio: 'rapida',
  salida: '2026-11-29T17:00:00-05:00',
  aviso: null,
  motivo_del_aviso: null,
  nota: '',
  fuente: '',
});

describe('planReducer', () => {
  const conPuntos: PlanState = planReducer(planReducer(planInicial, { type: 'origen', punto: BAZURTO }), {
    type: 'destino',
    punto: BOCAGRANDE,
  });

  it('elige la primera opción al llegar las rutas', () => {
    const clave = clavePeticion(conPuntos);
    const pidiendo = planReducer(conPuntos, { type: 'pidiendo', clave });
    expect(pidiendo.peticion.status).toBe('loading');
    const listo = planReducer(pidiendo, { type: 'llegaron', clave, data: respuesta(3) });
    expect(listo.peticion.status).toBe('success');
    expect(listo.elegida).toBe(0);
    expect(planReducer(listo, { type: 'elegir', indice: 2 }).elegida).toBe(2);
    expect(planReducer(listo, { type: 'elegir', indice: 7 }).elegida).toBe(0);
  });

  it('sin opciones (no opera a esa hora) no elige ninguna', () => {
    const clave = clavePeticion(conPuntos);
    const listo = planReducer(planReducer(conPuntos, { type: 'pidiendo', clave }), { type: 'llegaron', clave, data: respuesta(0) });
    expect(listo.elegida).toBeNull();
  });

  it('descarta una respuesta vieja después de cambiar el destino', () => {
    const clave = clavePeticion(conPuntos);
    const pidiendo = planReducer(conPuntos, { type: 'pidiendo', clave });
    const cambio = planReducer(pidiendo, { type: 'destino', punto: { ...BOCAGRANDE, lat: 10.42 } });
    expect(cambio.peticion.status).toBe('idle');
    expect(planReducer(cambio, { type: 'llegaron', clave, data: respuesta(2) })).toBe(cambio);
    expect(planReducer(cambio, { type: 'fallo', clave, error: 'x' })).toBe(cambio);
  });

  it('cambiar el criterio o la hora invalida las rutas; intercambiar invierte los puntos', () => {
    const clave = clavePeticion(conPuntos);
    const listo = planReducer(planReducer(conPuntos, { type: 'pidiendo', clave }), { type: 'llegaron', clave, data: respuesta(1) });
    expect(planReducer(listo, { type: 'criterio', criterio: 'segura' }).peticion.status).toBe('idle');
    expect(planReducer(listo, { type: 'criterio', criterio: 'rapida' })).toBe(listo);
    expect(planReducer(listo, { type: 'salida', salida: '2026-11-30T06:00' }).peticion.status).toBe('idle');
    const invertido = planReducer(listo, { type: 'intercambiar' });
    expect(invertido.origen).toBe(BOCAGRANDE);
    expect(invertido.destino).toBe(BAZURTO);
  });

  it('valida el plan antes de pedir rutas', () => {
    expect(validarPlan(planInicial)).toMatchObject({ origen: expect.any(String), destino: expect.any(String) });
    expect(validarPlan(conPuntos)).toEqual({});
    expect(validarPlan({ ...conPuntos, destino: { ...BAZURTO, lat: BAZURTO.lat + 0.0001 } }).destino).toMatch(/mismo lugar/);
    expect(validarPlan({ ...conPuntos, origen: { ...BAZURTO, lat: 4.6 } }).origen).toMatch(/Cartagena/);
    expect(validarPlan({ ...conPuntos, salida: '2026-02-30T08:00' }).salida).toBeDefined();
  });

  it('arma la petición con la hora de salida en zona de Colombia', () => {
    const p = armarPeticion({ ...conPuntos, criterio: 'segura', salida: '2026-11-30T06:15' });
    expect(p).toEqual({
      origen: { lat: 10.413958, lon: -75.524358, nombre: 'Estación Bazurto' },
      destino: { lat: 10.4005, lon: -75.553, nombre: 'Bocagrande' },
      criterio: 'segura',
      salida: '2026-11-30T06:15:00-05:00',
    });
    expect(armarPeticion(conPuntos).salida).toBeNull();
    expect(salidaAIso('mañana')).toBeNull();
    expect(ahoraEnColombia(Date.parse('2026-11-29T22:05:00Z'))).toBe('2026-11-29T17:05');
  });
});

// ---------------------------------------------------------------- reportes

const reporte = (id: string, extra: Partial<Incident> = {}): Incident => ({
  id,
  grupo: 'via',
  tipo: 'trancon',
  detalles: {},
  latitud: 10.41,
  longitud: -75.52,
  lugar: 'Bazurto',
  votos_si: 0,
  votos_no: 0,
  creado_en: '2026-11-29T21:00:00Z',
  expira_en: '2026-11-29T23:00:00Z',
  gracias: 0,
  ...extra,
});

const detalle = (extra: Partial<IncidentDetail> = {}): IncidentDetail => ({
  ...reporte('r1'),
  reportado_por_alias: 'Ana P.',
  nivel_autor: 2,
  es_mio: false,
  mi_voto: null,
  mis_gracias: false,
  ...extra,
});

describe('mapaReducer', () => {
  const caja = { lonMin: -75.6, latMin: 10.3, lonMax: -75.4, latMax: 10.5 };

  it('carga, agrega el reporte recién creado y quita el retirado', () => {
    const cargado = mapaReducer(mapaInicial, { type: 'cargados', caja, reportes: [reporte('a'), reporte('b')], ahora: 1 });
    expect(Object.keys(cargado.porId)).toEqual(['a', 'b']);
    const conNuevo = mapaReducer(cargado, { type: 'agregado', reporte: reporte('c') });
    expect(Object.keys(conNuevo.porId)).toHaveLength(3);
    const sinA = mapaReducer(conNuevo, { type: 'retirado', id: 'a' });
    expect(sinA.porId.a).toBeUndefined();
    expect(mapaReducer(sinA, { type: 'retirado', id: 'zzz' })).toBe(sinA);
  });

  it('con un error de red conserva lo que ya mostraba', () => {
    const cargado = mapaReducer(mapaInicial, { type: 'cargados', caja, reportes: [reporte('a')], ahora: 1 });
    const fallo = mapaReducer(cargado, { type: 'fallo', error: 'Sin conexión' });
    expect(fallo.status).toBe('error');
    expect(fallo.porId.a).toBeDefined();
  });

  it('ordena del más reciente al más viejo y oculta los vencidos', () => {
    const state = mapaReducer(mapaInicial, {
      type: 'cargados',
      caja,
      ahora: 1,
      reportes: [
        reporte('viejo', { creado_en: '2026-11-29T20:00:00Z' }),
        reporte('nuevo', { creado_en: '2026-11-29T21:30:00Z' }),
        reporte('vencido', { expira_en: '2026-11-29T21:50:00Z' }),
      ],
    });
    expect(reportesVigentes(state, Date.parse('2026-11-29T22:00:00Z')).map((r) => r.id)).toEqual(['nuevo', 'viejo']);
  });
});

describe('detalleReducer: voto y gracias optimistas', () => {
  const listo = detalleReducer(detalleInicial, { type: 'cargado', data: detalle({ votos_si: 2 }) });

  it('«Sigue ahí» suma al instante y el servidor lo confirma', () => {
    const votando = detalleReducer(listo, { type: 'votar', sigue: true });
    expect(votando.data?.votos_si).toBe(3);
    expect(votando.data?.mi_voto).toBe(true);
    expect(votando.enviando).toBe('voto');
    const ok = detalleReducer(votando, { type: 'voto_ok', incidente: reporte('r1', { votos_si: 3 }), retirado: false, sigue: true });
    expect(ok.enviando).toBeNull();
    expect(ok.data?.mi_voto).toBe(true);
    expect(ok.data?.reportado_por_alias).toBe('Ana P.');
  });

  it('si el servidor falla, vuelve a como estaba y muestra el error', () => {
    const votando = detalleReducer(listo, { type: 'votar', sigue: false });
    expect(votando.data?.votos_no).toBe(1);
    const revertido = detalleReducer(votando, { type: 'revertir', error: 'Demasiados intentos, intenta en 30 s.' });
    expect(revertido.data).toEqual(listo.data);
    expect(revertido.error).toMatch(/30 s/);
  });

  it('no deja votar dos veces, ni el propio reporte', () => {
    const votando = detalleReducer(listo, { type: 'votar', sigue: true });
    expect(detalleReducer(votando, { type: 'votar', sigue: true })).toBe(votando);
    const mio = detalleReducer(detalleInicial, { type: 'cargado', data: detalle({ es_mio: true }) });
    expect(detalleReducer(mio, { type: 'votar', sigue: true })).toBe(mio);
    expect(detalleReducer(mio, { type: 'agradecer' })).toBe(mio);
  });

  it('marca cuando el voto retiró el reporte', () => {
    const votando = detalleReducer(listo, { type: 'votar', sigue: false });
    expect(detalleReducer(votando, { type: 'voto_ok', incidente: reporte('r1'), retirado: true, sigue: false }).retirado).toBe(true);
  });

  it('una recarga a mitad del voto (sesión recién abierta) no borra el voto optimista', () => {
    const votando = detalleReducer(listo, { type: 'votar', sigue: true });
    const recargando = detalleReducer(votando, { type: 'cargando', id: 'r1' });
    expect(recargando.enviando).toBe('voto');
    const recargado = detalleReducer(recargando, { type: 'cargado', data: detalle({ votos_si: 2 }) });
    expect(recargado.data?.mi_voto).toBe(true);
    expect(recargado.data?.votos_si).toBe(3);
    const ok = detalleReducer(recargado, { type: 'voto_ok', incidente: reporte('r1', { votos_si: 3 }), retirado: false, sigue: true });
    expect(ok.data?.mi_voto).toBe(true);
  });

  it('abrir otro reporte empieza de cero', () => {
    expect(detalleReducer(listo, { type: 'cargando', id: 'otro' })).toEqual(detalleInicial);
  });

  it('«Gracias» optimista', () => {
    const dando = detalleReducer(listo, { type: 'agradecer' });
    expect(dando.data?.gracias).toBe(1);
    expect(dando.data?.mis_gracias).toBe(true);
    expect(detalleReducer(dando, { type: 'agradecer' })).toBe(dando);
  });
});

describe('busquedaReducer', () => {
  it('descarta resultados de un texto anterior', () => {
    let s = busquedaReducer(busquedaInicial, { type: 'escribio', texto: 'baz' });
    s = busquedaReducer(s, { type: 'buscando', consulta: 'baz' });
    s = busquedaReducer(s, { type: 'escribio', texto: 'bazurto' });
    s = busquedaReducer(s, { type: 'buscando', consulta: 'bazurto' });
    const viejo = busquedaReducer(s, { type: 'resultados', consulta: 'baz', resultados: [] });
    expect(viejo).toBe(s);
    const nuevo = busquedaReducer(s, {
      type: 'resultados',
      consulta: 'bazurto',
      resultados: [{ id: 'x', nombre: 'Estación Bazurto', tipo: 'Estación', latitud: 10.41, longitud: -75.52 }],
    });
    expect(nuevo.status).toBe('ready');
    expect(nuevo.resultados).toHaveLength(1);
  });

  it('un texto muy corto limpia los resultados y no busca', () => {
    const s = busquedaReducer({ ...busquedaInicial, texto: 'boca', consulta: 'boca', status: 'ready' }, { type: 'escribio', texto: 'b' });
    expect(s.status).toBe('idle');
    expect(debeBuscar(s, 'b')).toBe(false);
  });

  it('solo busca el texto estable y no repite la misma consulta', () => {
    const s = busquedaReducer(busquedaInicial, { type: 'escribio', texto: 'popa' });
    expect(debeBuscar(s, 'pop')).toBe(false);
    expect(debeBuscar(s, 'popa')).toBe(true);
    const buscando = busquedaReducer(s, { type: 'buscando', consulta: 'popa' });
    expect(debeBuscar(buscando, 'popa')).toBe(false);
  });
});

// ---------------------------------------------------------------- lugares guardados y nivel

describe('lugaresReducer: eliminar optimista', () => {
  const casa = { id: 'c', nombre: 'Casa', icono: 'casa' as const, latitud: 10.4, longitud: -75.5 };
  const u = { id: 'u', nombre: 'La U', icono: 'estudio' as const, latitud: 10.41, longitud: -75.51 };
  const listo = lugaresReducer(lugaresInicial, { type: 'cargados', lista: [casa, u] });

  it('quita al instante y confirma', () => {
    const quitando = lugaresReducer(listo, { type: 'quitando', id: 'c' });
    expect(quitando.lista).toEqual([u]);
    expect(lugaresReducer(quitando, { type: 'quitado', id: 'c' }).quitados).toEqual({});
  });

  it('si el servidor falla, lo devuelve a su posición', () => {
    const quitando = lugaresReducer(listo, { type: 'quitando', id: 'c' });
    expect(lugaresReducer(quitando, { type: 'devolver', id: 'c' }).lista).toEqual([casa, u]);
  });

  it('crear y renombrar', () => {
    const creado = lugaresReducer(listo, { type: 'creado', lugar: { ...casa, id: 'n', nombre: 'Trabajo' } });
    expect(creado.lista).toHaveLength(3);
    const renombrado = lugaresReducer(creado, { type: 'actualizado', lugar: { ...casa, nombre: 'Mi casa' } });
    expect(renombrado.lista[0].nombre).toBe('Mi casa');
    expect(lugaresReducer(renombrado, { type: 'sin_sesion' })).toEqual(lugaresInicial);
  });
});

describe('avanceDeNivel', () => {
  it('sigue los umbrales del backend', () => {
    expect(avanceDeNivel(100)).toEqual({ nivel: 1, siguiente: 150, progreso: 0 });
    expect(avanceDeNivel(125).progreso).toBeCloseTo(0.5);
    expect(avanceDeNivel(200)).toMatchObject({ nivel: 3, siguiente: 300 });
    expect(avanceDeNivel(500)).toEqual({ nivel: 5, siguiente: null, progreso: 1 });
    expect(avanceDeNivel(60)).toMatchObject({ nivel: 1, progreso: 0 });
  });
});
