import { isValidFdi, type ToothId } from './teeth';

/**
 * Plan de tratamiento por etapas. Cada diente tiene una pose por etapa, relativa a su posición inicial:
 * x' = R·(x − c) + c + t, con c el centro de la caja delimitadora del diente en la etapa 0, en el marco del archivo.
 * La etapa 0 es la posición original (pose identidad). Son datos geométricos del proveedor, no un análisis clínico.
 */
export interface ToothPose {
  t: [number, number, number];
  q: [number, number, number, number];
}

export interface TreatmentPlan {
  stages: Array<{ label: string }>;
  poses: Record<ToothId, ToothPose[]>;
}

export const IDENTITY_POSE: ToothPose = { t: [0, 0, 0], q: [0, 0, 0, 1] };
export const MAX_STAGES = 200;

const finite = (a: unknown, n: number): a is number[] => Array.isArray(a) && a.length === n && a.every((x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < 1e6);

/** Valida y normaliza un plan externo (no confiable). Devuelve null si no es utilizable. */
export function parsePlan(rawStages: unknown, rawMovements: unknown): TreatmentPlan | null {
  if (!Array.isArray(rawStages) || rawStages.length < 2 || rawStages.length > MAX_STAGES) return null;
  if (!rawMovements || typeof rawMovements !== 'object') return null;
  const stages = rawStages.map((s, i) => {
    const label = s && typeof s === 'object' && typeof (s as { label?: unknown }).label === 'string' ? (s as { label: string }).label.slice(0, 40) : '';
    return { label: label || (i === 0 ? 'Inicial' : `Etapa ${i}`) };
  });
  const poses: Record<ToothId, ToothPose[]> = {};
  for (const [tooth, arr] of Object.entries(rawMovements as Record<string, unknown>)) {
    if (!isValidFdi(tooth) || !Array.isArray(arr) || arr.length !== stages.length) continue;
    const list: ToothPose[] = [];
    for (const p of arr) {
      const o = p as { t?: unknown; q?: unknown };
      if (!finite(o?.t, 3)) break;
      let q: number[] = [0, 0, 0, 1];
      if (o.q !== undefined) {
        if (!finite(o.q, 4)) break;
        const l = Math.hypot(o.q[0], o.q[1], o.q[2], o.q[3]);
        if (l < 1e-6) break;
        q = o.q.map((v) => v / l);
      }
      list.push({ t: o.t as [number, number, number], q: q as [number, number, number, number] });
    }
    if (list.length === stages.length) poses[tooth] = list;
  }
  return Object.keys(poses).length ? { stages, poses } : null;
}

function slerp(a: ToothPose['q'], b: ToothPose['q'], k: number): ToothPose['q'] {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const bb = [...b] as ToothPose['q'];
  if (dot < 0) {
    dot = -dot;
    bb[0] = -bb[0];
    bb[1] = -bb[1];
    bb[2] = -bb[2];
    bb[3] = -bb[3];
  }
  if (dot > 0.9995) {
    const r = [a[0] + (bb[0] - a[0]) * k, a[1] + (bb[1] - a[1]) * k, a[2] + (bb[2] - a[2]) * k, a[3] + (bb[3] - a[3]) * k];
    const l = Math.hypot(r[0], r[1], r[2], r[3]);
    return [r[0] / l, r[1] / l, r[2] / l, r[3] / l];
  }
  const th = Math.acos(Math.min(1, dot));
  const s = Math.sin(th);
  const wa = Math.sin((1 - k) * th) / s;
  const wb = Math.sin(k * th) / s;
  return [a[0] * wa + bb[0] * wb, a[1] * wa + bb[1] * wb, a[2] * wa + bb[2] * wb, a[3] * wa + bb[3] * wb];
}

/** Pose en una etapa fraccionaria (interpolación lineal de la traslación y esférica de la rotación). */
export function poseAt(poses: ToothPose[], stage: number): ToothPose {
  const last = poses.length - 1;
  const s = Math.min(Math.max(stage, 0), last);
  const i = Math.min(Math.floor(s), last - 1);
  const k = s - i;
  if (last < 1) return poses[0] ?? IDENTITY_POSE;
  const a = poses[i];
  const b = poses[i + 1];
  if (k === 0) return a;
  return {
    t: [a.t[0] + (b.t[0] - a.t[0]) * k, a.t[1] + (b.t[1] - a.t[1]) * k, a.t[2] + (b.t[2] - a.t[2]) * k],
    q: slerp(a.q, b.q, k),
  };
}

export interface Displacement {
  /** Distancia recorrida por el centro del diente, en unidades del archivo. */
  distance: number;
  /** Ángulo total de rotación, en grados. */
  angleDeg: number;
}

export function displacement(p: ToothPose): Displacement {
  const w = Math.min(1, Math.abs(p.q[3]));
  return { distance: Math.hypot(...p.t), angleDeg: (2 * Math.acos(w) * 180) / Math.PI };
}

/** Avance del movimiento planificado en una etapa (0–1), según el desplazamiento total y la rotación total. */
export function progress(poses: ToothPose[], stage: number): number {
  const total = displacement(poses[poses.length - 1]);
  const cur = displacement(poseAt(poses, stage));
  const parts: number[] = [];
  if (total.distance > 1e-9) parts.push(cur.distance / total.distance);
  if (total.angleDeg > 1e-6) parts.push(cur.angleDeg / total.angleDeg);
  if (!parts.length) return 1;
  return Math.min(1, Math.max(0, Math.max(...parts)));
}
