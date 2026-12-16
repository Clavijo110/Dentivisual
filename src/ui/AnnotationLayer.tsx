import { useEffect, useRef } from 'react';
import { useSessionObj, useSessionState } from '../app/useSession';
import { formatLength } from '../core/orientation';

/** Etiquetas HTML ancladas a puntos 3D. Se posicionan con transform directo (sin re-render de React). */
export function AnnotationLayer() {
  const session = useSessionObj();
  const markers = useSessionState((s) => s.markers);
  const measurements = useSessionState((s) => s.measurements);
  const units = useSessionState((s) => s.units);
  const ready = useSessionState((s) => s.engineReady);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const e = session.engine;
    if (!ready || !e) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const host = root.current;
      if (!host) return;
      host.querySelectorAll<HTMLElement>('[data-anchor]').forEach((el) => {
        const [a, b] = el.dataset.anchor!.split('|').map((s) => s.split(',').map(Number) as [number, number, number]);
        const pa = e.project(a);
        let x = pa.x;
        let y = pa.y;
        let vis = pa.visible;
        if (b) {
          const pb = e.project(b);
          x = (pa.x + pb.x) / 2;
          y = (pa.y + pb.y) / 2;
          vis = pa.visible && pb.visible;
        }
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        el.style.display = vis ? '' : 'none';
      });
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
  }, [ready, session, markers, measurements]);

  if (!markers.length && !measurements.length) return null;
  return (
    <div className="annot-layer" ref={root} aria-hidden="true">
      {markers.map((m) => (
        <span key={m.id} className="annot annot-marker" data-anchor={m.local.join(',')}>
          {m.label}
        </span>
      ))}
      {measurements.map((m) => {
        const d = Math.hypot(m.a[0] - m.b[0], m.a[1] - m.b[1], m.a[2] - m.b[2]);
        return (
          <span key={m.id} className="annot annot-measure" data-anchor={`${m.a.join(',')}|${m.b.join(',')}`}>
            {units ? formatLength(d, units) : d.toFixed(3)}
          </span>
        );
      })}
    </div>
  );
}
