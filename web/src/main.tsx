import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/tokens.css';
import './styles/app.css';

// El tema se fija antes de pintar, para que no destelle el oscuro en quien eligió el claro.
try {
  const preferencia = localStorage.getItem('karta.tema');
  const claro =
    preferencia === 'claro' || (preferencia !== 'oscuro' && matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.dataset.theme = claro ? 'claro' : 'oscuro';
} catch {
  document.documentElement.dataset.theme = 'oscuro';
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
