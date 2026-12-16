import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { LightingMode, QualityProfileId, RotationMode, ShadingMode } from '../core/types';
import type { BackgroundId } from '../engine/ViewerEngine';
import type { QualitySettings } from '../engine/quality';

export interface Prefs {
  quality: QualityProfileId;
  qualityOverrides: Partial<QualitySettings>;
  background: BackgroundId;
  lighting: LightingMode;
  ground: boolean;
  grid: boolean;
  tone: 'neutral' | 'aces';
  shading: ShadingMode;
  rotationMode: RotationMode;
  rotateSensitivity: number;
  panSensitivity: number;
  zoomSensitivity: number;
  inertia: boolean;
  approachLimit: number;
  keepView: boolean;
  rememberModel: boolean;
  showToothMap: boolean;
  showStats: boolean;
  motion: 'system' | 'reduced' | 'full';
}

export const DEFAULT_PREFS: Prefs = {
  quality: 'auto',
  qualityOverrides: {},
  background: 'graphite',
  lighting: 'camera',
  ground: false,
  grid: false,
  tone: 'neutral',
  shading: 'smooth',
  rotationMode: 'free',
  rotateSensitivity: 1,
  panSensitivity: 1,
  zoomSensitivity: 1,
  inertia: true,
  approachLimit: 0.04,
  keepView: false,
  rememberModel: true,
  showToothMap: true,
  showStats: false,
  motion: 'system',
};

interface PrefsStore extends Prefs {
  set: (patch: Partial<Prefs>) => void;
  reset: () => void;
}

export const usePrefs = create<PrefsStore>()(
  persist(
    (set) => ({
      ...DEFAULT_PREFS,
      set: (patch) => set(patch),
      reset: () => set({ ...DEFAULT_PREFS }),
    }),
    {
      name: 'dentivisual:prefs:v1',
      version: 1,
      // Solo preferencias de visualización; nunca nombres de archivo ni datos de modelos.
      partialize: (s) => {
        const { set: _s, reset: _r, ...rest } = s;
        void _s;
        void _r;
        return rest;
      },
      merge: (persisted, current) => ({ ...current, ...sanitize(persisted as Partial<Prefs> | undefined) }),
    },
  ),
);

function sanitize(p: Partial<Prefs> | undefined): Partial<Prefs> {
  if (!p || typeof p !== 'object') return {};
  const out: Partial<Prefs> = {};
  const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && v >= lo && v <= hi ? v : undefined);
  if (['performance', 'balanced', 'high', 'auto'].includes(p.quality as string)) out.quality = p.quality;
  if (['graphite', 'black', 'slate', 'light', 'white'].includes(p.background as string)) out.background = p.background;
  if (['camera', 'studio'].includes(p.lighting as string)) out.lighting = p.lighting;
  if (['smooth', 'faceted'].includes(p.shading as string)) out.shading = p.shading;
  if (['free', 'turntable'].includes(p.rotationMode as string)) out.rotationMode = p.rotationMode;
  if (['neutral', 'aces'].includes(p.tone as string)) out.tone = p.tone;
  if (['system', 'reduced', 'full'].includes(p.motion as string)) out.motion = p.motion;
  for (const k of ['ground', 'grid', 'inertia', 'showStats', 'keepView', 'rememberModel', 'showToothMap'] as const) if (typeof p[k] === 'boolean') out[k] = p[k];
  for (const [k, lo, hi] of [
    ['rotateSensitivity', 0.2, 3],
    ['panSensitivity', 0.2, 3],
    ['zoomSensitivity', 0.2, 3],
    ['approachLimit', 0.005, 0.3],
  ] as const) {
    const v = num(p[k], lo, hi);
    if (v !== undefined) out[k] = v;
  }
  const o = p.qualityOverrides;
  if (o && typeof o === 'object') {
    const q: Partial<QualitySettings> = {};
    const d = num(o.dprMax, 0.5, 3);
    if (d !== undefined) q.dprMax = d;
    if (typeof o.antialias === 'boolean') q.antialias = o.antialias;
    if (typeof o.ambientOcclusion === 'boolean') q.ambientOcclusion = o.ambientOcclusion;
    if (['off', 'soft', 'high'].includes(o.shadows as string)) q.shadows = o.shadows;
    const i = num(o.interactionScale, 0.4, 1);
    if (i !== undefined) q.interactionScale = i;
    out.qualityOverrides = q;
  }
  return out;
}

export function prefersReducedMotion(motion: Prefs['motion']): boolean {
  if (motion === 'reduced') return true;
  if (motion === 'full') return false;
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
