import { useEffect, useRef } from 'react';
import { Axis3d, Bookmark } from 'lucide-react';
import { useStore } from 'zustand';
import { sessions } from '../app/Session';
import { VIEW_PRESETS } from '../core/views';
import { useUI } from '../state/ui';
import { IconBtn } from './controls';

export function ViewsMenu() {
  const open = useUI((s) => s.viewsOpen);
  const slot = useUI((s) => s.activeSlot);
  const session = sessions[slot];
  const viewId = useStore(session.store, (s) => s.viewId);
  const verified = useStore(session.store, (s) => s.orientation?.verified ?? false);
  const ready = useStore(session.store, (s) => s.status === 'ready');
  const bookmarks = useStore(session.store, (s) => s.bookmarks);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) {
        if (e.key === 'Escape') useUI.getState().set({ viewsOpen: false });
        return;
      }
      if (ref.current && !ref.current.contains(e.target as Node)) useUI.getState().set({ viewsOpen: false });
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return (
    <div className="menu-anchor" ref={ref}>
      <IconBtn
        icon={Axis3d}
        label="Perspectivas"
        kbd="V"
        tip="right"
        disabled={!ready}
        active={open}
        onClick={() => useUI.getState().set({ viewsOpen: !open })}
        testId="tool-views"
      />
      {open && (
        <div className="popover views-pop" role="menu" aria-label="Perspectivas predefinidas" data-testid="views-menu">
          {!verified && (
            <p className="pop-note">
              Orientación sin calibrar: las vistas anatómicas son aproximadas. Califícala en el panel Modelo.
            </p>
          )}
          <ul>
            {VIEW_PRESETS.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={viewId === v.id}
                  className={`menu-item ${viewId === v.id ? 'is-on' : ''}`}
                  data-view={v.id}
                  onClick={() => {
                    session.goToView(v.id);
                    useUI.getState().set({ viewsOpen: false });
                  }}
                >
                  <span>{v.label}</span>
                  {v.anatomical && !verified && <span className="tag-warn" title="Orientación sin calibrar">≈</span>}
                  {v.shortcut && <kbd>{v.shortcut}</kbd>}
                </button>
              </li>
            ))}
          </ul>
          <div className="pop-sep" />
          <ul>
            {bookmarks.map((b) => (
              <li key={b.id}>
                <button type="button" role="menuitem" className="menu-item" onClick={() => { session.applyBookmark(b.id); useUI.getState().set({ viewsOpen: false }); }}>
                  <Bookmark size={13} aria-hidden="true" />
                  <span>{b.label}</span>
                </button>
              </li>
            ))}
            <li>
              <button type="button" role="menuitem" className="menu-item" data-testid="save-view" onClick={() => session.saveBookmark()}>
                <span>Guardar vista actual</span>
              </button>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}
