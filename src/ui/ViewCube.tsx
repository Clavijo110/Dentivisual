import { useEffect, useRef } from 'react';
import { Quaternion, Matrix4 } from 'three';
import type { ViewId } from '../core/views.types';
import { useSessionObj, useSessionState } from '../app/useSession';

const FACES: Array<{ id: ViewId; label: string; cls: string; name: string }> = [
  { id: 'front', label: 'F', cls: 'f-front', name: 'Frontal' },
  { id: 'back', label: 'P', cls: 'f-back', name: 'Posterior' },
  { id: 'left', label: 'I', cls: 'f-left', name: 'Lateral izquierda' },
  { id: 'right', label: 'D', cls: 'f-right', name: 'Lateral derecha' },
  { id: 'top', label: 'S', cls: 'f-top', name: 'Superior' },
  { id: 'bottom', label: 'Inf', cls: 'f-bottom', name: 'Inferior' },
];

const _q = new Quaternion();
const _m = new Matrix4();

/** Cubo de orientación: DOM + CSS 3D sincronizado con la cámara sin pasar por React. */
export function ViewCube() {
  const session = useSessionObj();
  const ready = useSessionState((s) => s.engineReady);
  const hasModel = useSessionState((s) => s.status === 'ready');
  const verified = useSessionState((s) => s.orientation?.verified ?? false);
  const cubeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const e = session.engine;
    if (!ready || !e) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = cubeRef.current;
      if (!el) return;
      // Vista = rotación inversa de la cámara. Conversión a CSS (Y hacia abajo): conjugar con diag(1,-1,1).
      _q.copy(e.rig.quaternion).invert();
      _m.makeRotationFromQuaternion(_q);
      const t = _m.elements;
      const css = [t[0], -t[1], t[2], 0, -t[4], t[5], -t[6], 0, t[8], -t[9], t[10], 0, 0, 0, 0, 1];
      el.style.transform = `matrix3d(${css.join(',')})`;
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    const off = e.rig.onChange(schedule);
    return () => {
      off();
      cancelAnimationFrame(raf);
    };
  }, [ready, session]);

  return (
    <div className="viewcube" data-uncalibrated={!verified} aria-label="Cubo de orientación">
      <div className="viewcube-scene">
        <div className="viewcube-body" ref={cubeRef}>
          {FACES.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`cube-face ${f.cls}`}
              aria-label={`Vista ${f.name.toLowerCase()}${verified ? '' : ' (orientación sin calibrar)'}`}
              disabled={!hasModel}
              tabIndex={hasModel ? 0 : -1}
              onClick={() => session.goToView(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
