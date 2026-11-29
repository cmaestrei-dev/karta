/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// La app se sirve como archivos estáticos desde la raíz del backend (index.html + assets/*).
// base './' hace que las rutas de los assets sean relativas: funciona en la raíz y también en una subcarpeta.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    port: 5173,
    // En desarrollo, /api va al backend local (uvicorn en el puerto 8000).
    proxy: { '/api': { target: 'http://localhost:8000', changeOrigin: true } },
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 1200, // MapLibre ocupa ~1 MB sin comprimir; va en su propio chunk.
    rolldownOptions: {
      output: {
        // MapLibre y React cambian poco: en chunks aparte, el navegador los conserva en caché entre versiones de la app.
        codeSplitting: {
          groups: [
            { name: 'maplibre', test: /node_modules[\\/]maplibre-gl/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
});
