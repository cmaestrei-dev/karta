import { describe, expect, it } from 'vitest';
import type { TipoReporte } from '../api/types';
import { cajaContiene, cajaParaPedir, distanciaM, enCobertura, parsePunto, validarCobertura } from './geo';
import {
  fraseDeEnvio,
  haceCuanto,
  horaColombia,
  iniciales,
  metros,
  minutos,
  quedaVisible,
  resumenDetalles,
  vigenciaEnPalabras,
} from './format';
import { etiquetaDeRiesgo, nivelDeRiesgo } from './risk';
import { colorDeRuta, tipoPorCodigo } from './rutas';

describe('cobertura (espejo de backend/src/domain/geo.py)', () => {
  it('acepta la ciudad y rechaza lo de fuera, incluidos los bordes exactos', () => {
    expect(enCobertura(10.4236, -75.5503)).toBe(true); // Centro histórico
    expect(enCobertura(10.3, -75.6)).toBe(true);
    expect(enCobertura(10.5, -75.4)).toBe(true);
    expect(enCobertura(10.2999, -75.5)).toBe(false);
    expect(enCobertura(10.4, -75.3999)).toBe(false);
    expect(validarCobertura(4.711, -74.072)).toMatch(/Cartagena de Indias/);
    expect(validarCobertura(Number.NaN, -75.5)).toBe('Elige un punto en el mapa.');
  });

  it('mide distancias en metros', () => {
    const bazurto = { lat: 10.413958, lon: -75.524358 };
    const espana = { lat: 10.408299, lon: -75.512938 };
    expect(distanciaM(bazurto, espana)).toBeGreaterThan(1300);
    expect(distanciaM(bazurto, espana)).toBeLessThan(1500);
    expect(distanciaM(bazurto, bazurto)).toBe(0);
  });

  it('amplía y redondea la caja visible para no pedir de más', () => {
    const visible = { lonMin: -75.55, latMin: 10.4, lonMax: -75.5, latMax: 10.44 };
    const pedida = cajaParaPedir(visible);
    expect(cajaContiene(pedida, visible)).toBe(true);
    expect(cajaContiene(visible, pedida)).toBe(false);
    expect(pedida.lonMin).toBeCloseTo(-75.558, 3);
  });

  it('parsePunto lee parámetros de la URL', () => {
    expect(parsePunto('10.4', '-75.5')).toEqual({ lat: 10.4, lon: -75.5 });
    expect(parsePunto('abc', '-75.5')).toBeNull();
    expect(parsePunto(null, '-75.5')).toBeNull();
  });
});

describe('formatos', () => {
  const ahora = Date.parse('2026-11-29T22:00:00Z');
  it('hace cuánto', () => {
    expect(haceCuanto('2026-11-29T21:59:40Z', ahora)).toBe('justo ahora');
    expect(haceCuanto('2026-11-29T21:55:00Z', ahora)).toBe('hace 5 min');
    expect(haceCuanto('2026-11-29T19:00:00Z', ahora)).toBe('hace 3 h');
    expect(haceCuanto('2026-11-28T21:00:00Z', ahora)).toBe('hace 1 día');
  });

  it('cuánto le queda visible', () => {
    expect(quedaVisible('2026-11-29T22:40:00Z', ahora)).toBe('Visible 40 min más');
    expect(quedaVisible('2026-11-30T00:30:00Z', ahora)).toBe('Visible 2 h 30 min más');
    expect(quedaVisible('2026-11-29T22:00:30Z', ahora)).toBe('Por vencer');
  });

  it('minutos, metros y vigencia', () => {
    expect(minutos(45)).toBe('45 min');
    expect(minutos(65)).toBe('1 h 5 min');
    expect(metros(660)).toBe('660 m');
    expect(metros(1234)).toBe('1,2 km');
    expect(vigenciaEnPalabras(30)).toBe('30 min');
    expect(vigenciaEnPalabras(60)).toBe('1 hora');
    expect(vigenciaEnPalabras(720)).toBe('12 horas');
    expect(vigenciaEnPalabras(90)).toBe('1 hora y 30 min');
  });

  it('la frase del botón de enviar y el resumen de respuestas', () => {
    const tipo: TipoReporte = {
      clave: 'bus_no_pasa',
      nombre: 'El bus no pasa',
      vigencia_min: 60,
      campos: [
        { clave: 'ruta', pregunta: '¿Qué ruta?', tipo: 'ruta', obligatorio: true, opciones: [] },
        { clave: 'espera', pregunta: '¿Hace cuánto?', tipo: 'opciones', obligatorio: false, opciones: [{ valor: '30', etiqueta: '30 min o más' }] },
      ],
    };
    expect(fraseDeEnvio(tipo, {})).toBe('el bus no pasa');
    expect(fraseDeEnvio(tipo, { ruta: 't103' })).toBe('el T103 no pasa');
    expect(fraseDeEnvio({ ...tipo, clave: 'trancon', nombre: 'Trancón' }, {})).toBe('trancón');
    expect(resumenDetalles(tipo, { ruta: 'T103', espera: '30' })).toBe('Ruta T103 · 30 min o más');
  });

  it('iniciales y hora de Colombia', () => {
    expect(iniciales('Ana P.')).toBe('AP');
    expect(iniciales('Viajero sin cuenta')).toBe('VS');
    expect(iniciales('')).toBe('?');
    expect(horaColombia('2026-11-29T22:15:00Z')).toBe('5:15 p. m.');
    expect(horaColombia('2026-11-29T05:05:00Z')).toBe('12:05 a. m.');
  });
});

describe('riesgo y rutas', () => {
  it('normaliza el nivel y nunca presenta lo desconocido como bajo', () => {
    expect(nivelDeRiesgo('CRÍTICO')).toBe('critico');
    expect(nivelDeRiesgo('Medio')).toBe('medio');
    expect(nivelDeRiesgo('')).toBe('sin_datos');
    expect(nivelDeRiesgo('raro')).toBe('sin_datos');
    expect(etiquetaDeRiesgo('ALTO', 3)).toBe('Riesgo alto · 3 reportes');
    expect(etiquetaDeRiesgo('BAJO', 0)).toBe('Riesgo bajo');
  });

  it('colores y tipos de ruta', () => {
    expect(colorDeRuta('troncal')).toBe('#0B6E6E');
    expect(colorDeRuta(null)).toBe('#4B5F70');
    expect(tipoPorCodigo('X104')).toBe('pretroncal');
    expect(tipoPorCodigo('A107')).toBe('alimentadora');
    expect(tipoPorCodigo('B25')).toBe('buseta');
    expect(colorDeRuta('buseta')).toBe('#8A5A00');
  });
});
