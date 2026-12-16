import { Download, Link2, Link2Off, Trash2, Upload } from 'lucide-react';
import { useRef } from 'react';
import { useSessionObj, useSessionState } from '../../app/useSession';
import { formatLength } from '../../core/orientation';
import { useUI } from '../../state/ui';
import { Button, Section, Slider, Switch } from '../controls';

const AXES = [
  { k: 'x', label: 'Eje X (lateral)' },
  { k: 'y', label: 'Eje Y (vertical)' },
  { k: 'z', label: 'Eje Z (anteroposterior)' },
] as const;

export function ToolsPanel() {
  const session = useSessionObj();
  const info = useSessionState((s) => s.info);
  const clip = useSessionState((s) => s.clip);
  const markers = useSessionState((s) => s.markers);
  const measurements = useSessionState((s) => s.measurements);
  const units = useSessionState((s) => s.units);
  const compare = useUI((s) => s.compare);
  const sync = useUI((s) => s.syncCameras);
  const fileRef = useRef<HTMLInputElement>(null);
  if (!info) return <p className="panel-empty">Abre un modelo para usar las herramientas.</p>;

  const setAxis = (k: 'x' | 'y' | 'z', patch: Partial<(typeof clip.axes)['x']>) =>
    session.setClip((c) => ({ ...c, axes: { ...c.axes, [k]: { ...c.axes[k], ...patch } } }));

  return (
    <div className="panel-body">
      <Section title="Sección">
        <Switch label="Plano de sección" hint="Corte visual; no modifica el modelo" checked={clip.enabled} onChange={(v) => session.setClip({ enabled: v })} testId="clip-enabled" />
        {clip.enabled &&
          AXES.map(({ k, label }) => (
            <div key={k} className="axis-block">
              <Switch label={label} checked={clip.axes[k].on} onChange={(v) => setAxis(k, { on: v })} testId={`clip-${k}`} />
              {clip.axes[k].on && (
                <>
                  <Slider label="Posición" value={clip.axes[k].t} min={0} max={1} step={0.005} format={(v) => `${Math.round(v * 100)} %`} onChange={(v) => setAxis(k, { t: v })} testId={`clip-${k}-pos`} />
                  <Switch label="Invertir lado" checked={clip.axes[k].flip} onChange={(v) => setAxis(k, { flip: v })} />
                </>
              )}
            </div>
          ))}
        {clip.enabled && <p className="panel-note">Los planos siguen el marco de la escena. La sección es visual: no genera tapas ni medidas.</p>}
      </Section>

      <Section title="Mediciones" aside={measurements.length ? <button type="button" className="link" onClick={() => session.clearAnnotations()}>Borrar todo</button> : undefined}>
        {!units?.verified && <p className="panel-note warn">Unidad sin verificar: las distancias se muestran en unidades del archivo (u). Confírmala en el panel Modelo.</p>}
        {measurements.length === 0 ? (
          <p className="panel-note">Usa la herramienta Medir y haz clic en dos puntos. Es una distancia recta entre puntos de la malla, no un diagnóstico.</p>
        ) : (
          <ul className="list">
            {measurements.map((m, i) => {
              const d = Math.hypot(m.a[0] - m.b[0], m.a[1] - m.b[1], m.a[2] - m.b[2]);
              return (
                <li key={m.id}>
                  <span>Distancia {i + 1}</span>
                  <b className="num">{units ? formatLength(d, units) : d.toFixed(3)}</b>
                  <button type="button" className="mini-x" aria-label={`Eliminar distancia ${i + 1}`} onClick={() => session.removeMeasurement(m.id)}><Trash2 size={13} /></button>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="Marcadores">
        {markers.length === 0 ? (
          <p className="panel-note">Usa la herramienta Marcador y haz clic sobre la superficie.</p>
        ) : (
          <ul className="list">
            {markers.map((m) => (
              <li key={m.id}>
                <input className="text-in" aria-label="Nombre del marcador" value={m.label} maxLength={60} onChange={(e) => session.renameMarker(m.id, e.target.value)} />
                <button type="button" className="mini-x" aria-label={`Eliminar ${m.label}`} onClick={() => session.removeMarker(m.id)}><Trash2 size={13} /></button>
              </li>
            ))}
          </ul>
        )}
        <p className="panel-note">Los marcadores existen solo en esta sesión y no se guardan.</p>
      </Section>

      {compare && (
        <Section title="Comparación">
          <Switch label="Sincronizar cámaras" checked={sync} onChange={(v) => useUI.getState().set({ syncCameras: v })} testId="sync-cameras" />
          <p className="panel-note">
            {sync ? <Link2 size={12} aria-hidden="true" /> : <Link2Off size={12} aria-hidden="true" />} Lado a lado sin alineación: no se superponen los modelos porque no hay un registro validado entre ellos.
          </p>
        </Section>
      )}

      <Section title="Estado de la vista" defaultOpen={false}>
        <div className="btn-row">
          <Button small icon={Download} onClick={() => {
            const blob = new Blob([session.exportViewState()], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'dentivisual-vista.json';
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1500);
          }}>Exportar</Button>
          <Button small icon={Upload} onClick={() => fileRef.current?.click()}>Importar</Button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f || f.size > 512 * 1024) return;
            const ok = session.importViewState(await f.text());
            useUI.getState().toast(ok ? 'success' : 'error', ok ? 'Vista aplicada' : 'El archivo de vista no es válido');
          }} />
        </div>
        <p className="panel-note">Guarda cámara, modo y sección. No incluye el modelo ni datos del paciente.</p>
      </Section>
    </div>
  );
}
