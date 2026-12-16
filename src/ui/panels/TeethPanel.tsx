import { useMemo } from 'react';
import { Crosshair, EyeOff, Focus } from 'lucide-react';
import { useSessionObj, useSessionState } from '../../app/useSession';
import { displacement, poseAt } from '../../core/plan';
import { PERMANENT_LOWER, PERMANENT_UPPER, DECIDUOUS_LOWER, DECIDUOUS_UPPER, toothLabel } from '../../core/teeth';
import { formatLength } from '../../core/orientation';
import { Odontogram } from '../Odontogram';
import { Button, Section } from '../controls';

const ALL_TEETH = [...PERMANENT_UPPER, ...PERMANENT_LOWER, ...DECIDUOUS_UPPER, ...DECIDUOUS_LOWER];

export function TeethPanel() {
  const session = useSessionObj();
  const info = useSessionState((s) => s.info);
  const teeth = useSessionState((s) => s.teeth);
  const source = useSessionState((s) => s.teethSource);
  const suggestions = useSessionState((s) => s.toothSuggestions);
  const selectedId = useSessionState((s) => s.selectedId);
  const stage = useSessionState((s) => s.stage);
  const stageCount = useSessionState((s) => s.stageCount);
  const units = useSessionState((s) => s.units);

  const moved = useMemo(() => {
    const set = new Set<string>();
    if (info?.plan) for (const [t, poses] of Object.entries(info.plan.poses)) if (displacement(poses[poses.length - 1]).distance > 1e-6 || displacement(poses[poses.length - 1]).angleDeg > 0.01) set.add(t);
    return set;
  }, [info]);

  if (!info) return <p className="panel-empty">Abre un modelo para ver sus dientes.</p>;

  const assigned = Object.keys(teeth).length;
  const sugCount = Object.keys(suggestions).length;
  const selTooth = selectedId ? teeth[selectedId] : undefined;
  const selNode = selectedId ? session.findNode(selectedId) : null;
  const poses = selTooth ? info.plan?.poses[selTooth] : undefined;
  const cur = poses ? displacement(poseAt(poses, stage)) : null;

  // Componentes que pueden ser un diente: mallas (hojas).
  const candidates: Array<{ id: string; name: string }> = [];
  const walk = (nodes: typeof info.tree) => nodes.forEach((n) => (n.children.length === 0 || n.kind === 'mesh' ? candidates.push({ id: n.id, name: n.name }) : walk(n.children)));
  walk(info.tree);

  return (
    <div className="panel-body">
      {sugCount > 0 && (
        <div className="callout" role="status" data-testid="tooth-suggestion">
          <p>
            <strong>{sugCount} componentes parecen dientes</strong> por su nombre (p. ej. «{Object.values(suggestions)[0]}»). Confirma que la numeración FDI es correcta para usar el odontograma.
          </p>
          <div className="btn-row">
            <Button small variant="primary" onClick={() => session.applyToothSuggestions()} testId="apply-teeth">Confirmar numeración</Button>
          </div>
        </div>
      )}

      {assigned > 0 ? (
        <>
          <Odontogram moved={stageCount ? moved : undefined} />
          <p className="panel-note">
            {assigned} diente{assigned === 1 ? '' : 's'} con componente
            {source === 'metadata' ? ' (declarados por el proveedor)' : ' (asignación confirmada por ti)'}. Los números sin componente aparecen atenuados.
            {stageCount > 0 && ' El punto marca los dientes con movimiento planificado.'}
          </p>
          <div className="btn-row">
            <Button small onClick={() => session.setArchVisible('upper', false)} testId="hide-upper">Ocultar superior</Button>
            <Button small onClick={() => session.setArchVisible('upper', true)}>Mostrar superior</Button>
            <Button small onClick={() => session.setArchVisible('lower', false)} testId="hide-lower">Ocultar inferior</Button>
            <Button small onClick={() => session.setArchVisible('lower', true)}>Mostrar inferior</Button>
          </div>
        </>
      ) : (
        sugCount === 0 && (
          <p className="panel-note">
            Este modelo no indica qué componentes son dientes. Asigna un número FDI a cada componente en «Asignación», o pide al proveedor que lo declare en los metadatos (ver guía de incorporación).
          </p>
        )
      )}

      {selTooth && selNode && (
        <div className="selection">
          <div className="selection-head">
            <strong>Diente {selTooth}</strong>
            <span>{toothLabel(selTooth)}</span>
          </div>
          <div className="btn-row">
            <Button small icon={Crosshair} onClick={() => session.frameSelection()} testId="tooth-frame">Centrar</Button>
            <Button small icon={Focus} onClick={() => session.isolate(selNode.id)} testId="tooth-isolate">Aislar</Button>
            <Button small icon={EyeOff} onClick={() => session.setVisible(selNode.id, false)}>Ocultar</Button>
          </div>
          {cur && (
            <dl className="kv" data-testid="tooth-movement">
              <dt>Desplazamiento</dt>
              <dd className="num">{formatLength(cur.distance, units!)}</dd>
              <dt>Rotación total</dt>
              <dd className="num">{cur.angleDeg.toFixed(1)}°</dd>
            </dl>
          )}
        </div>
      )}

      <Section title="Asignación" defaultOpen={assigned === 0 && sugCount === 0}>
        <p className="panel-note">Asocia cada componente con su número FDI. Un número solo puede estar en un componente.</p>
        <ul className="assign-list">
          {candidates.slice(0, 120).map((c) => (
            <li key={c.id}>
              <span title={c.name}>{c.name}</span>
              <select className="select select-sm" aria-label={`Número FDI de ${c.name}`} value={teeth[c.id] ?? ''} onChange={(e) => session.assignTooth(c.id, e.target.value || null)} data-testid={`assign-${c.id}`}>
                <option value="">Sin diente</option>
                {ALL_TEETH.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </li>
          ))}
        </ul>
        {assigned > 0 && <Button small onClick={() => session.clearTeeth()}>Quitar numeración</Button>}
      </Section>
    </div>
  );
}
