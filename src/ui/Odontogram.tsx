import { PERMANENT_LOWER, PERMANENT_UPPER, toothKind, toothLabel } from '../core/teeth';
import { useSessionObj, useSessionState } from '../app/useSession';

const CURVE = 0.55; // curvatura visual de la arcada (px por diente² desde el centro)

/** Odontograma FDI interactivo. Un diente está «presente» si hay un componente del modelo asignado a ese número. */
export function Odontogram({ moved, testPrefix = 'tooth' }: { moved?: Set<string>; testPrefix?: string }) {
  const session = useSessionObj();
  const teeth = useSessionState((s) => s.teeth);
  const states = useSessionState((s) => s.components);
  const selectedId = useSessionState((s) => s.selectedId);

  const byTooth = new Map(Object.entries(teeth).map(([cid, t]) => [t, cid]));

  const row = (ids: string[], arch: 'upper' | 'lower') => (
    <div className={`odo-row odo-${arch}`} role="group" aria-label={arch === 'upper' ? 'Arcada superior' : 'Arcada inferior'}>
      {ids.map((t, i) => {
        const cid = byTooth.get(t);
        const present = !!cid;
        const hidden = present && states[cid!]?.visible === false;
        const sel = present && cid === selectedId;
        const off = Math.abs(i - 7.5);
        const y = (arch === 'upper' ? 1 : -1) * off * off * CURVE * 0.12;
        return (
          <button
            key={t}
            type="button"
            className={`tooth tooth-${toothKind(t)} ${present ? 'is-present' : 'is-absent'} ${sel ? 'is-sel' : ''} ${hidden ? 'is-hidden' : ''} ${moved?.has(t) ? 'is-moved' : ''} ${i === 8 ? 'midline' : ''}`}
            style={{ transform: `translateY(${y.toFixed(1)}px)` }}
            disabled={!present}
            aria-pressed={sel}
            aria-label={`Diente ${t}, ${toothLabel(t).toLowerCase()}${present ? (hidden ? ', oculto' : '') : ', sin componente asignado'}${moved?.has(t) ? ', con movimiento planificado' : ''}`}
            title={`${t} · ${toothLabel(t)}`}
            data-testid={`${testPrefix}-${t}`}
            onClick={() => session.selectTooth(t)}
            onDoubleClick={() => {
              session.selectTooth(t);
              session.frameSelection();
            }}
          >
            <span>{t}</span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="odo" data-testid={testPrefix === 'tooth' ? 'odontogram' : `${testPrefix}-odontogram`}>
      <div className="odo-side" aria-hidden="true">
        <span>Derecha</span>
        <span>Izquierda</span>
      </div>
      {row(PERMANENT_UPPER, 'upper')}
      {row(PERMANENT_LOWER, 'lower')}
    </div>
  );
}
