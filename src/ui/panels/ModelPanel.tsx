import { TriangleAlert } from 'lucide-react';
import { useSessionObj, useSessionState } from '../../app/useSession';
import { AXES } from '../../core/orientation';
import type { Axis, LengthUnit } from '../../core/types';
import { usePrefs } from '../../state/prefs';
import { Button, Section, Switch, fmtBytes, fmtInt } from '../controls';

const AXIS_LABEL: Record<Axis, string> = { '+X': '+X', '-X': '−X', '+Y': '+Y', '-Y': '−Y', '+Z': '+Z', '-Z': '−Z' };

export function ModelPanel() {
  const session = useSessionObj();
  const info = useSessionState((s) => s.info);
  const ori = useSessionState((s) => s.orientation);
  const units = useSessionState((s) => s.units);
  const remember = usePrefs((p) => p.rememberModel);
  if (!info || !ori || !units) return <p className="panel-empty">Abre un modelo para ver su información.</p>;
  const st = info.stats;
  const dims = st.size.map((v) => (v >= 100 ? v.toFixed(1) : v.toFixed(2)));

  const sameAxis = (a: Axis, b: Axis) => a[1] === b[1];

  return (
    <div className="panel-body">
      <Section title="Archivo">
        <dl className="kv">
          <dt>Nombre</dt><dd title={info.name}>{info.name}</dd>
          <dt>Formato</dt><dd>{info.format.toUpperCase()}</dd>
          <dt>Tamaño</dt><dd className="num">{fmtBytes(info.bytes)}</dd>
          <dt>Triángulos</dt><dd className="num" data-testid="stat-tris">{fmtInt(st.triangles)}</dd>
          <dt>Vértices</dt><dd className="num">{fmtInt(st.vertices)}</dd>
          <dt>Mallas</dt><dd className="num">{fmtInt(st.meshes)}</dd>
          <dt>Materiales</dt><dd className="num">{fmtInt(st.materials)}</dd>
          <dt>Texturas</dt><dd className="num">{fmtInt(st.textures)}</dd>
          <dt>Colores por vértice</dt><dd>{st.hasVertexColors ? 'Sí' : 'No'}</dd>
          <dt>Dimensiones (u)</dt><dd className="num">{dims.join(' × ')}</dd>
        </dl>
      </Section>

      <Section title="Orientación">
        <p className={`panel-note ${ori.verified ? '' : 'warn'}`}>
          {ori.verified
            ? `Orientación confirmada (${ori.source === 'metadata' ? 'metadatos del proveedor' : 'ajuste manual'}).`
            : 'Sin verificar. Las vistas anatómicas solo son aproximadas hasta indicar qué ejes del archivo son «superior» y «anterior».'}
        </p>
        <div className="two-col">
          <label className="field">
            <span className="field-label">Eje superior</span>
            <select className="select" value={ori.up} data-testid="axis-up" onChange={(e) => {
              const up = e.target.value as Axis;
              const front = sameAxis(up, ori.front) ? AXES.find((a) => !sameAxis(a, up))! : ori.front;
              session.setOrientation(up, front);
            }}>
              {AXES.map((a) => <option key={a} value={a}>{AXIS_LABEL[a]}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="field-label">Eje anterior</span>
            <select className="select" value={ori.front} data-testid="axis-front" onChange={(e) => {
              const front = e.target.value as Axis;
              const up = sameAxis(front, ori.up) ? AXES.find((a) => !sameAxis(a, front))! : ori.up;
              session.setOrientation(up, front);
            }}>
              {AXES.map((a) => <option key={a} value={a}>{AXIS_LABEL[a]}</option>)}
            </select>
          </label>
        </div>
        <Switch label="Confirmo esta orientación" checked={ori.verified} onChange={(v) => session.verifyOrientation(v)} testId="verify-orientation" />
        <p className="panel-note">«Anterior» es hacia donde mira el paciente; el lado izquierdo del paciente queda a +X de la escena.</p>
      </Section>

      <Section title="Unidades y escala">
        <label className="field">
          <span className="field-label">Unidad de longitud del archivo</span>
          <select className="select" value={units.unit} data-testid="unit-select" onChange={(e) => session.setUnits(e.target.value as LengthUnit, false)}>
            <option value="unknown">Desconocida</option>
            <option value="mm">Milímetros</option>
            <option value="cm">Centímetros</option>
            <option value="m">Metros</option>
          </select>
        </label>
        <Switch label="Confirmo esta unidad" checked={units.verified} disabled={units.unit === 'unknown'} onChange={(v) => session.setUnits(units.unit, v)} testId="verify-units" />
        <p className="panel-note">{units.verified ? 'Las distancias se muestran en unidades físicas.' : 'Sin unidad verificada, las distancias se expresan en unidades del archivo.'}</p>
      </Section>

      {info.warnings.length > 0 && (
        <Section title="Avisos">
          <ul className="warn-list">
            {info.warnings.map((w, i) => (
              <li key={i}><TriangleAlert size={13} aria-hidden="true" />{w}</li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Almacenamiento">
        <Switch
          label="Recordar el modelo al recargar"
          hint="Se guarda solo en este navegador y dispositivo; no se envía a ningún servidor"
          checked={remember}
          onChange={(v) => usePrefs.getState().set({ rememberModel: v })}
          testId="remember-model"
        />
        <p className="panel-note">Si el modelo contiene datos de un paciente, quítalo al terminar: «Quitar modelo» lo borra también de este dispositivo.</p>
      </Section>
      <div className="panel-tools">
        <Button small variant="danger" onClick={() => session.clearModel()} testId="close-model">Quitar modelo</Button>
      </div>
    </div>
  );
}
