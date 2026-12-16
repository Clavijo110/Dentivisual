import {
  ACESFilmicToneMapping,
  Box3,
  Color,
  GridHelper,
  LineBasicMaterial,
  Mesh,
  NeutralToneMapping,
  PCFSoftShadowMap,
  PMREMGenerator,
  Plane,
  PlaneGeometry,
  Raycaster,
  Scene,
  ShadowMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  BufferGeometry,
  type Texture,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh';
import { Emitter } from '../core/emitter';
import type { ImportedModel } from '../core/model';
import type {
  CameraMode,
  ClipState,
  DisplayMode,
  LightingMode,
  Marker,
  Measurement,
  ShadingMode,
  ViewState,
} from '../core/types';
import type { ViewPreset } from '../core/views';
import { INITIAL_VIEW } from '../core/views';
import type { TreatmentPlan } from '../core/plan';
import type { ToothId } from '../core/teeth';
import { CameraRig, FOV_DEG, type RigSettings } from './CameraRig';
import { LightRig } from './lighting';
import { Overlay } from './overlay';
import {
  AutoTuner,
  PROFILES,
  computePixelRatio,
  estimateStartLevel,
  type ConcreteProfile,
  type QualitySettings,
} from './quality';
import { SceneModel } from './SceneModel';
import type { PostFX } from './postfx';
import type { QualityProfileId } from '../core/types';
import { MathUtils } from 'three';

// Aceleración de raycast (BVH) para selección y zoom hacia el puntero en mallas densas.
(BufferGeometry.prototype as unknown as { computeBoundsTree: unknown }).computeBoundsTree = computeBoundsTree;
(BufferGeometry.prototype as unknown as { disposeBoundsTree: unknown }).disposeBoundsTree = disposeBoundsTree;
Mesh.prototype.raycast = acceleratedRaycast as typeof Mesh.prototype.raycast;

/** Lee la cadena del renderizador con un contexto desechable (permite elegir el perfil antes de crear el real). */
function probeGpu(): string {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') ?? c.getContext('webgl');
    if (!gl) return '';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const name = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return '';
  }
}

export const BACKGROUNDS = {
  graphite: '#191c20',
  black: '#0a0b0d',
  slate: '#4a5058',
  light: '#d7dade',
  white: '#f3f4f5',
} as const;
export type BackgroundId = keyof typeof BACKGROUNDS;

export interface EngineEvents extends Record<string, unknown> {
  camera: void;
  /** Fotograma dibujado (para lecturas de rendimiento). */
  stats: { fps: number; frameMs: number };
  click: { clientX: number; clientY: number; hit: PickResult | null; shift: boolean };
  dblclick: { hit: PickResult | null };
  quality: { profile: ConcreteProfile; reason: 'auto' | 'device' };
  contextLost: void;
  contextRestored: void;
  modelChanged: void;
  bvh: { ready: boolean };
  /** Etapa actual del plan (emitido a ≤ 12 Hz durante la reproducción). */
  stage: { stage: number; playing: boolean };
}

export interface PickResult {
  mesh: Mesh;
  componentId: string;
  world: Vector3;
  local: [number, number, number];
  distance: number;
}

export interface EngineStats {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  pixelRatio: number;
  width: number;
  height: number;
  profile: ConcreteProfile;
  frames: number;
}

export interface EngineOptions {
  reducedMotion?: boolean;
}

const _ray = new Raycaster();
const _ndc = new Vector2();

export class ViewerEngine {
  readonly events = new Emitter<EngineEvents>();
  readonly rig = new CameraRig();
  readonly scene = new Scene();
  readonly lights = new LightRig();
  readonly overlay = new Overlay();

  private renderer!: WebGLRenderer;
  private canvas!: HTMLCanvasElement;
  private env: Texture | null = null;
  private ground: Mesh;
  private grid: GridHelper | null = null;
  model: SceneModel | null = null;

  private raf = 0;
  private lastTick = 0;
  private frames = 0;
  private lost = false;
  private paused = false;
  private disposed = false;
  private ro: ResizeObserver;
  private cleanups: Array<() => void> = [];

  // calidad
  private profileId: QualityProfileId = 'auto';
  private gpu = '';
  private base: QualitySettings = { ...PROFILES.balanced };
  private overrides: Partial<QualitySettings> = {};
  private tuner: AutoTuner | null = null;
  private effectiveProfile: ConcreteProfile = 'balanced';
  private interactionScale = 1;
  private restoreTimer = 0;

  // estado visual
  private lightingMode: LightingMode = 'camera';
  private groundVisible = false;
  private gridVisible = false;
  private clipState: ClipState | null = null;
  private bvhRaf = 0;
  private bvhToken = 0;
  private cachedPickables: Mesh[] | null = null;
  private fpsAccum = { t: 0, n: 0 };
  private presentationSpin = false;
  private reducedMotion: boolean;
  private aoRequested = false;
  private postfx: PostFX | null = null;
  private postfxLoading = false;
  private markerModels: Marker[] = [];
  private measureModels: Measurement[] = [];

  constructor(private container: HTMLElement, opts: EngineOptions = {}) {
    this.reducedMotion = opts.reducedMotion ?? false;
    this.rig.settings.reducedMotion = this.reducedMotion;
    this.scene.background = new Color(BACKGROUNDS.graphite);
    this.scene.add(this.lights.group, this.overlay.group);

    this.ground = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ opacity: 0.3 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.ground.visible = false;
    this.scene.add(this.ground);

    // Perfil inicial según el dispositivo, antes de crear el renderizador real (evita crearlo dos veces).
    this.gpu = probeGpu();
    const start = this.autoStartLevel();
    this.base = { ...PROFILES[start] };
    this.effectiveProfile = start;
    this.tuner = new AutoTuner(start, 'high', performance.now());
    this.createRenderer(this.settings.antialias);

    this.rig.attach(container);
    this.rig.onChange(() => this.invalidate());
    this.rig.onInteractionChange = (active) => this.onInteraction(active);
    this.rig.pickPoint = (x, y) => this.pickWorldPoint(x, y);
    this.rig.setBounds({ center: new Vector3(), radius: 1 });
    this.rig.goToPreset(INITIAL_VIEW, false);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.listenInput();
    const onVis = () => {
      this.paused = document.hidden;
      if (!this.paused) this.invalidate();
    };
    document.addEventListener('visibilitychange', onVis);
    this.cleanups.push(() => document.removeEventListener('visibilitychange', onVis));
    this.resize();
    this.invalidate();
  }

  // ───────────── renderer ─────────────

  private createRenderer(antialias: boolean) {
    this.aaRequested = antialias;
    const canvas = document.createElement('canvas');
    canvas.className = 'viewer-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    const renderer = new WebGLRenderer({
      canvas,
      antialias,
      alpha: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.shadowMap.type = PCFSoftShadowMap;
    renderer.localClippingEnabled = true;
    canvas.addEventListener('webglcontextlost', this.onContextLost as EventListener, false);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
    this.container.prepend(canvas);
    this.canvas = canvas;
    this.renderer = renderer;
    this.scene.environment = null;
    // El entorno (PMREM) es costoso con GPU lenta: se genera en reposo o al cargar el primer modelo.
    this.envTimer = window.setTimeout(() => this.ensureEnvironment(), 60);
  }

  private envTimer = 0;
  private ensureEnvironment() {
    window.clearTimeout(this.envTimer);
    if (this.disposed || this.env || this.lost) return;
    this.buildEnvironment();
    this.invalidate();
  }

  private buildEnvironment() {
    this.env?.dispose();
    const pmrem = new PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.env = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.3;
  }

  private teardownRenderer(forceLose: boolean) {
    this.postfx?.dispose();
    this.postfx = null;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost as EventListener);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    window.clearTimeout(this.envTimer);
    this.env?.dispose();
    this.env = null;
    this.renderer.dispose();
    if (forceLose) this.renderer.forceContextLoss();
    this.canvas.remove();
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.events.emit('contextLost', undefined);
  };

  private onContextRestored = () => {
    this.lost = false;
    // El entorno PMREM y los mapas de sombra pertenecen al contexto anterior: se regeneran.
    this.env?.dispose();
    this.env = null;
    this.scene.environment = null;
    this.renderer.shadowMap.needsUpdate = true;
    this.ensureEnvironment();
    this.events.emit('contextRestored', undefined);
    this.invalidate();
  };

  /** Solo para pruebas: simula la pérdida/recuperación del contexto gráfico. */
  simulateContextLoss(): { restore: () => void } | null {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_lose_context');
    if (!ext) return null;
    ext.loseContext();
    return { restore: () => ext.restoreContext() };
  }

  // ───────────── tamaño y resolución ─────────────

  private resize() {
    if (this.disposed) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w < 2 || h < 2) return;
    this.applyPixelRatio();
    this.rig.setAspect(w / h);
    this.invalidate();
  }

  private applyPixelRatio() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w < 2 || h < 2) return;
    const q = this.settings;
    const pr = computePixelRatio({
      devicePixelRatio: window.devicePixelRatio || 1,
      dprMax: q.dprMax,
      scale: this.interactionScale,
      cssWidth: w,
      cssHeight: h,
    });
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.postfx?.setSize(w, h, pr);
  }

  private onInteraction(active: boolean) {
    const s = this.settings.interactionScale;
    window.clearTimeout(this.restoreTimer);
    if (active) {
      if (s < 1 && this.interactionScale !== s) {
        this.interactionScale = s;
        this.applyPixelRatio();
      }
      this.invalidate();
    } else {
      if (this.pendingAuto) {
        const p = this.pendingAuto;
        this.pendingAuto = null;
        this.setConcrete(p, 'auto');
      }
      this.restoreTimer = window.setTimeout(() => {
        if (this.interactionScale !== 1) {
          this.interactionScale = 1;
          this.applyPixelRatio();
          this.invalidate();
        }
      }, 220);
      this.invalidate();
    }
  }

  // ───────────── calidad ─────────────

  get settings(): QualitySettings {
    return { ...this.base, ...this.overrides };
  }

  get activeProfile(): ConcreteProfile {
    return this.effectiveProfile;
  }

  /** Ajusta el perfil. En automático parte de una estimación del dispositivo y se corrige con mediciones. */
  setQualityProfile(id: QualityProfileId) {
    this.profileId = id;
    this.overrides = {};
    if (id === 'auto') {
      const start = this.autoStartLevel();
      this.tuner = new AutoTuner(start, 'high', performance.now());
      this.setConcrete(start, 'device');
    } else {
      this.tuner = null;
      this.setConcrete(id, 'device');
    }
  }

  private autoStartLevel(): ConcreteProfile {
    return estimateStartLevel({
      cores: navigator.hardwareConcurrency,
      memoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
      coarsePointer: window.matchMedia?.('(pointer: coarse)').matches,
      gpu: this.gpu,
    });
  }

  /** Cambios manuales sobre el perfil activo (no desactivan el perfil, solo lo ajustan). */
  setQualityOverrides(o: Partial<QualitySettings>) {
    this.overrides = { ...this.overrides, ...o };
    this.applySettings();
  }

  private setConcrete(p: ConcreteProfile, reason: 'auto' | 'device') {
    this.effectiveProfile = p;
    this.base = { ...PROFILES[p] };
    this.applySettings();
    this.events.emit('quality', { profile: p, reason });
  }

  private applySettings() {
    const s = this.settings;
    if (s.antialias !== this.aaRequested) this.recreateRenderer(s.antialias);
    this.interactionScale = 1;
    this.applyPixelRatio();
    this.applyShadows();
    this.updateAO(s.ambientOcclusion);
    this.invalidate();
  }

  private aaRequested = true;
  private recreateRenderer(antialias: boolean) {
    this.teardownRenderer(true);
    this.createRenderer(antialias);
    this.applyPixelRatio();
  }

  private applyShadows() {
    const s = this.settings;
    const on = this.lights.setShadows(s.shadows, true);
    this.renderer.shadowMap.enabled = on;
    this.renderer.shadowMap.autoUpdate = on;
    this.renderer.shadowMap.needsUpdate = true;
    if (this.model) for (const m of this.model.allMeshes()) {
      m.castShadow = on;
      m.receiveShadow = false;
    }
    this.ground.visible = on || this.groundVisible;
    (this.ground.material as ShadowMaterial).needsUpdate = true;
  }

  private updateAO(want: boolean) {
    this.aoRequested = want;
    if (!want) {
      this.postfx?.dispose();
      this.postfx = null;
      return;
    }
    if (this.postfx || this.postfxLoading) return;
    this.postfxLoading = true;
    void import('./postfx').then(({ PostFX }) => {
      this.postfxLoading = false;
      if (this.disposed || !this.aoRequested || this.postfx) return;
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      const px = new PostFX(this.renderer, this.scene, this.rig.camera, w, h, this.rig.bounds.radius);
      px.setSize(w, h, this.renderer.getPixelRatio());
      this.postfx = px;
      this.invalidate();
    });
  }

  // ───────────── bucle de renderizado bajo demanda ─────────────

  invalidate() {
    if (this.raf || this.lost || this.paused || this.disposed) return;
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.raf = 0;
    if (this.lost || this.paused || this.disposed) return;
    const gap = now - this.lastTick;
    const dt = Math.min(Math.max(gap, 0) / 1000, 0.1);
    const cap = this.settings.maxFps;
    const continuous = gap < 100;
    this.lastTick = now;
    if (this.presentationSpin && !this.reducedMotion) this.rig.rotateBy(dt * 0.35, 0);
    const playing = this.advancePlan(dt, now);
    this.rig.update(dt);
    this.render();
    this.frames++;

    const animating = this.rig.isAnimating || this.presentationSpin || playing;
    if (animating || this.rigInteracting) {
      if (continuous) {
        this.fpsAccum.t += gap;
        this.fpsAccum.n++;
        if (this.fpsAccum.t >= 500) {
          const frameMs = this.fpsAccum.t / this.fpsAccum.n;
          this.events.emit('stats', { fps: 1000 / frameMs, frameMs });
          this.fpsAccum = { t: 0, n: 0 };
        }
        if (this.tuner) {
          const next = this.tuner.sample(gap, now);
          if (next) this.pendingAuto = next;
        }
      }
      if (cap > 0 && gap < 1000 / cap - 2) {
        // Mantiene el tope de frecuencia sin saltarse el cambio de estado.
        setTimeout(() => this.invalidate(), 1000 / cap - gap);
      } else this.invalidate();
    } else {
      this.fpsAccum = { t: 0, n: 0 };
    }
  };

  private get rigInteracting(): boolean {
    return this.interactingFlag;
  }
  private interactingFlag = false;
  // Reproducción del plan: etapas por segundo.
  private planPlay: { speed: number; loop: boolean; holdUntil: number } | null = null;
  private stageEmitAt = 0;
  private selId: string | null = null;
  /** Cambio de perfil automático aplazado hasta que termine la interacción (evita recrear el renderer al arrastrar). */
  private pendingAuto: ConcreteProfile | null = null;

  private render() {
    const rig = this.rig;
    this.lights.sync(rig.bounds.center, rig.quaternion);
    const ortho = rig.mode === 'orthographic';
    this.overlay.update(
      rig.camera,
      this.container.clientHeight || 1,
      ortho,
      rig.distance * Math.tan(MathUtils.degToRad(FOV_DEG) / 2),
      MathUtils.degToRad(FOV_DEG),
    );
    if (this.postfx && this.model) {
      this.postfx.setCamera(rig.camera);
      this.postfx.render();
    } else {
      this.renderer.render(this.scene, rig.camera);
    }
  }

  // ───────────── plan de tratamiento ─────────────

  setTeeth(map: Record<string, ToothId>) {
    this.model?.setTeeth(map);
    this.refreshSelectionBox();
    this.invalidate();
  }

  setPlan(plan: TreatmentPlan | null) {
    this.planPlay = null;
    this.model?.setPlan(plan);
    this.events.emit('stage', { stage: 0, playing: false });
    this.invalidate();
  }

  setStage(s: number) {
    this.model?.setStage(s);
    this.refreshSelectionBox();
    this.events.emit('stage', { stage: this.model?.stageValue ?? 0, playing: !!this.planPlay });
    this.invalidate();
  }

  setGhost(on: boolean) {
    this.model?.setGhost(on);
    this.invalidate();
  }

  /** Reproduce las etapas (etapas por segundo). Con «reducir movimiento» salta de etapa en etapa sin interpolar. */
  playPlan(speed = 1, loop = false) {
    if (!this.model) return;
    this.planPlay = { speed, loop, holdUntil: 0 };
    this.events.emit('stage', { stage: this.model.stageValue, playing: true });
    this.invalidate();
  }

  pausePlan() {
    if (!this.planPlay) return;
    this.planPlay = null;
    this.events.emit('stage', { stage: this.model?.stageValue ?? 0, playing: false });
  }

  get isPlanPlaying(): boolean {
    return this.planPlay !== null;
  }

  private advancePlan(dt: number, now: number): boolean {
    const p = this.planPlay;
    const m = this.model;
    if (!p || !m) return false;
    const last = (m.planStageCount ?? 1) - 1;
    if (now < p.holdUntil) return true;
    let s = m.stageValue + dt * p.speed;
    if (s >= last) {
      if (p.loop) {
        s = 0;
        p.holdUntil = now + 700;
      } else {
        s = last;
        this.planPlay = null;
      }
    }
    m.setStage(s);
    this.refreshSelectionBox();
    if (now - this.stageEmitAt > 80 || !this.planPlay) {
      this.stageEmitAt = now;
      this.events.emit('stage', { stage: s, playing: !!this.planPlay });
    }
    return this.planPlay !== null;
  }

  private refreshSelectionBox() {
    if (this.selId && this.model) this.overlay.setSelectionBox(this.model.worldBounds([this.selId]));
  }

  // ───────────── entrada: clic / doble clic ─────────────

  private inputCleanups: Array<() => void> = [];
  private listenInput(rebind = false) {
    if (rebind) {
      for (const c of this.inputCleanups) c();
      this.inputCleanups = [];
    }
    const el = this.container;
    let down: { x: number; y: number; t: number; id: number; button: number } | null = null;
    const pd = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || e.isPrimary) down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, button: e.button };
      else down = null;
      this.interactingFlag = true;
    };
    const pu = (e: PointerEvent) => {
      this.interactingFlag = false;
      const d = down;
      down = null;
      if (!d || d.id !== e.pointerId || d.button !== 0) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5 || performance.now() - d.t > 550) return;
      if (e.shiftKey || e.ctrlKey || e.metaKey) return;
      const hit = this.events.hasListeners('click') ? this.pick(e.clientX, e.clientY) : null;
      this.events.emit('click', { clientX: e.clientX, clientY: e.clientY, hit, shift: e.shiftKey });
    };
    const dbl = (e: MouseEvent) => {
      const hit = this.pick(e.clientX, e.clientY);
      if (hit) this.rig.setPivot(hit.world, true);
      this.events.emit('dblclick', { hit });
    };
    el.addEventListener('pointerdown', pd);
    el.addEventListener('pointerup', pu);
    el.addEventListener('pointercancel', pu);
    el.addEventListener('dblclick', dbl);
    this.inputCleanups.push(
      () => el.removeEventListener('pointerdown', pd),
      () => el.removeEventListener('pointerup', pu),
      () => el.removeEventListener('pointercancel', pu),
      () => el.removeEventListener('dblclick', dbl),
    );
    if (!rebind) this.cleanups.push(() => this.inputCleanups.forEach((c) => c()));
  }

  // ───────────── picking ─────────────

  private pickables(): Mesh[] {
    if (!this.model) return [];
    return (this.cachedPickables ??= this.model.pickables());
  }

  private raycastNdc(nx: number, ny: number) {
    _ndc.set(nx, ny);
    _ray.setFromCamera(_ndc, this.rig.camera);
    const planes = this.activeClipPlanes();
    // Con sección activa el primer impacto puede caer en la zona recortada: hay que ver todos.
    (_ray as Raycaster & { firstHitOnly?: boolean }).firstHitOnly = planes.length === 0;
    const meshes = this.pickables();
    if (!meshes.length) return null;
    const hits = _ray.intersectObjects(meshes, false);
    for (const h of hits) {
      if (planes.every((p) => p.distanceToPoint(h.point) >= 0)) return h;
    }
    return null;
  }

  pick(clientX: number, clientY: number): PickResult | null {
    if (!this.model) return null;
    const r = this.container.getBoundingClientRect();
    const nx = ((clientX - r.left) / r.width) * 2 - 1;
    const ny = -(((clientY - r.top) / r.height) * 2 - 1);
    const h = this.raycastNdc(nx, ny);
    if (!h) return null;
    const id = this.model.idForMesh(h.object);
    if (!id) return null;
    const local = this.model.group.worldToLocal(h.point.clone());
    return { mesh: h.object as Mesh, componentId: id, world: h.point.clone(), local: local.toArray() as [number, number, number], distance: h.distance };
  }

  private bvhReady = false;
  private pickWorldPoint(nx: number, ny: number): Vector3 | null {
    if (!this.model || !this.bvhReady) return null;
    return this.raycastNdc(nx, ny)?.point.clone() ?? null;
  }

  private scheduleBVH() {
    const token = ++this.bvhToken;
    this.bvhReady = false;
    const queue = this.model ? [...this.model.allMeshes()] : [];
    if (!queue.length) {
      this.bvhReady = true;
      return;
    }
    const step = () => {
      if (token !== this.bvhToken || this.disposed) return;
      const t0 = performance.now();
      while (queue.length && performance.now() - t0 < 12) {
        const m = queue.shift()!;
        const g = m.geometry as BufferGeometry & { boundsTree?: unknown; computeBoundsTree?: (o?: object) => void };
        if (!g.boundsTree) g.computeBoundsTree?.({ maxLeafSize: 12 });
      }
      if (queue.length) this.bvhRaf = (window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 16)))(step) as number;
      else {
        this.bvhReady = true;
        this.events.emit('bvh', { ready: true });
      }
    };
    this.bvhRaf = (window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 16)))(step) as number;
  }

  get isPickingReady() {
    return this.bvhReady;
  }

  // ───────────── modelo ─────────────

  setModel(imported: ImportedModel | null) {
    this.bvhToken++;
    this.planPlay = null;
    this.selId = null;
    if (this.model) {
      this.scene.remove(this.model.group);
      this.model.dispose();
      this.model = null;
    }
    this.cachedPickables = null;
    this.markerModels = [];
    this.measureModels = [];
    this.overlay.setMarkers([], () => new Vector3());
    this.overlay.setMeasurements([], () => new Vector3());
    this.overlay.setPending(null);
    this.overlay.setSelectionBox(null);
    this.overlay.setSectionPlanes([]);
    if (imported) {
      this.ensureEnvironment();
      this.model = new SceneModel(imported.root, imported.info);
      this.scene.add(this.model.group);
      this.afterModelChange();
      this.scheduleBVH();
    } else {
      this.rig.setBounds({ center: new Vector3(), radius: 1 });
      this.groundUpdate(new Box3());
    }
    this.events.emit('modelChanged', undefined);
    this.invalidate();
  }

  /** Recalcula límites tras cargar o recalibrar. */
  private afterModelChange() {
    const m = this.model!;
    const sphere = m.worldSphere();
    this.rig.setBounds({ center: sphere.center, radius: sphere.radius });
    this.lights.layout(sphere.radius);
    this.groundUpdate(m.worldBounds());
    this.applyShadows();
    this.postfx?.setRadius(sphere.radius);
    this.rig.goToPreset(INITIAL_VIEW, false);
    this.applyClip();
  }

  /** Recalibra la orientación sin recargar el archivo. */
  recalibrate() {
    if (!this.model) return;
    this.model.applyOrientation();
    const sphere = this.model.worldSphere();
    this.rig.setBounds({ center: sphere.center, radius: sphere.radius });
    this.lights.layout(sphere.radius);
    this.groundUpdate(this.model.worldBounds());
    this.applyClip();
    this.syncOverlayData();
    this.cachedPickables = null;
    this.rig.goToPreset(INITIAL_VIEW, true);
    this.invalidate();
  }

  private groundUpdate(box: Box3) {
    if (box.isEmpty()) return;
    const size = box.getSize(new Vector3());
    const R = Math.max(size.x, size.y, size.z);
    this.ground.scale.set(R * 6, R * 6, 1);
    this.ground.position.set(box.getCenter(new Vector3()).x, box.min.y - R * 0.004, box.getCenter(new Vector3()).z);
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.geometry.dispose();
      (this.grid.material as LineBasicMaterial).dispose();
      this.grid = null;
    }
    if (this.gridVisible) {
      const g = new GridHelper(R * 6, 24, '#5d6672', '#363c44');
      (g.material as LineBasicMaterial).transparent = true;
      (g.material as LineBasicMaterial).opacity = 0.5;
      g.position.copy(this.ground.position);
      this.scene.add(g);
      this.grid = g;
    }
  }

  // ───────────── apariencia ─────────────

  setBackground(id: BackgroundId) {
    (this.scene.background as Color).set(BACKGROUNDS[id]);
    this.invalidate();
  }

  setLightingMode(mode: LightingMode) {
    this.lightingMode = mode;
    this.lights.setMode(mode);
    this.applyShadows();
    this.invalidate();
  }
  get lighting() {
    return this.lightingMode;
  }

  setGround(visible: boolean, grid: boolean) {
    this.groundVisible = visible;
    this.gridVisible = grid;
    if (this.model) this.groundUpdate(this.model.worldBounds());
    this.applyShadows();
    this.invalidate();
  }

  setToneMapping(kind: 'neutral' | 'aces') {
    this.renderer.toneMapping = kind === 'aces' ? ACESFilmicToneMapping : NeutralToneMapping;
    if (this.model) this.model.setDisplayMode(this.currentMode);
    this.invalidate();
  }

  private currentMode: DisplayMode = 'original';
  setDisplayMode(mode: DisplayMode) {
    this.currentMode = mode;
    this.model?.setDisplayMode(mode);
    this.invalidate();
  }
  setGlobalOpacity(v: number) {
    this.model?.setGlobalOpacity(v);
    this.invalidate();
  }
  setShading(s: ShadingMode) {
    this.model?.setShading(s);
    this.invalidate();
  }

  setCameraMode(mode: CameraMode) {
    this.rig.setMode(mode);
    this.postfx?.setCamera(this.rig.camera);
    this.invalidate();
  }

  setRigSettings(s: Partial<RigSettings>) {
    Object.assign(this.rig.settings, s);
    this.invalidate();
  }

  setPresentationSpin(on: boolean) {
    this.presentationSpin = on;
    this.invalidate();
  }

  /** Aplica visibilidad/opacidad/color por componente; invalida caches de picking. */
  componentsChanged() {
    this.cachedPickables = null;
    this.invalidate();
  }

  setSelection(id: string | null, focus: boolean) {
    this.selId = id;
    this.model?.setSelection(id, focus);
    this.cachedPickables = null;
    if (id && this.model) this.overlay.setSelectionBox(this.model.worldBounds([id]));
    else this.overlay.setSelectionBox(null);
    this.invalidate();
  }

  focusComponent(id: string | null) {
    if (!this.model) return;
    const ids = id ? [id, ...this.model.descendantsOf(id)] : undefined;
    const sphere = this.model.worldSphere(ids);
    this.rig.frameSphere(sphere.center, sphere.radius, true);
  }

  // ───────────── sección ─────────────

  setClip(state: ClipState) {
    this.clipState = state;
    this.applyClip();
  }

  private activeClipPlanes(): Plane[] {
    const st = this.clipState;
    if (!st || !st.enabled || !this.model) return [];
    const box = this.model.worldBounds();
    if (box.isEmpty()) return [];
    const planes: Plane[] = [];
    for (const axis of ['x', 'y', 'z'] as const) {
      const a = st.axes[axis];
      if (!a.on) continue;
      const pos = box.min[axis] + (box.max[axis] - box.min[axis]) * a.t;
      const n = new Vector3();
      n[axis] = a.flip ? 1 : -1;
      planes.push(new Plane(n, a.flip ? -pos : pos));
    }
    return planes;
  }

  private applyClip() {
    if (!this.model) return;
    const planes = this.activeClipPlanes();
    this.model.setClipPlanes(planes);
    const st = this.clipState;
    if (st?.enabled) {
      const box = this.model.worldBounds();
      const defs = (['x', 'y', 'z'] as const)
        .filter((a) => st.axes[a].on)
        .map((axis) => ({ axis, pos: box.min[axis] + (box.max[axis] - box.min[axis]) * st.axes[axis].t, box }));
      this.overlay.setSectionPlanes(defs);
    } else this.overlay.setSectionPlanes([]);
    this.invalidate();
  }

  // ───────────── marcadores y medidas ─────────────

  private localToWorld = (p: [number, number, number]) => {
    const v = new Vector3(...p);
    return this.model ? this.model.group.localToWorld(v) : v;
  };

  setMarkers(markers: Marker[]) {
    this.markerModels = markers;
    this.overlay.setMarkers(markers, this.localToWorld);
    this.invalidate();
  }
  setMeasurements(items: Measurement[]) {
    this.measureModels = items;
    this.overlay.setMeasurements(items, this.localToWorld);
    this.invalidate();
  }
  setPendingPoint(local: [number, number, number] | null) {
    this.overlay.setPending(local ? this.localToWorld(local) : null);
    this.invalidate();
  }
  private syncOverlayData() {
    this.overlay.setMarkers(this.markerModels, this.localToWorld);
    this.overlay.setMeasurements(this.measureModels, this.localToWorld);
  }

  /** Proyecta un punto local del modelo a píxeles del contenedor. `visible` indica si está delante de la cámara. */
  project(local: [number, number, number]): { x: number; y: number; visible: boolean } {
    const v = this.localToWorld(local).project(this.rig.camera);
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, visible: v.z > -1 && v.z < 1 };
  }

  // ───────────── vistas ─────────────

  goToPreset(p: ViewPreset, animate = true) {
    this.rig.goToPreset(p, animate);
  }
  resetView(animate = true) {
    this.rig.goToPreset(INITIAL_VIEW, animate);
  }
  frameAll(animate = true) {
    this.rig.frameBounds(undefined, animate);
  }
  getViewState(): ViewState {
    return this.rig.getState();
  }

  // ───────────── salida ─────────────

  async capture(): Promise<Blob | null> {
    if (this.lost) return null;
    this.render();
    return new Promise((resolve) => this.canvas.toBlob((b) => resolve(b), 'image/png'));
  }

  getStats(): EngineStats {
    const i = this.renderer.info;
    return {
      calls: i.render.calls,
      triangles: i.render.triangles,
      geometries: i.memory.geometries,
      textures: i.memory.textures,
      programs: i.programs?.length ?? 0,
      pixelRatio: this.renderer.getPixelRatio(),
      width: this.canvas.width,
      height: this.canvas.height,
      profile: this.effectiveProfile,
      frames: this.frames,
    };
  }

  get profile(): QualityProfileId {
    return this.profileId;
  }

  /** Estado de bucle (para pruebas de renderizado bajo demanda). */
  get loopActive(): boolean {
    return this.raf !== 0;
  }
  get frameCount(): number {
    return this.frames;
  }
  get domElement(): HTMLCanvasElement {
    return this.canvas;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.restoreTimer);
    (window.cancelIdleCallback ?? clearTimeout)(this.bvhRaf);
    this.bvhToken++;
    this.ro.disconnect();
    for (const c of this.cleanups) c();
    this.rig.dispose();
    this.model?.dispose();
    this.model = null;
    this.overlay.dispose();
    this.lights.dispose();
    if (this.grid) {
      this.grid.geometry.dispose();
      (this.grid.material as LineBasicMaterial).dispose();
    }
    this.ground.geometry.dispose();
    (this.ground.material as ShadowMaterial).dispose();
    this.teardownRenderer(true);
    this.events.clear();
  }
}
