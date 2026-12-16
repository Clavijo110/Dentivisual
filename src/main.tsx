import { createRoot } from 'react-dom/client';
import '@fontsource-variable/hanken-grotesk';
import './styles/app.css';
import { App } from './App';
import { setupPwa } from './pwa/register';

createRoot(document.getElementById('root')!).render(<App />);
setupPwa();

if (__E2E__ || import.meta.env.DEV) {
  void import('./app/devtools').then((m) => m.installDevHooks());
}
