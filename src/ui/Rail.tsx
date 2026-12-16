import { Box, Columns2, Focus, MapPin, Maximize, RotateCcw, Ruler, Scissors, Square, Presentation } from 'lucide-react';
import { useStore } from 'zustand';
import { sessions } from '../app/Session';
import { useUI } from '../state/ui';
import { IconBtn } from './controls';
import { ViewsMenu } from './ViewsMenu';

/** Barra de herramientas compacta: cámara, inspección y modos. Opera sobre el panel activo. */
export function Rail() {
  const slot = useUI((s) => s.activeSlot);
  const session = sessions[slot];
  const st = useStore(session.store, (s) => s);
  const compare = useUI((s) => s.compare);
  const ready = st.status === 'ready';
  const tipPos = typeof window !== 'undefined' && window.innerWidth < 720 ? 'top' : 'right';

  return (
    <nav className="rail" aria-label="Herramientas del visor" data-testid="rail">
      <div className="rail-group" role="group" aria-label="Cámara">
        <IconBtn icon={Maximize} label="Encuadrar modelo" kbd="F" tip={tipPos} disabled={!ready} onClick={() => session.frameAll()} testId="tool-frame" />
        <IconBtn icon={RotateCcw} label="Restablecer vista" kbd="R" tip={tipPos} disabled={!ready} onClick={() => session.resetView()} testId="tool-reset" />
        <IconBtn
          icon={st.cameraMode === 'perspective' ? Box : Square}
          label={st.cameraMode === 'perspective' ? 'Cambiar a cámara ortográfica' : 'Cambiar a cámara en perspectiva'}
          kbd="P"
          tip={tipPos}
          disabled={!ready}
          onClick={() => session.setCameraMode(st.cameraMode === 'perspective' ? 'orthographic' : 'perspective')}
          testId="tool-camera-mode"
        />
        <ViewsMenu />
      </div>
      <div className="rail-group" role="group" aria-label="Inspección">
        <IconBtn icon={Ruler} label="Medir distancia" kbd="M" tip={tipPos} disabled={!ready} active={st.tool === 'measure'} onClick={() => session.setTool('measure')} testId="tool-measure" />
        <IconBtn icon={MapPin} label="Colocar marcador" kbd="N" tip={tipPos} disabled={!ready} active={st.tool === 'marker'} onClick={() => session.setTool('marker')} testId="tool-marker" />
        <IconBtn
          icon={Scissors}
          label="Plano de sección"
          kbd="X"
          tip={tipPos}
          disabled={!ready}
          active={st.tool === 'section'}
          onClick={() => {
            session.setTool('section');
            if (session.state.tool === 'section') useUI.getState().set({ inspectorOpen: true, inspectorTab: 'tools' });
          }}
          testId="tool-section"
        />
        <IconBtn icon={Focus} label="Modo enfoque (atenúa el resto)" kbd="G" tip={tipPos} disabled={!ready || !st.selectedId} active={st.focusMode} onClick={() => session.setFocusMode(!st.focusMode)} testId="tool-focus" />
      </div>
      <div className="rail-group" role="group" aria-label="Modos">
        <IconBtn
          icon={Columns2}
          label={compare ? 'Salir de comparación' : 'Comparar dos modelos'}
          tip={tipPos}
          active={compare}
          onClick={() => useUI.getState().set({ compare: !compare, activeSlot: 'A' })}
          testId="tool-compare"
        />
        <IconBtn
          icon={Presentation}
          label="Modo presentación"
          kbd="Z"
          tip={tipPos}
          disabled={!ready}
          onClick={() => useUI.getState().set({ immersive: true, presentation: true })}
          testId="tool-presentation"
        />
      </div>
    </nav>
  );
}
