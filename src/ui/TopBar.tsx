import { Camera, Download, FolderOpen, X, Keyboard, Maximize2, Minimize2, PanelRight, Settings2 } from 'lucide-react';
import { useStore } from 'zustand';
import { sessions } from '../app/Session';
import { openFilePicker } from '../app/files';
import { useUI } from '../state/ui';
import { promptInstall } from '../pwa/register';
import { IconBtn, fmtBytes } from './controls';

export function TopBar() {
  const slot = useUI((s) => s.activeSlot);
  const session = sessions[slot];
  const info = useStore(session.store, (s) => s.info);
  const loading = useStore(session.store, (s) => s.loadingName);
  const inspectorOpen = useUI((s) => s.inspectorOpen);
  const fullscreen = useUI((s) => s.fullscreen);
  const canInstall = useUI((s) => s.canInstall);

  return (
    <header className="topbar">
      <div className="brand" aria-label="Dentivisual">
        <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
          <path d="M16 4.5 26 10.5v11L16 27.5 6 21.5v-11z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
          <path d="M6 10.5 16 16.5l10-6M16 16.5v11" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" opacity=".55" />
        </svg>
        <span>Dentivisual</span>
      </div>
      <button type="button" className="open-btn" onClick={() => openFilePicker(slot)} data-testid="open-file">
        <FolderOpen size={16} strokeWidth={1.7} aria-hidden="true" />
        <span>Abrir</span>
        <kbd>O</kbd>
      </button>
      <div className="doc" data-testid="doc-title" aria-live="polite">
        {info ? (
          <>
            <span className="doc-name" title={info.name}>{info.name}</span>
            <span className="doc-meta">{info.format.toUpperCase()} · {fmtBytes(info.bytes)}</span>
            <button
              type="button"
              className="doc-close"
              aria-label="Quitar modelo"
              data-tip="Quitar modelo"
              data-tip-pos="bottom"
              data-testid="remove-model"
              onClick={() => {
                session.clearModel();
                useUI.getState().toast('info', 'Modelo quitado de este dispositivo');
              }}
            >
              <X size={14} strokeWidth={2} aria-hidden="true" />
            </button>
          </>
        ) : loading ? (
          <span className="doc-meta">Abriendo {loading}…</span>
        ) : (
          <span className="doc-meta">Sin modelo</span>
        )}
      </div>
      <div className="topbar-actions">
        {canInstall && <IconBtn icon={Download} label="Instalar la app" onClick={() => void promptInstall()} testId="install-app" />}
        <IconBtn icon={Camera} label="Capturar imagen" kbd="C" disabled={!info} onClick={() => void session.capture()} testId="capture" />
        <IconBtn
          icon={fullscreen ? Minimize2 : Maximize2}
          label={fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
          kbd="Shift+F"
          onClick={toggleFullscreen}
          testId="fullscreen"
        />
        <IconBtn icon={Settings2} label="Ajustes gráficos y de navegación" onClick={() => useUI.getState().set({ inspectorOpen: true, inspectorTab: 'graphics' })} testId="open-settings" />
        <IconBtn icon={Keyboard} label="Atajos de teclado" kbd="?" onClick={() => useUI.getState().set({ helpOpen: true })} testId="open-help" />
        <IconBtn
          icon={PanelRight}
          label={inspectorOpen ? 'Ocultar panel' : 'Mostrar panel'}
          kbd="\"
          active={inspectorOpen}
          onClick={() => useUI.getState().set({ inspectorOpen: !inspectorOpen })}
          testId="toggle-inspector"
        />
      </div>
    </header>
  );
}

export function toggleFullscreen() {
  const el = document.documentElement;
  if (!document.fullscreenElement) void el.requestFullscreen?.().catch(() => useUI.getState().toast('info', 'Tu navegador no permite pantalla completa aquí.'));
  else void document.exitFullscreen();
}
