import { useMemo } from 'react';
import { useSessionObj, useSessionState } from '../../app/useSession';
import { displacement, poseAt, progress } from '../../core/plan';
import { formatLength } from '../../core/orientation';
import { toothLabel } from '../../core/teeth';
import { Switch } from '../controls';

/** Seguimiento de los dientes a lo largo de las etapas del plan. Datos geométricos del proveedor; no es un análisis clínico. */
export function ProgressPanel() {
  const session = useSessionObj();
  const info = useSessionState((s) => s.info);
  const teeth = useSessionState((s) => s.teeth);
  const stage = useSessionState((s) => s.stage);
  const count = useSessionState((s) => s.stageCount);
  const ghost = useSessionState((s) => s.ghost);
  const selectedId = useSessionState((s) => s.selectedId);
  const units = useSessionState((s) => s.units);

  const plan = info?.plan;
  const mapped = useMemo(() => new Set(Object.values(teeth)), [teeth]);

  const rows = useMemo(() => {
    if (!plan) return [];
    return Object.entries(plan.poses)
      .map(([tooth, poses]) => {
        const total = displacement(poses[poses.length - 1]);
        const cur = displacement(poseAt(poses, stage));
        return { tooth, total, cur, pct: progress(poses, stage), shown: mapped.has(tooth) };
      })
      .sort((a, b) => b.total.distance - a.total.distance || a.tooth.localeCompare(b.tooth));
  }, [plan, stage, mapped]);

  if (!info) return <p className="panel-empty">Abre un modelo para ver el seguimiento.</p>;
  if (!plan || !count) {
    return (
      <div className="panel-body">
        <p className="panel-note">
          Este modelo no incluye etapas de tratamiento. Cuando el proveedor las entregue (ver la guía de incorporación), aquí se verá la línea de tiempo, el movimiento de cada diente y la comparación con la posición inicial.
        </p>
      </div>
    );
  }

  const overall = rows.length ? rows.reduce((s, r) => s + r.pct, 0) / rows.length : 0;
  const label = plan.stages[Math.min(count - 1, Math.round(stage))]?.label ?? '';
  const unmapped = rows.filter((r) => !r.shown).length;

  return (
    <div className="panel-body" data-testid="progress-panel">
      <div className="stage-summary">
        <div>
          <strong data-testid="stage-label">Etapa {Math.round(stage)} de {count - 1}</strong>
          {!/^Etapa \d+$/.test(label) && <span>{label}</span>}
        </div>
        <b className="num">{Math.round(overall * 100)} %</b>
      </div>
      <div className="meter" role="progressbar" aria-label="Avance global del plan" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(overall * 100)}>
        <i style={{ width: `${overall * 100}%` }} />
      </div>
      <p className="panel-note">Avance = fracción del movimiento planificado que ya se alcanzó en esta etapa (desplazamiento y rotación respecto a la posición inicial).</p>

      <Switch label="Mostrar posición inicial" hint="Silueta translúcida de cada diente en la etapa 0" checked={ghost} onChange={(v) => session.setGhost(v)} testId="ghost-toggle" />
      {unmapped > 0 && <p className="panel-note warn">{unmapped} dientes del plan no tienen componente asignado en este modelo; no se muestran.</p>}
      {!units?.verified && <p className="panel-note warn">Unidad sin verificar: los desplazamientos se expresan en unidades del archivo (u). Confírmala en el panel Modelo.</p>}

      <table className="move-table" data-testid="move-table">
        <caption className="sr-only">Movimiento de cada diente en la etapa actual</caption>
        <thead>
          <tr>
            <th scope="col">Diente</th>
            <th scope="col">Despl.</th>
            <th scope="col">Giro</th>
            <th scope="col">Avance</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const cid = Object.entries(teeth).find(([, t]) => t === r.tooth)?.[0];
            return (
              <tr key={r.tooth} className={cid && cid === selectedId ? 'is-sel' : ''} data-testid={`move-${r.tooth}`}>
                <th scope="row">
                  <button type="button" className="row-btn" disabled={!r.shown} title={toothLabel(r.tooth)} onClick={() => session.selectTooth(r.tooth)}>
                    {r.tooth}
                  </button>
                </th>
                <td className="num">{formatLength(r.cur.distance, units!).replace(' (unidad sin verificar)', '')}</td>
                <td className="num">{r.cur.angleDeg.toFixed(1)}°</td>
                <td>
                  <span className="mini-meter" aria-label={`${Math.round(r.pct * 100)} %`}><i style={{ width: `${r.pct * 100}%` }} /></span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
