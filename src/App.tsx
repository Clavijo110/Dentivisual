import { useEffect } from 'react';
import { Minimize2 } from 'lucide-react';
import { sessions } from './app/Session';
import { onFilesChosen, registerFileInput } from './app/files';
import { exitImmersive, useShortcuts } from './app/shortcuts';
import { useUI } from './state/ui';
import { prefersReducedMotion, usePrefs } from './state/prefs';
import { ACCEPT_ATTR } from './import/limits';
import { hasSavedHint } from './state/persist';
import { Inspector } from './ui/Inspector';
import { Pane } from './ui/Pane';
import { Rail } from './ui/Rail';
import { TopBar } from './ui/TopBar';
import { HelpDialog, Toasts } from './ui/Overlays';

export function App() {
  const immersive = useUI((s) => s.immersive);
  const presentation = useUI((s) => s.presentation);
  const compare = useUI((s) => s.compare);
  const inspectorOpen = useUI((s) => s.inspectorOpen);
  const dragging = useUI((s) => s.dragging);
  useShortcuts();
  // Si el panel B tenía un modelo guardado, se reabre la comparación.
  useEffect(() => {
    if (hasSavedHint('B') && usePrefs.getState().rememberModel) useUI.getState().set({ compare: true });
  }, []);
  const motion = usePrefs((p) => p.motion);
  useEffect(() => {
    document.documentElement.dataset.motion = prefersReducedMotion(motion) ? 'reduced' : 'full';
  }, [motion]);

  // Pantalla completa y movimiento reducido del sistema.
  useEffect(() => {
    const fs = () => useUI.getState().set({ fullscreen: !!document.fullscreenElement });
    document.addEventListener('fullscreenchange', fs);
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mm = () => usePrefs.setState({ motion: usePrefs.getState().motion });
    mq.addEventListener('change', mm);
    // Evita que el navegador abra archivos soltados fuera del visor.
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
        useUI.getState().set({ dragging: true });
      }
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) useUI.getState().set({ dragging: false });
    };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      useUI.getState().set({ dragging: false });
      const files = [...(e.dataTransfer?.files ?? [])];
      if (files.length) void sessions[useUI.getState().activeSlot].loadFiles(files);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      document.removeEventListener('fullscreenchange', fs);
      mq.removeEventListener('change', mm);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);

  // Escena de presentación.
  useEffect(() => {
    for (const s of Object.values(sessions)) s.setPresentationScene(presentation);
  }, [presentation]);

  // Cámaras sincronizadas en comparación.
  const syncCameras = useUI((s) => s.syncCameras);
  useEffect(() => {
    if (!compare || !syncCameras) return;
    let off: Array<() => void> = [];
    let busy = false;
    const attach = () => {
      off.forEach((f) => f());
      off = [];
      const a = sessions.A.engine;
      const b = sessions.B.engine;
      if (!a || !b) return;
      const link = (src: typeof a, dst: typeof a) =>
        src.rig.onChange(() => {
          if (busy || !src.model || !dst.model) return;
          busy = true;
          dst.rig.setNormalized(src.rig.getNormalized());
          busy = false;
        });
      off.push(link(a, b), link(b, a));
    };
    attach();
    const u1 = sessions.A.store.subscribe((s, p) => s.engineReady !== p.engineReady && attach());
    const u2 = sessions.B.store.subscribe((s, p) => s.engineReady !== p.engineReady && attach());
    return () => {
      off.forEach((f) => f());
      u1();
      u2();
    };
  }, [compare, syncCameras]);

  return (
    <div className="app" data-immersive={immersive} data-compare={compare} data-inspector={inspectorOpen && !immersive} data-dragging={dragging}>
      <input ref={registerFileInput} type="file" hidden multiple accept={ACCEPT_ATTR} data-testid="file-input" onChange={(e) => onFilesChosen(e.target.files)} />
      <TopBar />
      <Rail />
      <main className="stage" data-compare={compare}>
        <Pane session={sessions.A} />
        {compare && <Pane session={sessions.B} />}
      </main>
      <Inspector />
      {immersive && (
        <button type="button" className="exit-immersive" onClick={exitImmersive} aria-label="Salir del modo inmersivo" data-testid="exit-immersive">
          <Minimize2 size={16} aria-hidden="true" />
          <span>Salir</span>
          <kbd>Esc</kbd>
        </button>
      )}
      <Toasts />
      <HelpDialog />
    </div>
  );
}
