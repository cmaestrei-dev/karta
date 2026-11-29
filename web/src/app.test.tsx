/**
 * Prueba de humo de la app completa en jsdom: monta el enrutador con todos los proveedores (el mapa WebGL se
 * reemplaza por uno falso y la API por respuestas fijas) y recorre las pantallas principales, comprobando que
 * se pintan y que las validaciones del cliente se ven en el formulario.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('maplibre-gl', () => {
  class FakeMap {
    private handlers: Record<string, ((...a: unknown[]) => void)[]> = {};
    touchZoomRotate = { disableRotation: () => {} };
    keyboard = { disableRotation: () => {} };
    private sources = new Set<string>();
    private layers = new Set<string>();
    constructor() {
      setTimeout(() => {
        this.emit('style.load');
        this.emit('load');
      }, 0);
    }
    on(evento: string, a: unknown, b?: unknown) {
      const fn = (typeof a === 'function' ? a : b) as (...x: unknown[]) => void;
      (this.handlers[evento] ??= []).push(fn);
      return this;
    }
    emit(evento: string) {
      (this.handlers[evento] ?? []).forEach((fn) => fn());
    }
    getBounds() {
      return { getWest: () => -75.6, getSouth: () => 10.3, getEast: () => -75.4, getNorth: () => 10.5 };
    }
    getSource(id: string) {
      return this.sources.has(id) ? { setData: () => Promise.resolve() } : undefined;
    }
    addSource(id: string) {
      this.sources.add(id);
    }
    getLayer(id: string) {
      return this.layers.has(id) ? {} : undefined;
    }
    addLayer(spec: { id: string }) {
      this.layers.add(spec.id);
    }
    setPaintProperty() {}
    setStyle() {}
    fitBounds() {}
    easeTo() {}
    getZoom() {
      return 12;
    }
    getCenter() {
      return { lat: 10.41, lng: -75.52 };
    }
    getCanvas() {
      return document.createElement('canvas');
    }
    queryRenderedFeatures() {
      return [];
    }
    remove() {}
  }
  class Marker {
    private el: HTMLElement;
    constructor(o: { element: HTMLElement }) {
      this.el = o.element;
    }
    setLngLat() {
      return this;
    }
    addTo() {
      document.body.appendChild(this.el);
      return this;
    }
    remove() {
      this.el.remove();
    }
    getElement() {
      return this.el;
    }
  }
  return { Map: FakeMap, Marker, setWorkerUrl: () => {} };
});

const CATALOGO = [
  {
    clave: 'servicio',
    nombre: 'El servicio',
    tipos: [
      {
        clave: 'bus_no_pasa',
        nombre: 'El bus no pasa',
        vigencia_min: 60,
        campos: [{ clave: 'ruta', pregunta: '¿Qué ruta esperas?', tipo: 'ruta', obligatorio: true, opciones: [] }],
      },
    ],
  },
  {
    clave: 'via',
    nombre: 'La vía',
    tipos: [
      {
        clave: 'trancon',
        nombre: 'Trancón',
        vigencia_min: 60,
        campos: [
          {
            clave: 'estado',
            pregunta: '¿Cómo está el tráfico?',
            tipo: 'opciones',
            obligatorio: false,
            opciones: [
              { valor: 'lento', etiqueta: 'Lento' },
              { valor: 'detenido', etiqueta: 'Detenido' },
            ],
          },
        ],
      },
    ],
  },
];

const REPORTE = {
  id: 'r1',
  grupo: 'via',
  tipo: 'trancon',
  detalles: { estado: 'lento' },
  latitud: 10.414,
  longitud: -75.524,
  lugar: 'Bazurto',
  votos_si: 2,
  votos_no: 0,
  creado_en: new Date(Date.now() - 10 * 60_000).toISOString(),
  expira_en: new Date(Date.now() + 50 * 60_000).toISOString(),
  gracias: 0,
};

function responder(url: string): unknown {
  if (url.includes('/incidents/types')) return CATALOGO;
  if (url.includes('/incidents/r1')) return { ...REPORTE, reportado_por_alias: 'Ana P.', nivel_autor: 2, es_mio: false, mi_voto: null, mis_gracias: false };
  if (url.includes('/incidents/')) return [REPORTE];
  if (url.includes('/stops/nearby') || url.includes('/routes/nearby') || url.includes('/routes/')) return [];
  if (url.includes('/places/search')) return [{ id: 'p1', nombre: 'Estación Bazurto', tipo: 'Estación Transcaribe', latitud: 10.414, longitud: -75.524 }];
  return {};
}

beforeAll(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(JSON.stringify(responder(url)), { status: 200, headers: { 'Content-Type': 'application/json' } })),
  );
});
afterAll(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function ir(hash: string) {
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

describe('la app completa', () => {
  it('pinta el inicio con los reportes del área y recorre las pantallas principales', async () => {
    window.location.hash = '#/';
    const { App } = await import('./App');
    render(<App />);

    expect(await screen.findByRole('button', { name: /¿A dónde vas\?/ })).toBeTruthy();
    // El reporte del área aparece en el panel (lista accesible) y como pin en el mapa.
    expect(await screen.findByText('Lento')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Trancón en Bazurto, 2 confirmaciones/ })).toBeTruthy();
    expect(screen.getByText('1 reporte en el mapa')).toBeTruthy();

    // Detalle de un reporte ajeno: la pregunta de la comunidad.
    await ir('#/reportes/r1');
    expect(await screen.findByRole('heading', { name: '¿Sigue ahí?' })).toBeTruthy();
    expect(screen.getByText(/Ana P\./)).toBeTruthy();

    // Buscar un destino.
    await ir('#/buscar?para=destino');
    expect(await screen.findByRole('heading', { name: '¿A dónde vas?' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Buscar un lugar de Cartagena'), { target: { value: 'bazurto' } });
    expect(await screen.findByText('Estación Bazurto', {}, { timeout: 2000 })).toBeTruthy();

    // Rutas sin origen: pide el punto de partida.
    await ir('#/rutas');
    expect(await screen.findByRole('heading', { name: 'Rutas sugeridas' })).toBeTruthy();
    expect(screen.getByText(/Elige de dónde sales/)).toBeTruthy();
  });

  it('reportar: elige el tipo y valida la ubicación antes de enviar', async () => {
    await ir('#/reportar');
    expect(await screen.findByRole('heading', { name: '¿Qué está pasando?' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Trancón' }));
    expect(await screen.findByText('¿Cómo está el tráfico?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reportar: trancón' }));
    expect(await screen.findAllByText('Elige dónde está pasando.')).not.toHaveLength(0);
  });

  it('crear cuenta: muestra el error de cada campo sin llamar al servidor', async () => {
    const llamadas = (fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
    await ir('#/cuenta/registro');
    const form = (await screen.findByRole('heading', { name: 'Crear cuenta' })).closest('form')!;
    fireEvent.change(within(form).getByLabelText('Correo'), { target: { value: 'ana@correo' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Crear cuenta' }));
    expect(await within(form).findByText('Escribe tu nombre.')).toBeTruthy();
    expect(within(form).getByText(/Escribe un correo válido/)).toBeTruthy();
    expect(within(form).getByText('Escribe una contraseña.')).toBeTruthy();
    expect(within(form).getByText(/debes aceptar la política/)).toBeTruthy();
    expect(within(form).getByLabelText('Nombre').getAttribute('aria-invalid')).toBe('true');
    const despues = (fetch as unknown as { mock: { calls: { 0: string }[] } }).mock.calls.slice(llamadas);
    expect(despues.some((c) => String(c[0]).includes('/auth/register'))).toBe(false);
  });
});
