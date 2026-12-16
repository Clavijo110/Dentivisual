import { useState } from 'react';
import { ChevronRight, Crosshair, Eye, EyeOff, Focus, Trash2 } from 'lucide-react';
import { useSessionObj, useSessionState } from '../../app/useSession';
import type { ComponentNode } from '../../core/types';
import { Button, Slider, fmtCompact } from '../controls';

const SWATCHES = ['#e8e2d4', '#d8a89c', '#8fb4d9', '#9bc7a6', '#e0c36a', '#c4c9d1'];

export function ComponentsPanel() {
  const session = useSessionObj();
  const info = useSessionState((s) => s.info);
  const selectedId = useSessionState((s) => s.selectedId);
  const states = useSessionState((s) => s.components);
  const focus = useSessionState((s) => s.focusMode);
  const [open, setOpen] = useState<Set<string>>(() => new Set());

  if (!info) return <p className="panel-empty">Abre un modelo para ver sus componentes.</p>;
  const sel = selectedId ? session.findNode(selectedId) : null;
  const selState = selectedId ? states[selectedId] : undefined;
  const flat = info.tree.length === 1 && info.tree[0].children.length === 0;

  const toggle = (id: string) =>
    setOpen((o) => {
      const n = new Set(o);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const row = (n: ComponentNode, depth: number) => {
    const st = states[n.id];
    const visible = st?.visible ?? true;
    const hasKids = n.children.length > 0;
    const expanded = open.has(n.id);
    return (
      <li key={n.id} role="treeitem" aria-expanded={hasKids ? expanded : undefined} aria-selected={selectedId === n.id}>
        <div className={`tree-row ${selectedId === n.id ? 'is-sel' : ''} ${visible ? '' : 'is-hidden'}`} style={{ paddingLeft: 6 + depth * 14 }} data-testid={`comp-${n.id}`}>
          <button type="button" className="tree-chev" aria-label={expanded ? 'Contraer' : 'Expandir'} tabIndex={hasKids ? 0 : -1} style={{ visibility: hasKids ? 'visible' : 'hidden' }} onClick={() => toggle(n.id)}>
            <ChevronRight size={13} className={expanded ? 'rot' : ''} aria-hidden="true" />
          </button>
          <button type="button" className="tree-eye" aria-label={`${visible ? 'Ocultar' : 'Mostrar'} ${n.name}`} aria-pressed={visible} onClick={() => session.setVisible(n.id, !visible)} data-testid={`eye-${n.id}`}>
            {visible ? <Eye size={14} strokeWidth={1.6} /> : <EyeOff size={14} strokeWidth={1.6} />}
          </button>
          <button type="button" className="tree-name" onClick={() => session.select(selectedId === n.id ? null : n.id)} onDoubleClick={() => { session.select(n.id); session.frameSelection(); }}>
            <span className="tree-text">{n.name}</span>
            {n.category && <span className="tree-cat">{n.category}</span>}
            <span className="tree-count">{fmtCompact(n.triangles)}</span>
          </button>
        </div>
        {hasKids && expanded && <ul role="group">{n.children.map((c) => row(c, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <div className="panel-body">
      <div className="panel-tools">
        <Button small onClick={() => session.showAll()} testId="show-all">Mostrar todo</Button>
        <Button small onClick={() => session.resetAppearance()}>Restablecer apariencia</Button>
      </div>
      <ul className="tree" role="tree" aria-label="Componentes del modelo" data-testid="tree">
        {info.tree.map((n) => row(n, 0))}
      </ul>
      {flat && <p className="panel-note">Este archivo contiene un único componente.</p>}

      <div className="selection">
        {sel && selState ? (
          <>
            <div className="selection-head">
              <strong title={sel.name}>{sel.name}</strong>
              <span>{fmtCompact(sel.triangles)} triángulos</span>
            </div>
            <div className="btn-row">
              <Button small icon={Crosshair} onClick={() => session.frameSelection()} testId="sel-frame">Centrar</Button>
              <Button small icon={Focus} onClick={() => session.isolate(sel.id)} testId="sel-isolate">Aislar</Button>
              <Button small icon={EyeOff} onClick={() => session.setVisible(sel.id, false)} testId="sel-hide">Ocultar</Button>
            </div>
            <Slider
              label="Transparencia del componente"
              value={1 - selState.opacity}
              min={0}
              max={0.95}
              step={0.01}
              format={(v) => `${Math.round(v * 100)} %`}
              onChange={(v) => session.setComponentOpacity(sel.id, 1 - v)}
              testId="comp-transparency"
            />
            <div className="field">
              <div className="field-head"><span className="field-label">Color temporal</span></div>
              <div className="swatches" role="group" aria-label="Color temporal">
                {SWATCHES.map((c) => (
                  <button key={c} type="button" className={`swatch ${selState.color === c ? 'is-on' : ''}`} style={{ background: c }} aria-label={`Color ${c}`} aria-pressed={selState.color === c} onClick={() => session.setComponentColor(sel.id, c)} />
                ))}
                <button type="button" className="swatch swatch-reset" aria-label="Color original" onClick={() => session.setComponentColor(sel.id, null)} title="Color original">
                  <Trash2 size={12} aria-hidden="true" />
                </button>
              </div>
              <p className="panel-note">Los cambios son solo de visualización; el archivo no se modifica.</p>
            </div>
            {focus && <p className="panel-note">Modo enfoque activo: el resto se atenúa.</p>}
          </>
        ) : (
          <p className="panel-note">Selecciona un componente en la lista o haz clic sobre el modelo.</p>
        )}
      </div>
    </div>
  );
}
