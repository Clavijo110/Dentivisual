import { Pause, Play, Repeat, SkipBack, SkipForward } from 'lucide-react';
import { useSessionObj, useSessionState } from '../app/useSession';

/** Línea de tiempo de etapas: reproducir, avanzar, retroceder y arrastrar. Solo aparece si el modelo trae un plan. */
export function Timeline() {
  const session = useSessionObj();
  const count = useSessionState((s) => s.stageCount);
  const stage = useSessionState((s) => s.stage);
  const playing = useSessionState((s) => s.playing);
  const speed = useSessionState((s) => s.speed);
  const loop = useSessionState((s) => s.loop);
  const labels = useSessionState((s) => s.info?.plan?.stages);
  if (!count || !labels) return null;
  const last = count - 1;
  const pct = (stage / last) * 100;
  const idx = Math.round(stage);
  return (
    <div className="timeline" role="group" aria-label="Etapas del tratamiento" data-testid="timeline">
      <button type="button" className="tl-btn" aria-label="Etapa anterior" data-tip="Etapa anterior  ," data-tip-pos="top" onClick={() => session.stepStage(-1)} disabled={stage <= 0} data-testid="stage-prev">
        <SkipBack size={16} strokeWidth={1.7} aria-hidden="true" />
      </button>
      <button type="button" className="tl-btn tl-play" aria-label={playing ? 'Pausar' : 'Reproducir'} data-tip={playing ? 'Pausar  Espacio' : 'Reproducir  Espacio'} data-tip-pos="top" onClick={() => session.togglePlay()} data-testid="stage-play">
        {playing ? <Pause size={18} strokeWidth={1.8} aria-hidden="true" /> : <Play size={18} strokeWidth={1.8} aria-hidden="true" />}
      </button>
      <button type="button" className="tl-btn" aria-label="Etapa siguiente" data-tip="Etapa siguiente  ." data-tip-pos="top" onClick={() => session.stepStage(1)} disabled={stage >= last} data-testid="stage-next">
        <SkipForward size={16} strokeWidth={1.7} aria-hidden="true" />
      </button>
      <div className="tl-track">
        <input
          className="range tl-range"
          type="range"
          min={0}
          max={last}
          step={0.01}
          value={stage}
          aria-label="Etapa del tratamiento"
          aria-valuetext={`Etapa ${idx} de ${last}: ${labels[idx]?.label ?? ''}`}
          style={{ ['--pct' as string]: `${pct}%` }}
          data-testid="stage-slider"
          onChange={(e) => session.setStage(parseFloat(e.target.value))}
          onPointerUp={() => session.setStage(Math.round(session.state.stage))}
          onKeyUp={(e) => (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') && session.setStage(Math.round(session.state.stage))}
        />
        <div className="tl-ticks" aria-hidden="true">
          <span>{labels[0]?.label}</span>
          <span>{labels[last]?.label}</span>
        </div>
      </div>
      <output className="tl-count num" data-testid="stage-count">{idx}/{last}</output>
      <select className="select select-sm tl-speed" aria-label="Velocidad" value={speed} onChange={(e) => session.setSpeed(parseFloat(e.target.value))}>
        <option value="0.5">0,5×</option>
        <option value="1">1×</option>
        <option value="2">2×</option>
        <option value="4">4×</option>
      </select>
      <button type="button" className={`tl-btn ${loop ? 'is-on' : ''}`} aria-label="Repetir" aria-pressed={loop} data-tip="Repetir" data-tip-pos="top" onClick={() => session.setLoop(!loop)}>
        <Repeat size={15} strokeWidth={1.7} aria-hidden="true" />
      </button>
    </div>
  );
}
