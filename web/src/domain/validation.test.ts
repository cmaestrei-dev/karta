import { describe, expect, it } from 'vitest';
import type { TipoReporte } from '../api/types';
import {
  consultaBuscable,
  detallesCambiaron,
  fuerzaPassword,
  limpiarDetalles,
  validarCampo,
  validarCorreo,
  validarLogin,
  validarLugar,
  validarPasswordNueva,
  validarRegistro,
  validarReporte,
} from './validation';

const BUS_NO_PASA: TipoReporte = {
  clave: 'bus_no_pasa',
  nombre: 'El bus no pasa',
  vigencia_min: 60,
  campos: [
    { clave: 'ruta', pregunta: '¿Qué ruta esperas?', tipo: 'ruta', obligatorio: true, opciones: [] },
    {
      clave: 'espera',
      pregunta: '¿Hace cuánto esperas?',
      tipo: 'opciones',
      obligatorio: false,
      opciones: [
        { valor: '10', etiqueta: '10 min' },
        { valor: '20', etiqueta: '20 min' },
        { valor: '30', etiqueta: '30 min o más' },
      ],
    },
  ],
};
const BAZURTO = { lat: 10.413958, lon: -75.524358 };

describe('correo y contraseña', () => {
  it('valida el formato del correo', () => {
    expect(validarCorreo('')).toBe('Escribe tu correo.');
    expect(validarCorreo('ana')).toMatch(/correo válido/);
    expect(validarCorreo('ana@correo')).toMatch(/correo válido/);
    expect(validarCorreo('ana @correo.com')).toMatch(/correo válido/);
    expect(validarCorreo('  ana.perez@udc.edu.co ')).toBeNull();
  });

  it('aplica las reglas del backend: 8 a 128 caracteres', () => {
    expect(validarPasswordNueva('')).toBe('Escribe una contraseña.');
    expect(validarPasswordNueva('1234567')).toBe('Usa al menos 8 caracteres.');
    expect(validarPasswordNueva('x'.repeat(129))).toBe('Usa máximo 128 caracteres.');
    expect(validarPasswordNueva('        ')).toMatch(/espacios/);
    expect(validarPasswordNueva('transcaribe')).toBeNull();
  });

  it('la fuerza es solo una ayuda visual', () => {
    expect(fuerzaPassword('corta')).toBe(0);
    expect(fuerzaPassword('transcaribe')).toBe(1);
    expect(fuerzaPassword('Transcaribe2026!')).toBe(3);
  });
});

describe('formularios de cuenta', () => {
  const base = {
    nombre: 'Ana Pérez',
    email: 'ana@correo.com',
    password: 'Bazurto2026',
    confirmacion: 'Bazurto2026',
    tipo_viajero: 'Residente' as const,
    acepta: true,
  };

  it('un registro completo no tiene errores', () => {
    expect(validarRegistro(base)).toEqual({});
  });

  it('marca cada campo con su error', () => {
    const e = validarRegistro({ nombre: ' ', email: 'x', password: 'abc', confirmacion: '', tipo_viajero: '', acepta: false });
    expect(Object.keys(e).sort()).toEqual(['acepta_terminos', 'email', 'nombre', 'password', 'tipo_viajero']);
  });

  it('pide que la confirmación coincida', () => {
    expect(validarRegistro({ ...base, confirmacion: 'otra-cosa' }).confirmacion).toBe('Las contraseñas no coinciden.');
  });

  it('el login solo exige correo válido y contraseña', () => {
    expect(validarLogin({ email: 'ana@correo.com', password: 'x' })).toEqual({});
    expect(validarLogin({ email: '', password: '' })).toEqual({
      email: 'Escribe tu correo.',
      password: 'Escribe tu contraseña.',
    });
  });
});

describe('lugares guardados', () => {
  it('pide nombre, punto dentro de Cartagena y respeta el máximo de 10', () => {
    expect(validarLugar({ nombre: 'Casa', icono: 'casa', latitud: BAZURTO.lat, longitud: BAZURTO.lon })).toEqual({});
    expect(validarLugar({ nombre: '', icono: 'casa', latitud: null, longitud: null })).toMatchObject({
      nombre: expect.any(String),
      ubicacion: expect.any(String),
    });
    expect(validarLugar({ nombre: 'Bogotá', icono: 'favorito', latitud: 4.6, longitud: -74.08 }).ubicacion).toMatch(
      /Cartagena/,
    );
    expect(validarLugar({ nombre: 'x'.repeat(41), icono: 'casa', latitud: 10.4, longitud: -75.5 }).nombre).toMatch(/40/);
    expect(validarLugar({ nombre: 'Casa', icono: 'casa', latitud: 10.4, longitud: -75.5 }, 10)._).toMatch(/10 lugares/);
    expect(validarLugar({ nombre: 'Casa', icono: 'casa', latitud: 10.4, longitud: -75.5 }, 10, true)._).toBeUndefined();
  });
});

describe('reportes', () => {
  it('exige las preguntas obligatorias y el punto', () => {
    const e = validarReporte(BUS_NO_PASA, {}, null);
    expect(e.ruta).toBe('Responde esta pregunta.');
    expect(e.ubicacion).toBe('Elige dónde está pasando.');
    expect(e.espera).toBeUndefined();
  });

  it('valida el código de ruta y, si se conoce la lista, que exista', () => {
    const ruta = BUS_NO_PASA.campos[0];
    expect(validarCampo(ruta, 't103')).toBeNull();
    expect(validarCampo(ruta, 'T1')).toMatch(/código de ruta/);
    expect(validarCampo(ruta, 'X999', new Set(['T103', 'X104']))).toBe('X999 no es una ruta de Transcaribe ni de buseta.');
    expect(validarCampo(ruta, 'T100E', new Set(['T100E']))).toBeNull();
  });

  it('solo acepta opciones del catálogo', () => {
    expect(validarReporte(BUS_NO_PASA, { ruta: 'T103', espera: '45' }, BAZURTO).espera).toBe('Elige una de las opciones.');
    expect(validarReporte(BUS_NO_PASA, { ruta: 'T103', espera: '20' }, BAZURTO)).toEqual({});
  });

  it('rechaza puntos fuera de Cartagena y datos que el tipo no lleva', () => {
    expect(validarReporte(BUS_NO_PASA, { ruta: 'T103' }, { lat: 11.0, lon: -74.8 }).ubicacion).toMatch(/Cartagena/);
    expect(validarReporte(BUS_NO_PASA, { ruta: 'T103', color: 'rojo' }, BAZURTO)._).toMatch(/color/);
  });

  it('limpia los detalles antes de enviarlos', () => {
    expect(limpiarDetalles(BUS_NO_PASA, { ruta: ' t103 ', espera: '', otro: 'x' })).toEqual({ ruta: 'T103' });
  });

  it('sabe si la edición cambió algo', () => {
    expect(detallesCambiaron({ ruta: 'T103' }, { ruta: 'T103' })).toBe(false);
    expect(detallesCambiaron({ ruta: 'T103' }, { ruta: 'T103', espera: '10' })).toBe(true);
  });
});

describe('buscador', () => {
  it('busca desde 2 caracteres y hasta 80', () => {
    expect(consultaBuscable('b')).toBe(false);
    expect(consultaBuscable(' bo ')).toBe(true);
    expect(consultaBuscable('x'.repeat(81))).toBe(false);
  });
});
