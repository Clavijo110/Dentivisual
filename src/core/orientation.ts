import { isValidFdi } from './teeth';
import { parsePlan } from './plan';
import type { Axis, ModelFormat, OrientationProfile, UnitsInfo, ProviderMetadata } from './types';

/**
 * Marco de escena (fijo): +Y = superior, +Z = anterior (frente del paciente), +X = lado izquierdo del paciente.
 * El archivo puede venir en cualquier marco; `OrientationProfile` describe qué ejes del archivo
 * son "superior" y "anterior". Nada se asume como verificado sin metadatos o ajuste manual.
 */

const AXIS_VEC: Record<Axis, [number, number, number]> = {
  '+X': [1, 0, 0],
  '-X': [-1, 0, 0],
  '+Y': [0, 1, 0],
  '-Y': [0, -1, 0],
  '+Z': [0, 0, 1],
  '-Z': [0, 0, -1],
};

export const AXES: Axis[] = ['+X', '-X', '+Y', '-Y', '+Z', '-Z'];

export function isAxis(v: unknown): v is Axis {
  return typeof v === 'string' && (AXES as string[]).includes(v);
}

export function axisVec(a: Axis): [number, number, number] {
  return AXIS_VEC[a];
}

/** Dos ejes son compatibles si no son paralelos (no pueden definir un marco). */
export function axesCompatible(up: Axis, front: Axis): boolean {
  return up[1] !== front[1];
}

function cross(a: number[], b: number[]): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/**
 * Matriz 3x3 (fila-mayor, 9 números) que lleva el marco del archivo al marco de escena.
 * Las filas son los ejes (lateral, superior, anterior) del archivo expresados en el marco del archivo.
 */
export function orientationMatrix(o: Pick<OrientationProfile, 'up' | 'front'>): number[] {
  if (!axesCompatible(o.up, o.front)) throw new Error('Ejes de orientación paralelos');
  const u = AXIS_VEC[o.up];
  const f = AXIS_VEC[o.front];
  const side = cross(u, f); // = up × front → +X de escena
  return [...side, ...u, ...f];
}

export function defaultOrientation(format: ModelFormat): OrientationProfile {
  // glTF define +Y arriba, +Z frente. STL/OBJ/PLY no definen nada: lo habitual en CAD/escáneres es Z arriba.
  if (format === 'glb' || format === 'gltf') {
    return { up: '+Y', front: '+Z', verified: false, source: 'default' };
  }
  return { up: '+Z', front: '-Y', verified: false, source: 'default' };
}

export function defaultUnits(): UnitsInfo {
  return { unit: 'unknown', verified: false, source: 'default' };
}

export const UNIT_TO_MM: Record<'mm' | 'cm' | 'm', number> = { mm: 1, cm: 10, m: 1000 };

export function applyMetadata(
  format: ModelFormat,
  meta: ProviderMetadata | null | undefined,
): { orientation: OrientationProfile; units: UnitsInfo } {
  let orientation = defaultOrientation(format);
  let units = defaultUnits();
  if (meta) {
    const o = meta.orientation;
    if (o && isAxis(o.up) && isAxis(o.front) && axesCompatible(o.up, o.front)) {
      orientation = { up: o.up, front: o.front, verified: true, source: 'metadata' };
    }
    if (meta.units && meta.units in UNIT_TO_MM) {
      units = { unit: meta.units, verified: true, source: 'metadata' };
    }
  }
  return { orientation, units };
}

/** Valida y normaliza metadatos externos (no confiables). */
export function parseProviderMetadata(raw: unknown): ProviderMetadata | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const out: ProviderMetadata = {};
  const o = r.orientation as Record<string, unknown> | undefined;
  if (o && isAxis(o.up) && isAxis(o.front) && axesCompatible(o.up, o.front)) {
    out.orientation = { up: o.up, front: o.front };
  }
  if (r.units === 'mm' || r.units === 'cm' || r.units === 'm') out.units = r.units;
  if (r.categories && typeof r.categories === 'object') {
    const cats: Record<string, string> = Object.create(null);
    for (const [k, v] of Object.entries(r.categories as Record<string, unknown>)) {
      if (typeof v === 'string' && v.length <= 60) cats[k.slice(0, 120)] = v;
    }
    out.categories = cats;
  }
  if (r.teeth && typeof r.teeth === 'object') {
    const teeth: Record<string, string> = Object.create(null);
    for (const [k, v] of Object.entries(r.teeth as Record<string, unknown>)) if (isValidFdi(v)) teeth[k.slice(0, 120)] = v;
    if (Object.keys(teeth).length) out.teeth = teeth;
  }
  const plan = parsePlan(r.stages, r.movements);
  if (plan) {
    out.stages = plan.stages;
    out.movements = Object.fromEntries(Object.entries(plan.poses)) as ProviderMetadata['movements'];
  }
  return Object.keys(out).length ? out : null;
}

export function formatLength(valueInFileUnits: number, units: UnitsInfo): string {
  if (!units.verified || units.unit === 'unknown') {
    return `${trim(valueInFileUnits)} u (unidad sin verificar)`;
  }
  const mm = valueInFileUnits * UNIT_TO_MM[units.unit];
  return mm >= 100 ? `${trim(mm / 10)} cm` : `${trim(mm)} mm`;
}

function trim(n: number): string {
  const abs = Math.abs(n);
  const d = abs >= 100 ? 1 : abs >= 0.1 ? 2 : 3;
  return n.toFixed(d).replace(/\.?0+$/, '');
}
