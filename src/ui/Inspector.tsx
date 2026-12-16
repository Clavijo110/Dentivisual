import { Layers3, ListTree, Palette, SlidersHorizontal, Info, TrendingUp, X } from 'lucide-react';
import type { ComponentType } from 'react';
import { ToothIcon } from './icons';
import { TeethPanel } from './panels/TeethPanel';
import { ProgressPanel } from './panels/ProgressPanel';
import { sessions } from '../app/Session';
import { SessionContext } from '../app/useSession';
import { useUI, type InspectorTab } from '../state/ui';
import { AppearancePanel } from './panels/AppearancePanel';
import { ComponentsPanel } from './panels/ComponentsPanel';
import { GraphicsPanel } from './panels/GraphicsPanel';
import { ModelPanel } from './panels/ModelPanel';
import { ToolsPanel } from './panels/ToolsPanel';

const TABS: Array<{ id: InspectorTab; label: string; icon: ComponentType<{ size?: number; strokeWidth?: number }> }> = [
  { id: 'components', label: 'Componentes', icon: ListTree },
  { id: 'teeth', label: 'Dientes', icon: ToothIcon },
  { id: 'progress', label: 'Seguimiento', icon: TrendingUp },
  { id: 'appearance', label: 'Apariencia', icon: Palette },
  { id: 'tools', label: 'Herramientas', icon: Layers3 },
  { id: 'graphics', label: 'Gráficos', icon: SlidersHorizontal },
  { id: 'model', label: 'Modelo', icon: Info },
];

export function Inspector() {
  const tab = useUI((s) => s.inspectorTab);
  const slot = useUI((s) => s.activeSlot);
  const session = sessions[slot];
  const current = TABS.find((t) => t.id === tab)!;

  return (
    <aside className="inspector" aria-label="Panel del modelo" data-testid="inspector">
      <div className="sheet-handle" aria-hidden="true" />
      <div className="inspector-head">
        <div className="tabs" role="tablist" aria-label="Secciones del panel">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls="inspector-panel"
              className={`tab ${tab === t.id ? 'is-on' : ''}`}
              data-tip={t.label}
              data-tip-pos="bottom"
              aria-label={t.label}
              data-testid={`tab-${t.id}`}
              onClick={() => useUI.getState().set({ inspectorTab: t.id })}
            >
              <t.icon size={17} strokeWidth={1.6} aria-hidden="true" />
            </button>
          ))}
        </div>
        <button type="button" className="mini-x sheet-close" aria-label="Cerrar panel" onClick={() => useUI.getState().set({ inspectorOpen: false })}>
          <X size={16} />
        </button>
      </div>
      <h2 className="inspector-title">{current.label}</h2>
      <div className="inspector-scroll" role="tabpanel" id="inspector-panel" aria-labelledby={`tab-${tab}`}>
        <SessionContext.Provider value={session}>
          {tab === 'components' && <ComponentsPanel />}
          {tab === 'teeth' && <TeethPanel />}
          {tab === 'progress' && <ProgressPanel />}
          {tab === 'appearance' && <AppearancePanel />}
          {tab === 'tools' && <ToolsPanel />}
          {tab === 'graphics' && <GraphicsPanel />}
          {tab === 'model' && <ModelPanel />}
        </SessionContext.Provider>
      </div>
    </aside>
  );
}
