import { useSessionState } from '../../app/useSession';
import { usePrefs } from '../../state/prefs';
import { PROFILES } from '../../engine/quality';
import type { QualityProfileId } from '../../core/types';
import { Button, Section, Segmented, Select, Slider, Switch } from '../controls';

const PROFILE_OPTS: Array<{ value: QualityProfileId; label: string; hint: string }> = [
  { value: 'performance', label: 'Rendimiento', hint: 'Prioriza fluidez en equipos modestos' },
  { value: 'balanced', label: 'Equilibrado', hint: 'Calidad y fluidez' },
  { value: 'high', label: 'Alta calidad', hint: 'Máxima apariencia dentro de límites razonables' },
  { value: 'auto', label: 'Automático', hint: 'Se adapta al dispositivo y a la fluidez observada' },
];
const PROFILE_NAME: Record<string, string> = { performance: 'Rendimiento', balanced: 'Equilibrado', high: 'Alta calidad' };

export function GraphicsPanel() {
  const p = usePrefs();
  const profile = useSessionState((s) => s.profile) as 'performance' | 'balanced' | 'high';
  const eff = { ...PROFILES[profile], ...p.qualityOverrides };
  const setOv = (o: Partial<typeof eff>) => p.set({ qualityOverrides: { ...p.qualityOverrides, ...o } });

  return (
    <div className="panel-body">
      <Section title="Calidad gráfica">
        <Segmented label="Perfil de calidad" value={p.quality} options={PROFILE_OPTS} onChange={(v) => p.set({ quality: v, qualityOverrides: {} })} columns={2} testId="quality-profile" />
        <p className="panel-note" data-testid="quality-active">
          {p.quality === 'auto' ? `Automático: ahora usa «${PROFILE_NAME[profile]}». Cambia con cautela, solo si la fluidez lo exige.` : PROFILE_OPTS.find((o) => o.value === p.quality)?.hint}
        </p>
        <p className="panel-note">La calidad nunca reduce la geometría del modelo: solo cambia resolución y efectos de dibujo.</p>
      </Section>

      <Section title="Ajuste manual" defaultOpen={false} aside={Object.keys(p.qualityOverrides).length ? <button type="button" className="link" onClick={() => p.set({ qualityOverrides: {} })}>Volver al perfil</button> : undefined}>
        <Select label="Resolución máxima" value={String(eff.dprMax)} onChange={(v) => setOv({ dprMax: parseFloat(v) })} options={[{ value: '1', label: '1× (más rápido)' }, { value: '1.5', label: '1,5×' }, { value: '2', label: '2×' }, { value: '2.5', label: '2,5× (más nítido)' }]} testId="dpr" />
        <Select label="Resolución al mover" value={String(eff.interactionScale)} onChange={(v) => setOv({ interactionScale: parseFloat(v) })} options={[{ value: '1', label: 'Sin reducción' }, { value: '0.85', label: '85 %' }, { value: '0.7', label: '70 %' }, { value: '0.55', label: '55 %' }]} />
        <Select label="Sombras" value={eff.shadows} onChange={(v) => setOv({ shadows: v })} options={[{ value: 'off', label: 'Desactivadas' }, { value: 'soft', label: 'Suaves' }, { value: 'high', label: 'Alta resolución' }]} />
        <Switch label="Suavizado de bordes (MSAA)" checked={eff.antialias} onChange={(v) => setOv({ antialias: v })} />
        <Switch label="Oclusión ambiental" hint="Efecto de presentación; no es medible" checked={eff.ambientOcclusion} onChange={(v) => setOv({ ambientOcclusion: v })} testId="ao" />
        <p className="panel-note">Las sombras solo se dibujan con iluminación de estudio.</p>
      </Section>

      <Section title="Escena">
        <Segmented
          label="Iluminación" caption="Iluminación"
          value={p.lighting}
          options={[
            { value: 'camera', label: 'Sigue a la cámara', hint: 'El detalle se lee igual al girar el modelo' },
            { value: 'studio', label: 'Estudio fijo', hint: 'Luces fijas en el espacio; permite sombras' },
          ]}
          onChange={(v) => p.set({ lighting: v })}
          testId="lighting"
        />
        <Switch label="Plano de suelo y sombra" checked={p.ground} onChange={(v) => p.set({ ground: v })} />
        <Switch label="Rejilla de referencia" checked={p.grid} onChange={(v) => p.set({ grid: v })} />
        <Segmented label="Mapeo de tonos" caption="Mapeo de tonos" value={p.tone} options={[{ value: 'neutral', label: 'Neutro (fiel)', hint: 'Conserva el color base' }, { value: 'aces', label: 'Cinematográfico' }]} onChange={(v) => p.set({ tone: v })} />
      </Section>

      <Section title="Navegación">
        <Segmented label="Rotación" caption="Rotación" value={p.rotationMode} options={[{ value: 'free', label: 'Libre', hint: 'Gira en cualquier dirección' }, { value: 'turntable', label: 'Plato giratorio', hint: 'Mantiene la vertical' }]} onChange={(v) => p.set({ rotationMode: v })} testId="rotation-mode" />
        <Slider label="Sensibilidad de rotación" value={p.rotateSensitivity} min={0.25} max={2.5} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => p.set({ rotateSensitivity: v })} />
        <Slider label="Sensibilidad de zoom" value={p.zoomSensitivity} min={0.25} max={2.5} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => p.set({ zoomSensitivity: v })} />
        <Slider label="Sensibilidad de desplazamiento" value={p.panSensitivity} min={0.25} max={2.5} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => p.set({ panSensitivity: v })} />
        <Slider label="Límite de aproximación" value={p.approachLimit} min={0.01} max={0.2} step={0.005} format={(v) => `${(v * 100).toFixed(1)} % del radio`} onChange={(v) => p.set({ approachLimit: v })} />
        <Switch label="Conservar la vista al cambiar de modelo" hint="Útil para comparar modelos desde el mismo ángulo" checked={p.keepView} onChange={(v) => p.set({ keepView: v })} testId="keep-view" />
        <Switch label="Mostrar el mapa dental sobre el visor" checked={p.showToothMap} onChange={(v) => p.set({ showToothMap: v })} />
        <Switch label="Inercia al soltar" checked={p.inertia} onChange={(v) => p.set({ inertia: v })} />
        <Segmented label="Animaciones" caption="Animaciones" value={p.motion} options={[{ value: 'system', label: 'Sistema', hint: 'Respeta la preferencia del sistema operativo' }, { value: 'reduced', label: 'Reducidas' }, { value: 'full', label: 'Completas' }]} onChange={(v) => p.set({ motion: v })} />
      </Section>

      <Section title="Diagnóstico" defaultOpen={false}>
        <Switch label="Mostrar fotogramas por segundo" checked={p.showStats} onChange={(v) => p.set({ showStats: v })} testId="show-stats" />
        <div className="panel-tools"><Button small onClick={() => p.reset()}>Restablecer ajustes</Button></div>
      </Section>
    </div>
  );
}
