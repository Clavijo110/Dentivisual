import { useEffect } from 'react';
import { sessions } from './Session';
import { openFilePicker } from './files';
import { VIEW_PRESETS } from '../core/views';
import { useUI } from '../state/ui';
import { toggleFullscreen } from '../ui/TopBar';

const spin = { on: false };

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ui = useUI.getState();
      if (e.key === 'Escape') {
        const s = sessions[ui.activeSlot];
        if (ui.helpOpen) return ui.set({ helpOpen: false });
        if (ui.viewsOpen) return ui.set({ viewsOpen: false });
        if (s.state.status === 'loading') return s.cancelLoad();
        if (s.state.tool !== 'navigate') return s.setTool(s.state.tool);
        if (ui.immersive) return exitImmersive();
        if (s.state.selectedId) return s.select(null);
        return;
      }
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (ui.helpOpen) return;
      const s = sessions[ui.activeSlot];
      const ready = s.state.status === 'ready';
      const k = e.key;
      const lower = k.toLowerCase();
      const preset = VIEW_PRESETS.find((v) => v.shortcut === k);
      if (preset && ready) return void (e.preventDefault(), s.goToView(preset.id));
      switch (lower) {
        case 'o': e.preventDefault(); return openFilePicker(ui.activeSlot);
        case 'f': if (e.shiftKey) { e.preventDefault(); return toggleFullscreen(); } if (ready) s.frameAll(); return;
        case 'r': if (ready) s.resetView(); return;
        case 'p': if (ready) s.setCameraMode(s.state.cameraMode === 'perspective' ? 'orthographic' : 'perspective'); return;
        case 'm': if (ready) s.setTool('measure'); return;
        case 'n': if (ready) s.setTool('marker'); return;
        case 'x': if (ready) { s.setTool('section'); if (s.state.tool === 'section') ui.set({ inspectorOpen: true, inspectorTab: 'tools' }); } return;
        case 'g': if (ready && s.state.selectedId) s.setFocusMode(!s.state.focusMode); return;
        case 'h': if (s.state.selectedId) s.setVisible(s.state.selectedId, false); return;
        case 'i': if (s.state.selectedId) s.isolate(s.state.selectedId); return;
        case 'c': if (ready) void s.capture(); return;
        case 'v': if (ready) ui.set({ viewsOpen: !ui.viewsOpen }); return;
        case '\\': ui.set({ inspectorOpen: !ui.inspectorOpen }); return;
        case '?': ui.set({ helpOpen: true }); return;
        case 'z':
          e.preventDefault();
          if (ui.immersive) exitImmersive();
          else if (ready) ui.set({ immersive: true });
          return;
        case ',': if (s.state.stageCount) s.stepStage(-1); return;
        case '.': if (s.state.stageCount) s.stepStage(1); return;
        case ' ':
          if (!ui.presentation && s.state.stageCount) {
            e.preventDefault();
            s.togglePlay();
            return;
          }
          if (ui.presentation) {
            e.preventDefault();
            spin.on = !spin.on;
            s.setSpin(spin.on);
          }
          return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function exitImmersive() {
  spin.on = false;
  useUI.getState().set({ immersive: false, presentation: false });
}
