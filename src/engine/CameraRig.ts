import {
  MathUtils,
  Matrix4,
  OrthographicCamera,
  PerspectiveCamera,
  Quaternion,
  Vector3,
  type Camera,
} from 'three';
import type { CameraMode, RotationMode, ViewState } from '../core/types';
import type { ViewPreset } from '../core/views';

export const FOV_DEG = 30;
const TAN_HALF_FOV = Math.tan(MathUtils.degToRad(FOV_DEG) / 2);

export interface RigSettings {
  rotateSensitivity: number; // 0.25..2
  panSensitivity: number;
  zoomSensitivity: number;
  inertia: boolean;
  rotationMode: RotationMode;
  reducedMotion: boolean;
  /** Límite de aproximación como fracción del radio del modelo (evita atravesar la geometría). */
  minDistanceFactor: number;
}

export const DEFAULT_RIG_SETTINGS: RigSettings = {
  rotateSensitivity: 1,
  panSensitivity: 1,
  zoomSensitivity: 1,
  inertia: true,
  rotationMode: 'free',
  reducedMotion: false,
  minDistanceFactor: 0.04,
};

export interface Bounds {
  center: Vector3;
  radius: number;
}

export interface NormalizedView {
  q: [number, number, number, number];
  /** Desplazamiento del objetivo respecto al centro, en radios. */
  t: [number, number, number];
  /** Distancia en radios. */
  d: number;
}

type Listener = () => void;

const UP = new Vector3(0, 1, 0);
const _v = new Vector3();
const _v2 = new Vector3();
const _q = new Quaternion();

function ease(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Cámara de inspección: estado = (objetivo, distancia, orientación). Perspectiva y ortográfica comparten ese
 * estado, por lo que el cambio de modo conserva el encuadre. No conoce Three.Renderer ni el DOM salvo para los
 * eventos de puntero del elemento que se le asigna.
 */
export class CameraRig {
  readonly perspective = new PerspectiveCamera(FOV_DEG, 1, 0.01, 1000);
  readonly orthographic = new OrthographicCamera(-1, 1, 1, -1, 0.01, 1000);
  camera: Camera = this.perspective;
  mode: CameraMode = 'perspective';
  settings: RigSettings = { ...DEFAULT_RIG_SETTINGS };

  target = new Vector3();
  distance = 5;
  quaternion = new Quaternion();
  bounds: Bounds = { center: new Vector3(), radius: 1 };

  /** Devuelve el punto 3D bajo el cursor (NDC) o null; lo inyecta el motor para el zoom hacia el puntero. */
  pickPoint: ((ndcX: number, ndcY: number) => Vector3 | null) | null = null;

  private aspect = 1;
  private listeners = new Set<Listener>();
  private anim: null | {
    t0: number;
    dur: number;
    fromT: Vector3;
    toT: Vector3;
    fromD: number;
    toD: number;
    fromQ: Quaternion;
    toQ: Quaternion;
  } = null;
  private velYaw = 0;
  private velPitch = 0;
  private element: HTMLElement | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture: null | { kind: 'rotate' | 'pan' | 'pinch'; lastX: number; lastY: number; lastDist: number } = null;
  private interacting = false;
  private disposers: Array<() => void> = [];
  onInteractionChange: ((active: boolean) => void) | null = null;
  /** Se invoca cuando el usuario toma el control de la cámara (puntero, rueda o teclado). */
  onUserInput: (() => void) | null = null;

  constructor() {
    this.apply();
  }

  // ───────────── estado ─────────────

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  get isAnimating(): boolean {
    return this.anim !== null || Math.abs(this.velYaw) > 1e-4 || Math.abs(this.velPitch) > 1e-4;
  }

  get minDistance(): number {
    return Math.max(this.bounds.radius * this.settings.minDistanceFactor, 1e-6);
  }
  get maxDistance(): number {
    return this.bounds.radius * 24;
  }

  setBounds(b: Bounds) {
    this.bounds = { center: b.center.clone(), radius: Math.max(b.radius, 1e-6) };
  }

  setAspect(aspect: number) {
    this.aspect = Math.max(aspect, 1e-3);
    this.apply();
    this.emit();
  }

  getState(): ViewState {
    return {
      v: 1,
      target: this.target.toArray() as [number, number, number],
      distance: this.distance,
      quaternion: this.quaternion.toArray() as [number, number, number, number],
      mode: this.mode,
    };
  }

  /** Aplica un estado guardado. Valida cada número (los estados pueden venir de archivos externos). */
  setState(s: ViewState, animate = true) {
    if (!isValidViewState(s)) return;
    const q = new Quaternion().fromArray(s.quaternion).normalize();
    if (s.mode !== this.mode) this.setMode(s.mode);
    const t = new Vector3().fromArray(s.target);
    const lim = this.bounds.radius * 1.5;
    const d = t.distanceTo(this.bounds.center);
    if (d > lim) t.sub(this.bounds.center).multiplyScalar(lim / d).add(this.bounds.center);
    this.goTo(t, s.distance, q, animate);
  }

  getNormalized(): NormalizedView {
    const r = this.bounds.radius;
    return {
      q: this.quaternion.toArray() as [number, number, number, number],
      t: _v.copy(this.target).sub(this.bounds.center).divideScalar(r).toArray() as [number, number, number],
      d: this.distance / r,
    };
  }

  setNormalized(n: NormalizedView) {
    const r = this.bounds.radius;
    this.cancelAnimation();
    this.quaternion.fromArray(n.q);
    this.target.fromArray(n.t).multiplyScalar(r).add(this.bounds.center);
    this.distance = MathUtils.clamp(n.d * r, this.minDistance, this.maxDistance);
    this.apply();
    this.emit();
  }

  // ───────────── cámara ─────────────

  setMode(mode: CameraMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.camera = mode === 'perspective' ? this.perspective : this.orthographic;
    this.apply();
    this.emit();
  }

  /** Posiciona la cámara según (objetivo, distancia, cuaternión) y ajusta near/far. */
  apply() {
    const R = this.bounds.radius;
    const back = _v.set(0, 0, 1).applyQuaternion(this.quaternion);
    const ortho = this.mode === 'orthographic';
    // En ortográfica el encuadre lo da el tamaño del frustum; la cámara se aleja lo justo para ver todo el modelo.
    const place = ortho ? this.distance + R * 2.5 : this.distance;
    const cam = this.camera;
    cam.position.copy(this.target).addScaledVector(back, place);
    cam.quaternion.copy(this.quaternion);

    const centerDist = cam.position.distanceTo(this.bounds.center);
    const near = Math.max(centerDist - R * 1.6, R * 0.0015);
    const far = Math.max(centerDist + R * 2.5, near * 10);
    if (this.mode === 'perspective') {
      this.perspective.aspect = this.aspect;
      this.perspective.near = near;
      this.perspective.far = far;
      this.perspective.updateProjectionMatrix();
    } else {
      const halfH = this.distance * TAN_HALF_FOV;
      const halfW = halfH * this.aspect;
      const o = this.orthographic;
      o.left = -halfW;
      o.right = halfW;
      o.top = halfH;
      o.bottom = -halfH;
      o.near = Math.max(place - R * 1.6, R * 0.0015);
      o.far = far;
      o.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  }

  /** Distancia a la que el esfera del modelo cabe en pantalla con margen. */
  fitDistance(radius = this.bounds.radius, margin = 1.12): number {
    const half = this.aspect >= 1 ? TAN_HALF_FOV : TAN_HALF_FOV * this.aspect;
    return (radius * margin) / half;
  }

  frameBounds(b: Bounds = this.bounds, animate = true, preset?: ViewPreset) {
    const dist = this.fitDistance(b.radius);
    const q = preset ? quaternionForPreset(preset) : this.quaternion.clone();
    this.goTo(b.center.clone(), dist, q, animate);
  }

  frameSphere(center: Vector3, radius: number, animate = true) {
    const dist = Math.max(this.fitDistance(radius, 1.35), this.minDistance * 1.2);
    this.goTo(center.clone(), dist, this.quaternion.clone(), animate);
  }

  goToPreset(preset: ViewPreset, animate = true) {
    this.goTo(this.bounds.center.clone(), this.fitDistance(), quaternionForPreset(preset), animate);
  }

  goTo(target: Vector3, distance: number, q: Quaternion, animate = true) {
    distance = MathUtils.clamp(distance, this.minDistance, this.maxDistance);
    this.velYaw = this.velPitch = 0;
    const dur = this.settings.reducedMotion || !animate ? 0 : 520;
    if (dur === 0) {
      this.anim = null;
      this.target.copy(target);
      this.distance = distance;
      this.quaternion.copy(q);
      this.apply();
      this.emit();
      return;
    }
    // Camino corto del cuaternión.
    const toQ = q.clone();
    if (this.quaternion.dot(toQ) < 0) toQ.set(-toQ.x, -toQ.y, -toQ.z, -toQ.w);
    this.anim = {
      t0: performance.now(),
      dur,
      fromT: this.target.clone(),
      toT: target.clone(),
      fromD: this.distance,
      toD: distance,
      fromQ: this.quaternion.clone(),
      toQ,
    };
    this.emit();
  }

  cancelAnimation() {
    this.anim = null;
    this.velYaw = this.velPitch = 0;
  }

  /** Avanza animaciones e inercia. Devuelve true si hubo cambio visible. */
  update(dt: number): boolean {
    let changed = false;
    if (this.anim) {
      const a = this.anim;
      const k = Math.min(1, (performance.now() - a.t0) / a.dur);
      const e = ease(k);
      this.target.lerpVectors(a.fromT, a.toT, e);
      // Interpolación logarítmica de la distancia: el zoom se percibe uniforme.
      this.distance = Math.exp(MathUtils.lerp(Math.log(a.fromD), Math.log(a.toD), e));
      this.quaternion.slerpQuaternions(a.fromQ, a.toQ, e);
      if (k >= 1) this.anim = null;
      changed = true;
    }
    if (!this.interacting && (Math.abs(this.velYaw) > 1e-4 || Math.abs(this.velPitch) > 1e-4)) {
      this.rotateBy(this.velYaw * dt * 60, this.velPitch * dt * 60);
      const damp = Math.pow(0.0009, dt); // decae ~ 95% en 0.45s
      this.velYaw *= damp;
      this.velPitch *= damp;
      if (Math.abs(this.velYaw) < 1e-4) this.velYaw = 0;
      if (Math.abs(this.velPitch) < 1e-4) this.velPitch = 0;
      changed = true;
    }
    if (changed) {
      this.apply();
      this.emit();
    }
    return changed;
  }

  // ───────────── operaciones de navegación ─────────────

  /** yaw/pitch en radianes. */
  rotateBy(yaw: number, pitch: number) {
    if (this.settings.rotationMode === 'turntable') {
      _q.setFromAxisAngle(UP, -yaw);
      this.quaternion.premultiply(_q);
      const right = _v.set(1, 0, 0).applyQuaternion(this.quaternion);
      const fwd = _v2.set(0, 0, -1).applyQuaternion(this.quaternion);
      // Elevación de la mirada; se limita para no cruzar los polos.
      const elev = Math.asin(MathUtils.clamp(fwd.y, -1, 1));
      const next = MathUtils.clamp(elev - pitch, -1.53, 1.53);
      _q.setFromAxisAngle(right, next - elev);
      this.quaternion.premultiply(_q);
    } else {
      const camUp = _v.set(0, 1, 0).applyQuaternion(this.quaternion);
      const camRight = _v2.set(1, 0, 0).applyQuaternion(this.quaternion);
      _q.setFromAxisAngle(camUp, -yaw);
      this.quaternion.premultiply(_q);
      _q.setFromAxisAngle(camRight, -pitch);
      this.quaternion.premultiply(_q);
    }
    this.quaternion.normalize();
  }

  panBy(dxPx: number, dyPx: number, viewportH: number) {
    const worldPerPx = (2 * this.distance * TAN_HALF_FOV) / Math.max(viewportH, 1);
    const right = _v.set(1, 0, 0).applyQuaternion(this.quaternion);
    const up = _v2.set(0, 1, 0).applyQuaternion(this.quaternion);
    const k = worldPerPx * this.settings.panSensitivity;
    this.target.addScaledVector(right, -dxPx * k).addScaledVector(up, dyPx * k);
    this.clampTarget();
  }

  /** Zoom por factor (>1 acerca). Con `ndc`, mantiene fijo el punto bajo el cursor. */
  zoomBy(factor: number, ndc?: { x: number; y: number }) {
    const oldD = this.distance;
    const newD = MathUtils.clamp(oldD / factor, this.minDistance, this.maxDistance);
    if (newD === oldD) return;
    if (ndc) {
      const anchor = this.pickPoint?.(ndc.x, ndc.y) ?? this.pointOnTargetPlane(ndc.x, ndc.y);
      if (anchor) {
        // Reescala la posición del objetivo respecto al ancla: el ancla permanece bajo el cursor.
        const s = newD / oldD;
        this.target.sub(anchor).multiplyScalar(s).add(anchor);
        this.clampTarget();
      }
    }
    this.distance = newD;
  }

  private pointOnTargetPlane(nx: number, ny: number): Vector3 {
    const right = new Vector3(1, 0, 0).applyQuaternion(this.quaternion);
    const up = new Vector3(0, 1, 0).applyQuaternion(this.quaternion);
    const halfH = this.distance * TAN_HALF_FOV;
    return this.target.clone().addScaledVector(right, nx * halfH * this.aspect).addScaledVector(up, ny * halfH);
  }

  private clampTarget() {
    const lim = this.bounds.radius * 1.5;
    const d = this.target.distanceTo(this.bounds.center);
    if (d > lim) this.target.sub(this.bounds.center).multiplyScalar(lim / d).add(this.bounds.center);
  }

  /** Cambia el pivote de órbita al punto dado sin mover la imagen (mueve el objetivo a lo largo del eje de vista). */
  setPivot(point: Vector3, animate = true) {
    const back = new Vector3(0, 0, 1).applyQuaternion(this.quaternion);
    const camPos = this.camera.position;
    const dist =
      this.mode === 'orthographic'
        ? this.distance // el encuadre ortográfico lo da el frustum; mover el pivote no debe cambiar la escala
        : Math.max(point.clone().sub(camPos).dot(back.clone().negate()), this.minDistance);
    this.goTo(point.clone(), dist, this.quaternion.clone(), animate);
  }

  // ───────────── entrada ─────────────

  attach(el: HTMLElement) {
    this.detach();
    this.element = el;
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      opts?: AddEventListenerOptions,
    ) => {
      el.addEventListener(type, fn as EventListener, opts);
      this.disposers.push(() => el.removeEventListener(type, fn as EventListener, opts));
    };
    on('pointerdown', this.onPointerDown);
    on('pointermove', this.onPointerMove);
    on('pointerup', this.onPointerUp);
    on('pointercancel', this.onPointerUp);
    on('wheel', this.onWheel, { passive: false });
    on('contextmenu', (e) => e.preventDefault());
    on('keydown', this.onKeyDown);
  }

  detach() {
    for (const d of this.disposers) d();
    this.disposers = [];
    this.pointers.clear();
    this.element = null;
  }

  private setInteracting(v: boolean) {
    if (this.interacting === v) return;
    this.interacting = v;
    this.onInteractionChange?.(v);
  }

  private ndc(e: { clientX: number; clientY: number }) {
    const r = this.element!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -(((e.clientY - r.top) / r.height) * 2 - 1) };
  }

  private onPointerDown = (e: PointerEvent) => {
    if (!this.element) return;
    try {
      this.element.setPointerCapture?.(e.pointerId);
    } catch {
      /* el puntero ya no está activo: se sigue sin captura */
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.cancelAnimation();
    this.onUserInput?.();
    if (this.pointers.size === 1) {
      const pan = e.button === 1 || e.button === 2 || (e.button === 0 && (e.shiftKey || e.ctrlKey || e.metaKey));
      this.gesture = { kind: pan ? 'pan' : 'rotate', lastX: e.clientX, lastY: e.clientY, lastDist: 0 };
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.gesture = {
        kind: 'pinch',
        lastX: (a.x + b.x) / 2,
        lastY: (a.y + b.y) / 2,
        lastDist: Math.hypot(a.x - b.x, a.y - b.y),
      };
    }
    this.setInteracting(true);
  };

  private onPointerMove = (e: PointerEvent) => {
    const g = this.gesture;
    const p = this.pointers.get(e.pointerId);
    if (!g || !p || !this.element) return;
    p.x = e.clientX;
    p.y = e.clientY;
    const h = this.element.clientHeight || 1;
    if (g.kind === 'pinch' && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (g.lastDist > 0 && dist > 0) {
        const r = this.element.getBoundingClientRect();
        this.zoomBy(Math.pow(dist / g.lastDist, 1.0 * this.settings.zoomSensitivity), {
          x: ((cx - r.left) / r.width) * 2 - 1,
          y: -(((cy - r.top) / r.height) * 2 - 1),
        });
      }
      this.panBy(cx - g.lastX, cy - g.lastY, h);
      g.lastX = cx;
      g.lastY = cy;
      g.lastDist = dist;
    } else if (g.kind === 'pan') {
      this.panBy(e.clientX - g.lastX, e.clientY - g.lastY, h);
      g.lastX = e.clientX;
      g.lastY = e.clientY;
    } else if (g.kind === 'rotate') {
      const k = (Math.PI * 1.1 * this.settings.rotateSensitivity) / h;
      const yaw = (e.clientX - g.lastX) * k;
      const pitch = (e.clientY - g.lastY) * k;
      this.rotateBy(yaw, pitch);
      this.velYaw = this.settings.inertia && !this.settings.reducedMotion ? yaw * 0.9 : 0;
      this.velPitch = this.settings.inertia && !this.settings.reducedMotion ? pitch * 0.9 : 0;
      g.lastX = e.clientX;
      g.lastY = e.clientY;
    }
    this.apply();
    this.emit();
  };

  private onPointerUp = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    try {
      this.element?.releasePointerCapture?.(e.pointerId);
    } catch {
      /* sin captura activa */
    }
    if (this.pointers.size === 0) {
      this.gesture = null;
      this.setInteracting(false);
      this.emit(); // permite al motor programar la inercia
    } else if (this.pointers.size === 1) {
      const [p] = [...this.pointers.values()];
      this.gesture = { kind: 'rotate', lastX: p.x, lastY: p.y, lastDist: 0 };
      this.velYaw = this.velPitch = 0;
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.cancelAnimation();
    this.onUserInput?.();
    let dy = e.deltaY;
    if (e.deltaMode === 1) dy *= 16;
    else if (e.deltaMode === 2) dy *= 100;
    // Pellizco de trackpad llega como wheel+ctrl con deltas pequeños: más sensible.
    const rate = e.ctrlKey ? 0.012 : 0.0016;
    const factor = Math.exp(-dy * rate * this.settings.zoomSensitivity);
    this.zoomBy(factor, this.ndc(e));
    this.apply();
    this.emit();
    this.setInteracting(true);
    window.clearTimeout(this.wheelTimer);
    this.wheelTimer = window.setTimeout(() => this.setInteracting(false), 160);
  };
  private wheelTimer = 0;

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const step = Math.PI / 24;
    let handled = true;
    switch (e.key) {
      case 'ArrowLeft':
        e.shiftKey ? this.panBy(24, 0, this.element?.clientHeight ?? 600) : this.rotateBy(-step, 0);
        break;
      case 'ArrowRight':
        e.shiftKey ? this.panBy(-24, 0, this.element?.clientHeight ?? 600) : this.rotateBy(step, 0);
        break;
      case 'ArrowUp':
        e.shiftKey ? this.panBy(0, 24, this.element?.clientHeight ?? 600) : this.rotateBy(0, -step);
        break;
      case 'ArrowDown':
        e.shiftKey ? this.panBy(0, -24, this.element?.clientHeight ?? 600) : this.rotateBy(0, step);
        break;
      case '+':
      case '=':
        this.zoomBy(1.15);
        break;
      case '-':
      case '_':
        this.zoomBy(1 / 1.15);
        break;
      default:
        handled = false;
    }
    if (handled) {
      e.preventDefault();
      this.cancelAnimation();
      this.onUserInput?.();
      this.apply();
      this.emit();
    }
  };

  dispose() {
    window.clearTimeout(this.wheelTimer);
    this.detach();
    this.listeners.clear();
  }
}

export function quaternionForPreset(p: Pick<ViewPreset, 'dir' | 'up'>): Quaternion {
  const back = new Vector3(...p.dir).normalize();
  const up = new Vector3(...p.up).normalize();
  const right = new Vector3().crossVectors(up, back).normalize();
  const realUp = new Vector3().crossVectors(back, right).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, realUp, back));
}

export function isValidViewState(s: unknown): s is ViewState {
  if (!s || typeof s !== 'object') return false;
  const v = s as ViewState;
  const finite = (a: unknown, n: number) =>
    Array.isArray(a) && a.length === n && a.every((x) => typeof x === 'number' && Number.isFinite(x));
  return (
    v.v === 1 &&
    finite(v.target, 3) &&
    finite(v.quaternion, 4) &&
    typeof v.distance === 'number' &&
    Number.isFinite(v.distance) &&
    v.distance > 0 &&
    v.distance < 1e9 &&
    v.target.every((n) => Math.abs(n) < 1e9) &&
    (v.mode === 'perspective' || v.mode === 'orthographic')
  );
}
