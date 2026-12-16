import { describe, expect, it } from 'vitest';
import {
  AXES,
  applyMetadata,
  axesCompatible,
  defaultOrientation,
  formatLength,
  orientationMatrix,
  parseProviderMetadata,
} from '../../src/core/orientation';
import { VIEW_PRESETS } from '../../src/core/views';
import { AutoTuner, PROFILES, computePixelRatio, estimateStartLevel } from '../../src/engine/quality';
import { isValidViewState, quaternionForPreset } from '../../src/engine/CameraRig';
import { Vector3 } from 'three';

describe('orientación', () => {
  it('la matriz lleva up→+Y y front→+Z para cualquier par compatible', () => {
    for (const up of AXES)
      for (const front of AXES) {
        if (!axesCompatible(up, front)) continue;
        const m = orientationMatrix({ up, front });
        const apply = (v: number[]) => [0, 1, 2].map((r) => m[r * 3] * v[0] + m[r * 3 + 1] * v[1] + m[r * 3 + 2] * v[2]);
        const axis = (a: string) => {
          const s = a[0] === '-' ? -1 : 1;
          const i = 'XYZ'.indexOf(a[1]);
          const v = [0, 0, 0];
          v[i] = s;
          return v;
        };
        expect(apply(axis(up)).map(Math.round)).toEqual([0, 1, 0]);
        expect(apply(axis(front)).map(Math.round)).toEqual([0, 0, 1]);
      }
  });

  it('rechaza ejes paralelos', () => {
    expect(axesCompatible('+Y', '-Y')).toBe(false);
    expect(() => orientationMatrix({ up: '+Z', front: '-Z' })).toThrow();
  });

  it('por defecto la orientación NO está verificada', () => {
    for (const f of ['glb', 'gltf', 'stl', 'obj', 'ply'] as const) expect(defaultOrientation(f).verified).toBe(false);
  });

  it('solo los metadatos válidos del proveedor verifican orientación y unidades', () => {
    const ok = applyMetadata('stl', parseProviderMetadata({ orientation: { up: '+Z', front: '-Y' }, units: 'mm' }));
    expect(ok.orientation).toMatchObject({ verified: true, source: 'metadata' });
    expect(ok.units).toMatchObject({ unit: 'mm', verified: true });
    const bad = applyMetadata('stl', parseProviderMetadata({ orientation: { up: '+Z', front: '+Z' }, units: 'pulgadas' }));
    expect(bad.orientation.verified).toBe(false);
    expect(bad.units.verified).toBe(false);
    expect(parseProviderMetadata('texto')).toBeNull();
    expect(parseProviderMetadata({ categories: { a: 'x'.repeat(200) } })?.categories).toEqual({});
  });

  it('las longitudes solo llevan unidad física si está verificada', () => {
    expect(formatLength(12.5, { unit: 'mm', verified: true, source: 'metadata' })).toBe('12.5 mm');
    expect(formatLength(12.5, { unit: 'mm', verified: false, source: 'manual' })).toContain('sin verificar');
    expect(formatLength(3, { unit: 'cm', verified: true, source: 'manual' })).toBe('30 mm');
    expect(formatLength(2, { unit: 'unknown', verified: false, source: 'default' })).toContain('sin verificar');
  });
});

describe('perspectivas predefinidas', () => {
  it('existen las 10 vistas con cuaterniones ortonormales y apuntando hacia el objetivo', () => {
    expect(VIEW_PRESETS).toHaveLength(10);
    for (const v of VIEW_PRESETS) {
      const q = quaternionForPreset(v);
      expect(q.length()).toBeCloseTo(1, 6);
      const back = new Vector3(0, 0, 1).applyQuaternion(q);
      expect(back.distanceTo(new Vector3(...v.dir).normalize())).toBeLessThan(1e-6);
      const up = new Vector3(0, 1, 0).applyQuaternion(q);
      expect(up.dot(new Vector3(...v.dir))).toBeCloseTo(0, 5); // ortogonal a la dirección de vista
    }
  });

  it('solo la isométrica no depende de orientación anatómica', () => {
    expect(VIEW_PRESETS.filter((v) => !v.anatomical).map((v) => v.id)).toEqual(['isometric']);
  });

  it('valida estados de vista externos', () => {
    const ok = { v: 1, target: [0, 0, 0], distance: 5, quaternion: [0, 0, 0, 1], mode: 'perspective' };
    expect(isValidViewState(ok)).toBe(true);
    expect(isValidViewState({ ...ok, distance: NaN })).toBe(false);
    expect(isValidViewState({ ...ok, target: [0, 0] })).toBe(false);
    expect(isValidViewState({ ...ok, mode: 'x' })).toBe(false);
    expect(isValidViewState(null)).toBe(false);
  });
});

describe('calidad adaptativa', () => {
  it('los perfiles escalan en resolución y efectos', () => {
    expect(PROFILES.performance.dprMax).toBeLessThan(PROFILES.balanced.dprMax);
    expect(PROFILES.balanced.dprMax).toBeLessThan(PROFILES.high.dprMax);
    expect(PROFILES.performance.shadows).toBe('off');
    expect(PROFILES.high.ambientOcclusion).toBe(true);
  });

  it('estima nivel inicial según dispositivo (render por software → rendimiento)', () => {
    expect(estimateStartLevel({ gpu: 'Google SwiftShader' })).toBe('performance');
    expect(estimateStartLevel({ cores: 12, gpu: 'NVIDIA GeForce RTX 3060' })).toBe('high');
    expect(estimateStartLevel({ cores: 4, coarsePointer: true, memoryGb: 2 })).toBe('performance');
  });

  it('baja de nivel con saturación sostenida y no oscila', () => {
    const t = new AutoTuner('high', 'high', 0);
    let now = 10_000;
    let changed: string | null = null;
    for (let i = 0; i < 200 && !changed; i++) {
      now += 40;
      changed = t.sample(40, now);
    }
    expect(changed).toBe('balanced');
    // Tras un descenso inmediato no debe volver a subir antes de pasar un tiempo prudencial.
    let up = false;
    for (let i = 0; i < 400; i++) {
      now += 8;
      if (t.sample(8, now) === 'high') up = true;
    }
    expect(up).toBe(false);
  });

  it('sube solo tras estabilidad prolongada y se bloquea si debe revertir', () => {
    const t = new AutoTuner('performance', 'high', 0);
    let now = 0;
    let level: string | null = null;
    for (let i = 0; i < 4000 && !level; i++) {
      now += 8;
      level = t.sample(8, now);
    }
    expect(level).toBe('balanced');
    expect(now).toBeGreaterThanOrEqual(15_000);
    // Revertir una vez bloquea la subida durante un minuto.
    for (let i = 0; i < 400; i++) {
      now += 40;
      if (t.sample(40, now) === 'performance') break;
    }
    expect(t.profile).toBe('performance');
    let again = false;
    for (let i = 0; i < 1500; i++) {
      now += 8;
      if (t.sample(8, now) === 'balanced') again = true;
    }
    expect(again).toBe(false);
  });

  it('ignora pausas de pestaña oculta como muestras', () => {
    const t = new AutoTuner('high', 'high', 0);
    for (let i = 0; i < 100; i++) expect(t.sample(5000, i * 5000)).toBeNull();
    expect(t.profile).toBe('high');
  });

  it('limita el número máximo de píxeles', () => {
    const pr = computePixelRatio({ devicePixelRatio: 3, dprMax: 3, scale: 1, cssWidth: 3840, cssHeight: 2160 });
    expect(3840 * 2160 * pr * pr).toBeLessThanOrEqual(8_300_001);
    expect(computePixelRatio({ devicePixelRatio: 2, dprMax: 1, scale: 1, cssWidth: 800, cssHeight: 600 })).toBe(1);
    expect(computePixelRatio({ devicePixelRatio: 2, dprMax: 2, scale: 0.5, cssWidth: 800, cssHeight: 600 })).toBe(1);
  });
});
