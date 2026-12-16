import { useSessionObj, useSessionState } from '../../app/useSession';
import type { DisplayMode } from '../../core/types';
import { usePrefs } from '../../state/prefs';
import { BACKGROUNDS, type BackgroundId } from '../../engine/ViewerEngine';
import { Button, Section, Segmented, Slider } from '../controls';

const BG_LABEL: Record<BackgroundId, string> = { graphite: 'Grafito', black: 'Negro', slate: 'Pizarra', light: 'Gris claro', white: 'Blanco' };

export function AppearancePanel() {
  const session = useSessionObj();
  const info = useSessionState((s) => s.info);
  const mode = useSessionState((s) => s.displayMode);
  const opacity = useSessionState((s) => s.globalOpacity);
  const prefs = usePrefs();
  if (!info) return <p className="panel-empty">Abre un modelo para cambiar su visualización.</p>;
  const hasOriginal = info.stats.hasTextures || info.stats.hasVertexColors || info.format === 'glb' || info.format === 'gltf';

  const modes: Array<{ value: DisplayMode; label: string; hint: string; disabled?: boolean }> = [
    { value: 'original', label: 'Original', hint: hasOriginal ? 'Materiales, colores y texturas del archivo' : 'El archivo no incluye materiales propios: se usa un material neutro' },
    { value: 'solid', label: 'Sólido', hint: 'Color uniforme y mate para estudiar la forma' },
    { value: 'neutral', label: 'Anatómico neutro', hint: 'Material neutro que resalta el detalle superficial' },
    { value: 'wireframe', label: 'Malla', hint: 'Estructura poligonal' },
    { value: 'normals', label: 'Normales', hint: 'Dirección de la superficie codificada en color (técnico)' },
  ];

  return (
    <div className="panel-body">
      <Section title="Modo de visualización">
        <Segmented label="Modo de visualización" caption="Modo" value={mode} options={modes} onChange={(m) => session.setDisplayMode(m)} columns={2} testId="display-mode" />
        <p className="panel-note">Cambia solo cómo se dibuja. La geometría del archivo no se altera.</p>
      </Section>
      <Section title="Transparencia">
        <Slider label="Transparencia global" value={1 - opacity} min={0} max={0.95} step={0.01} format={(v) => `${Math.round(v * 100)} %`} onChange={(v) => session.setGlobalOpacity(1 - v)} testId="global-transparency" />
      </Section>
      <Section title="Superficie">
        <Segmented
          label="Sombreado" caption="Sombreado"
          value={prefs.shading}
          options={[
            { value: 'smooth', label: 'Suave', hint: 'Normales interpoladas' },
            { value: 'faceted', label: 'Facetado', hint: 'Cada triángulo con su propia normal; útil para ver la malla real' },
          ]}
          onChange={(v) => prefs.set({ shading: v })}
          testId="shading"
        />
      </Section>
      <Section title="Fondo">
        <div className="swatches" role="radiogroup" aria-label="Fondo del visor">
          {(Object.keys(BACKGROUNDS) as BackgroundId[]).map((b) => (
            <button key={b} type="button" role="radio" aria-checked={prefs.background === b} className={`swatch swatch-lg ${prefs.background === b ? 'is-on' : ''}`} style={{ background: BACKGROUNDS[b] }} aria-label={`Fondo ${BG_LABEL[b]}`} title={BG_LABEL[b]} onClick={() => prefs.set({ background: b })} data-bg={b} />
          ))}
        </div>
      </Section>
      <div className="panel-tools">
        <Button small onClick={() => session.resetAppearance()}>Restablecer apariencia</Button>
      </div>
    </div>
  );
}
