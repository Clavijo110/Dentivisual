import { useUI } from '../state/ui';

interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallEvent | null = null;

export function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** Lanza el diálogo de instalación del navegador (solo si el navegador lo ofreció). */
export async function promptInstall(): Promise<void> {
  const ev = deferred;
  if (!ev) return;
  deferred = null;
  useUI.getState().set({ canInstall: false });
  await ev.prompt();
  const { outcome } = await ev.userChoice;
  if (outcome === 'accepted') useUI.getState().toast('success', 'Dentivisual se está instalando');
}

/** Service worker (solo producción) y captura del aviso de instalación. */
export function setupPwa() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    if (!isStandalone()) useUI.getState().set({ canInstall: true });
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    useUI.getState().set({ canInstall: false });
  });

  const enabled = import.meta.env.PROD && (!__E2E__ || location.search.includes('sw=1')) && 'serviceWorker' in navigator;
  if (!enabled) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then((reg) => {
        reg.addEventListener('updatefound', () => {
          const sw = reg.installing;
          sw?.addEventListener('statechange', () => {
            if (sw.state === 'installed' && navigator.serviceWorker.controller) {
              useUI.getState().toast('info', 'Hay una versión nueva. Se aplicará la próxima vez que abras la app.');
            }
          });
        });
      })
      .catch(() => {
        /* sin service worker la app sigue funcionando en línea */
      });
  });
}
