import { createStore, type StoreApi } from 'zustand/vanilla';
import { ViewerEngine, type PickResult } from '../engine/ViewerEngine';
import { disposeObject } from '../engine/dispose';
import type {
  Axis,
  CameraMode,
  ClipState,
  ComponentNode,
  ComponentState,
  DisplayMode,
  LengthUnit,
  Marker,
  Measurement,
  ModelInfo,
  OrientationProfile,
  ToolId,
  UnitsInfo,
  ViewState,
} from '../core/types';
import { DEFAULT_CLIP } from '../core/types';
import type { ViewId } from '../core/views.types';
import { VIEW_BY_ID } from '../core/views';
import { axesCompatible } from '../core/orientation';
import { isValidViewState } from '../engine/CameraRig';
import { bundleFromFiles, importModel, type ImportBundle, type ImportProgress } from '../import/importModel';
import { ImportError, toImportError } from '../import/errors';
import { prefersReducedMotion, usePrefs, type Prefs } from '../state/prefs';
import { LocalFileSource } from '../import/sources';
import { suggestTeethFromNames, toothArch, isValidFdi, type Arch } from '../core/teeth';
import { deleteModel, hasSavedHint, persistSupported, readModel, saveModel, updateExtras, type SavedExtras, type SavedModel } from '../state/persist';
import type { SlotId } from '../state/ui';
import { useUI } from '../state/ui';

export interface SessionError {
  title: string;
  message: string;
  hint?: string;
  code: string;
}

export interface Bookmark {
  id: string;
  label: string;
  state: ViewState;
}

export interface SessionState {
  id: SlotId;
  status: 'empty' | 'loading' | 'ready';
  progress: ImportProgress | null;
  loadingName: string | null;
  error: SessionError | null;
  info: ModelInfo | null;
  orientation: OrientationProfile | null;
  units: UnitsInfo | null;
  components: Record<string, ComponentState>;
  selectedId: string | null;
  focusMode: boolean;
  displayMode: DisplayMode;
  globalOpacity: number;
  cameraMode: CameraMode;
  viewId: ViewId;
  tool: ToolId;
  clip: ClipState;
  markers: Marker[];
  measurements: Measurement[];
  pending: [number, number, number] | null;
  bookmarks: Bookmark[];
  fps: number | null;
  profile: string;
  contextLost: boolean;
  pickingReady: boolean;
  engineReady: boolean;
  /** Número FDI por componente. */
  teeth: Record<string, string>;
  teethSource: 'none' | 'metadata' | 'manual';
  /** Sugerencias por nombre, pendientes de confirmar por el usuario. */
  toothSuggestions: Record<string, string>;
  stageCount: number;
  stage: number;
  playing: boolean;
  speed: number;
  loop: boolean;
  ghost: boolean;
}

const initial = (id: SlotId, restoring = false): SessionState => ({
  id,
  status: restoring ? 'loading' : 'empty',
  progress: restoring ? { stage: 'reading', fraction: null } : null,
  loadingName: restoring ? 'último modelo' : null,
  error: null,
  info: null,
  orientation: null,
  units: null,
  components: {},
  selectedId: null,
  focusMode: false,
  displayMode: 'original',
  globalOpacity: 1,
  cameraMode: 'perspective',
  viewId: 'three-quarter',
  tool: 'navigate',
  clip: structuredClone(DEFAULT_CLIP),
  markers: [],
  measurements: [],
  pending: null,
  bookmarks: [],
  fps: null,
  profile: 'balanced',
  contextLost: false,
  pickingReady: false,
  engineReady: false,
  teeth: {},
  teethSource: 'none',
  toothSuggestions: {},
  stageCount: 0,
  stage: 0,
  playing: false,
  speed: 1,
  loop: false,
  ghost: false,
});

let uid = 1;

/**
 * Sesión de visualización: un motor + su estado de aplicación. La UI solo habla con la sesión;
 * la sesión traduce acciones a llamadas del motor y refleja el estado en un store reactivo.
 */
export class Session {
  readonly store: StoreApi<SessionState>;
  engine: ViewerEngine | null = null;
  private abort: AbortController | null = null;
  private subs: Array<() => void> = [];
  private lastPrefs: Prefs | null = null;
  private loadToken = 0;

  private lastBundle: ImportBundle | null = null;
  private extrasTimer = 0;
  private restorePending: boolean;
  private warnedStorage = false;

  constructor(readonly id: SlotId) {
    // Si hay un modelo guardado, el estado inicial es «cargando» para no parpadear el estado vacío.
    this.restorePending = persistSupported && hasSavedHint(id) && usePrefs.getState().rememberModel;
    this.store = createStore<SessionState>(() => initial(id, this.restorePending));
  }

  get state(): SessionState {
    return this.store.getState();
  }
  private set(p: Partial<SessionState>) {
    this.store.setState(p);
  }

  // ───────────── ciclo de vida ─────────────

  attach(container: HTMLElement) {
    if (this.engine) return;
    const prefs = usePrefs.getState();
    const engine = new ViewerEngine(container, { reducedMotion: prefersReducedMotion(prefs.motion) });
    this.engine = engine;
    this.applyPrefs(prefs);
    this.subs.push(
      usePrefs.subscribe((p) => this.applyPrefs(p)),
      engine.events.on('click', ({ hit }) => this.onClick(hit)),
      engine.events.on('stats', ({ fps }) => this.set({ fps: Math.round(fps) })),
      engine.events.on('quality', ({ profile }) => this.set({ profile })),
      engine.events.on('contextLost', () => this.set({ contextLost: true })),
      engine.events.on('contextRestored', () => this.set({ contextLost: false })),
      engine.events.on('bvh', ({ ready }) => this.set({ pickingReady: ready })),
      engine.events.on('stage', ({ stage, playing }) => this.set({ stage, playing })),
    );
    engine.rig.onUserInput = () => {
      if (this.state.viewId !== 'custom') this.set({ viewId: 'custom' });
    };
    // Guarda cámara, modo y ajustes poco después de cada cambio, y al ocultar la pestaña.
    const unsubStore = this.store.subscribe((s, p) => {
      if (s.displayMode !== p.displayMode || s.globalOpacity !== p.globalOpacity || s.orientation !== p.orientation || s.units !== p.units || s.components !== p.components || s.teeth !== p.teeth || s.stage !== p.stage) this.scheduleExtras();
    });
    const offCam = engine.rig.onChange(() => this.scheduleExtras());
    const flush = () => document.visibilityState === 'hidden' && this.flushExtras();
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);
    this.subs.push(unsubStore, offCam, () => document.removeEventListener('visibilitychange', flush), () => window.removeEventListener('pagehide', flush));
    this.set({ engineReady: true, profile: engine.activeProfile });
    if (this.restorePending) {
      this.restorePending = false;
      void this.restore();
    }
  }

  // ───────────── persistencia local ─────────────

  private async persistBundle(b: ImportBundle) {
    if (!persistSupported || !usePrefs.getState().rememberModel || !(b.primary instanceof LocalFileSource)) return;
    const files = [{ name: b.primary.name, type: b.primary.blob.type, blob: b.primary.blob as Blob }];
    for (const [name, f] of b.resources ?? []) files.push({ name, type: f.type, blob: f });
    try {
      await saveModel({ slot: this.id, name: b.primary.name, savedAt: Date.now(), primary: b.primary.name, files, metadata: b.metadata ?? null, extras: this.collectExtras() });
    } catch {
      if (!this.warnedStorage) {
        this.warnedStorage = true;
        useUI.getState().toast('info', 'No se pudo recordar el modelo (almacenamiento lleno o bloqueado). Funciona igual, pero no se conservará al recargar.');
      }
    }
  }

  private collectExtras(): SavedExtras {
    const s = this.state;
    return {
      camera: this.engine?.getViewState(),
      displayMode: s.displayMode,
      globalOpacity: s.globalOpacity,
      orientation: s.orientation ? { up: s.orientation.up, front: s.orientation.front, verified: s.orientation.verified, source: s.orientation.source } : undefined,
      units: s.units ?? undefined,
      hidden: Object.entries(s.components).filter(([, c]) => !c.visible).map(([id]) => id),
      teeth: s.teethSource === 'manual' ? s.teeth : undefined,
      teethSource: s.teethSource,
      stage: s.stageCount ? s.stage : undefined,
    };
  }

  private scheduleExtras() {
    if (this.state.status !== 'ready' || !persistSupported || !usePrefs.getState().rememberModel) return;
    window.clearTimeout(this.extrasTimer);
    this.extrasTimer = window.setTimeout(() => this.flushExtras(), 1200);
  }

  private flushExtras() {
    window.clearTimeout(this.extrasTimer);
    if (this.state.status !== 'ready' || !this.lastBundle || !usePrefs.getState().rememberModel) return;
    void updateExtras(this.id, this.collectExtras()).catch(() => undefined);
  }

  /** Reabre el modelo guardado tras recargar la página. */
  private async restore() {
    try {
      const rec = await readModel(this.id);
      if (!rec) throw new Error('sin registro');
      this.set({ loadingName: rec.name });
      const toFile = (f: SavedModel['files'][number]) => new File([f.blob], f.name, { type: f.type });
      const primary = rec.files.find((f) => f.name === rec.primary) ?? rec.files[0];
      const resources = new Map<string, File>(rec.files.filter((f) => f !== primary).map((f) => [f.name.toLowerCase(), toFile(f)]));
      await this.load({ primary: new LocalFileSource(toFile(primary)), resources, metadata: rec.metadata }, { restore: rec });
    } catch {
      await deleteModel(this.id);
      this.set({ ...initial(this.id), engineReady: this.state.engineReady, profile: this.state.profile });
    }
  }

  private applyExtras(x: SavedExtras) {
    const e = this.engine;
    const m = e?.model;
    if (!e || !m) return;
    if (x.orientation && (x.orientation.up !== m.info.orientation.up || x.orientation.front !== m.info.orientation.front || x.orientation.verified !== m.info.orientation.verified)) {
      m.info.orientation = { up: x.orientation.up, front: x.orientation.front, verified: x.orientation.verified, source: x.orientation.source };
      this.set({ orientation: m.info.orientation });
      e.recalibrate();
    }
    if (x.units) {
      m.info.units = x.units;
      this.set({ units: x.units });
    }
    if (x.displayMode && ['original', 'solid', 'neutral', 'wireframe', 'normals'].includes(x.displayMode)) this.setDisplayMode(x.displayMode as DisplayMode);
    if (typeof x.globalOpacity === 'number') this.setGlobalOpacity(x.globalOpacity);
    if (x.teethSource === 'manual' && x.teeth) {
      const ok = Object.fromEntries(Object.entries(x.teeth).filter(([id, t]) => m.states.has(id) && isValidFdi(t)));
      this.set({ teeth: ok, teethSource: 'manual', toothSuggestions: {} });
      e.setTeeth(ok);
    }
    if (typeof x.stage === 'number' && this.state.stageCount) this.setStage(x.stage);
    for (const id of x.hidden ?? []) if (m.states.has(id)) m.setVisible(id, false);
    this.syncComponents();
    if (x.camera && isValidViewState(x.camera)) {
      e.rig.setState(x.camera, false);
      this.set({ cameraMode: x.camera.mode, viewId: 'custom' });
    }
  }

  detach() {
    this.flushExtras();
    window.clearTimeout(this.extrasTimer);
    this.loadToken++;
    this.lastPrefs = null;
    this.abort?.abort();
    for (const u of this.subs) u();
    this.subs = [];
    this.engine?.dispose();
    this.engine = null;
    this.set({ ...initial(this.id) });
  }

  private applyPrefs(p: Prefs) {
    const e = this.engine;
    if (!e) return;
    const last = this.lastPrefs;
    this.lastPrefs = p;
    const changed = <K extends keyof Prefs>(k: K) => !last || last[k] !== p[k];
    if (last && changed('rememberModel')) {
      if (!p.rememberModel) void deleteModel(this.id);
      else if (this.lastBundle && this.state.status === 'ready') void this.persistBundle(this.lastBundle);
    }
    if (changed('background')) e.setBackground(p.background);
    if (changed('lighting')) e.setLightingMode(p.lighting);
    if (changed('ground') || changed('grid')) e.setGround(p.ground, p.grid);
    if (changed('tone')) e.setToneMapping(p.tone);
    if (changed('shading')) e.setShading(p.shading);
    e.setRigSettings({
      rotationMode: p.rotationMode,
      rotateSensitivity: p.rotateSensitivity,
      panSensitivity: p.panSensitivity,
      zoomSensitivity: p.zoomSensitivity,
      inertia: p.inertia,
      minDistanceFactor: p.approachLimit,
      reducedMotion: prefersReducedMotion(p.motion),
    });
    if (changed('quality')) {
      e.setQualityProfile(p.quality);
      if (Object.keys(p.qualityOverrides).length) e.setQualityOverrides(p.qualityOverrides);
    } else if (changed('qualityOverrides')) {
      // Reaplica el perfil base y luego los ajustes manuales vigentes.
      e.setQualityProfile(p.quality);
      e.setQualityOverrides(p.qualityOverrides);
    }
  }

  /** Escena de presentación: iluminación de estudio y suelo con sombra; al salir vuelve a las preferencias. */
  setPresentationScene(on: boolean) {
    const e = this.engine;
    if (!e) return;
    const p = usePrefs.getState();
    e.setLightingMode(on ? 'studio' : p.lighting);
    e.setGround(on ? true : p.ground, on ? false : p.grid);
    if (!on) e.setPresentationSpin(false);
  }

  setSpin(on: boolean) {
    this.engine?.setPresentationSpin(on);
  }

  // ───────────── carga de modelos ─────────────

  async loadFiles(files: File[]) {
    try {
      const bundle = await bundleFromFiles(files);
      await this.load(bundle);
    } catch (e) {
      this.fail(toImportError(e));
    }
  }

  async load(bundle: ImportBundle, opts: { restore?: SavedModel } = {}) {
    const engine = this.engine;
    if (!engine) return;
    this.abort?.abort();
    const ctrl = new AbortController();
    this.abort = ctrl;
    const token = ++this.loadToken;
    this.set({ status: 'loading', progress: { stage: 'reading', fraction: 0 }, loadingName: bundle.primary.name, error: null });
    try {
      const imported = await importModel(bundle, {
        signal: ctrl.signal,
        onProgress: (progress) => token === this.loadToken && this.set({ progress }),
      });
      if (token !== this.loadToken || this.engine !== engine) {
        // Llegó tarde: se descarta liberando recursos.
        disposeObject(imported.root);
        return;
      }
      const keep = usePrefs.getState().keepView && this.state.info ? engine.rig.getNormalized() : null;
      this.resetModelState();
      engine.setModel(imported);
      if (keep) engine.rig.setNormalized(keep);
      this.set({
        status: 'ready',
        progress: null,
        loadingName: null,
        info: imported.info,
        orientation: imported.info.orientation,
        units: imported.info.units,
        pickingReady: false,
        viewId: keep ? 'custom' : 'three-quarter',
      });
      this.syncComponents();
      this.initTeethAndPlan(imported.info);
      this.lastBundle = bundle;
      if (opts.restore) this.applyExtras(opts.restore.extras);
      else void this.persistBundle(bundle);
    } catch (e) {
      if (token !== this.loadToken) return;
      if (opts.restore) void deleteModel(this.id);
      const err = toImportError(e);
      if (err.code === 'CANCELLED') {
        this.set({ status: this.state.info ? 'ready' : 'empty', progress: null, loadingName: null });
      } else this.fail(err);
    }
  }

  /** Dientes declarados por el proveedor (verificados) o sugerencias por nombre (a confirmar), y plan por etapas. */
  private initTeethAndPlan(info: ModelInfo) {
    const flat: ComponentNode[] = [];
    const walk = (nodes: ComponentNode[]) => nodes.forEach((n) => (flat.push(n), walk(n.children)));
    walk(info.tree);
    const declared = Object.fromEntries(flat.filter((n) => n.tooth).map((n) => [n.id, n.tooth!]));
    const hasDeclared = Object.keys(declared).length > 0;
    const suggestions = hasDeclared ? {} : suggestTeethFromNames(flat.filter((n) => n.kind === 'mesh' || n.children.length === 0 || /^\D*\d{2}$/.test(n.name)).map((n) => ({ id: n.id, name: n.name })));
    this.set({
      teeth: declared,
      teethSource: hasDeclared ? 'metadata' : 'none',
      toothSuggestions: suggestions,
      stageCount: info.plan?.stages.length ?? 0,
      stage: 0,
      playing: false,
    });
    this.engine?.setTeeth(declared);
    this.engine?.setPlan(info.plan ?? null);
  }

  // ───────────── dientes ─────────────

  applyToothSuggestions() {
    const sug = this.state.toothSuggestions;
    if (!Object.keys(sug).length) return;
    this.set({ teeth: sug, teethSource: 'manual', toothSuggestions: {} });
    this.engine?.setTeeth(sug);
  }

  /** Asigna (o quita, con null) un número FDI a un componente; un número solo puede estar en un componente. */
  assignTooth(componentId: string, tooth: string | null) {
    const next = { ...this.state.teeth };
    if (tooth) {
      if (!isValidFdi(tooth)) return;
      for (const [id, t] of Object.entries(next)) if (t === tooth) delete next[id];
      next[componentId] = tooth;
    } else delete next[componentId];
    this.set({ teeth: next, teethSource: Object.keys(next).length ? 'manual' : 'none' });
    this.engine?.setTeeth(next);
  }

  clearTeeth() {
    this.set({ teeth: {}, teethSource: 'none' });
    this.engine?.setTeeth({});
  }

  toothComponent(tooth: string): string | null {
    for (const [id, t] of Object.entries(this.state.teeth)) if (t === tooth) return id;
    return null;
  }

  selectTooth(tooth: string) {
    const id = this.toothComponent(tooth);
    if (id) this.select(this.state.selectedId === id ? null : id);
  }

  setArchVisible(arch: Arch, visible: boolean) {
    const m = this.engine?.model;
    if (!m) return;
    for (const [id, t] of Object.entries(this.state.teeth)) if (toothArch(t) === arch) m.setVisible(id, visible);
    this.syncComponents();
  }

  isolateTooth(tooth: string) {
    const id = this.toothComponent(tooth);
    if (id) this.isolate(id);
  }

  // ───────────── seguimiento por etapas ─────────────

  setStage(stage: number) {
    const e = this.engine;
    if (!e || !this.state.stageCount) return;
    e.pausePlan();
    e.setStage(stage);
    this.set({ stage: e.model?.stageValue ?? stage, playing: false });
  }

  stepStage(delta: number) {
    this.setStage(Math.round(this.state.stage) + delta);
  }

  togglePlay() {
    const e = this.engine;
    if (!e || !this.state.stageCount) return;
    if (e.isPlanPlaying) e.pausePlan();
    else {
      if (this.state.stage >= this.state.stageCount - 1) e.setStage(0);
      e.playPlan(this.state.speed, this.state.loop);
    }
  }

  setSpeed(speed: number) {
    this.set({ speed });
    if (this.engine?.isPlanPlaying) this.engine.playPlan(speed, this.state.loop);
  }

  setLoop(loop: boolean) {
    this.set({ loop });
    if (this.engine?.isPlanPlaying) this.engine.playPlan(this.state.speed, loop);
  }

  setGhost(on: boolean) {
    this.set({ ghost: on });
    this.engine?.setGhost(on);
  }

  private fail(err: ImportError) {
    this.set({
      status: this.state.info ? 'ready' : 'empty',
      progress: null,
      loadingName: null,
      error: { title: err.title, message: err.message, hint: err.hint, code: err.code },
    });
    useUI.getState().toast('error', `${err.title}: ${err.message}`);
  }

  cancelLoad() {
    this.loadToken++;
    this.abort?.abort();
    this.set({ status: this.state.info ? 'ready' : 'empty', progress: null, loadingName: null });
  }

  dismissError() {
    this.set({ error: null });
  }

  /** Quita el modelo y libera todos sus recursos. */
  clearModel() {
    this.lastBundle = null;
    window.clearTimeout(this.extrasTimer);
    void deleteModel(this.id);
    this.loadToken++;
    this.abort?.abort();
    this.engine?.setModel(null);
    this.set({ ...initial(this.id), engineReady: this.state.engineReady, profile: this.state.profile });
  }

  private resetModelState() {
    const keep = { id: this.id, engineReady: this.state.engineReady, profile: this.state.profile, cameraMode: this.state.cameraMode };
    this.set({ ...initial(this.id), ...keep });
    this.engine?.setCameraMode(keep.cameraMode);
    this.engine?.setDisplayMode('original');
    this.engine?.setGlobalOpacity(1);
    this.engine?.setClip(DEFAULT_CLIP);
    this.engine?.setSelection(null, false);
  }

  // ───────────── componentes ─────────────

  private syncComponents() {
    const m = this.engine?.model;
    if (!m) return;
    const rec: Record<string, ComponentState> = {};
    for (const [id, s] of m.states) rec[id] = { ...s };
    this.set({ components: rec });
    this.engine?.componentsChanged();
  }

  findNode(id: string): ComponentNode | null {
    const walk = (nodes: ComponentNode[]): ComponentNode | null => {
      for (const n of nodes) {
        if (n.id === id) return n;
        const r = walk(n.children);
        if (r) return r;
      }
      return null;
    };
    return walk(this.state.info?.tree ?? []);
  }

  setVisible(id: string, visible: boolean) {
    const m = this.engine?.model;
    if (!m) return;
    for (const cid of [id, ...m.descendantsOf(id)]) m.setVisible(cid, visible);
    // Si se hace visible un hijo, el ancestro debe serlo.
    if (visible) {
      let p = m.parent(id);
      while (p) {
        m.setVisible(p, true);
        p = m.parent(p);
      }
    }
    this.syncComponents();
    this.refreshSelectionBox();
  }

  isolate(id: string) {
    this.engine?.model?.isolate(id);
    this.syncComponents();
    this.refreshSelectionBox();
  }

  showAll() {
    this.engine?.model?.showAll();
    this.syncComponents();
    this.refreshSelectionBox();
  }

  setComponentOpacity(id: string, v: number) {
    const m = this.engine?.model;
    if (!m) return;
    // La opacidad de un grupo se multiplica con la de sus hijos al renderizar.
    m.setOpacity(id, v);
    this.syncComponents();
  }

  setComponentColor(id: string, color: string | null) {
    const m = this.engine?.model;
    if (!m) return;
    m.setColor(id, color);
    this.syncComponents();
  }

  resetComponent(id: string) {
    this.engine?.model?.resetComponent(id);
    this.syncComponents();
  }

  resetAppearance() {
    this.engine?.model?.resetAll();
    this.engine?.setDisplayMode('original');
    this.engine?.setGlobalOpacity(1);
    this.set({ displayMode: 'original', globalOpacity: 1 });
    this.syncComponents();
  }

  select(id: string | null) {
    this.set({ selectedId: id });
    this.engine?.setSelection(id, this.state.focusMode);
  }

  setFocusMode(on: boolean) {
    this.set({ focusMode: on });
    this.engine?.setSelection(this.state.selectedId, on);
  }

  frameSelection() {
    this.engine?.focusComponent(this.state.selectedId);
    this.set({ viewId: 'custom' });
  }

  private refreshSelectionBox() {
    this.engine?.setSelection(this.state.selectedId, this.state.focusMode);
  }

  // ───────────── cámara y vistas ─────────────

  setCameraMode(mode: CameraMode) {
    this.engine?.setCameraMode(mode);
    this.set({ cameraMode: mode });
  }

  goToView(id: ViewId) {
    const e = this.engine;
    if (!e || !e.model) return;
    if (id === 'custom') return;
    const preset = VIEW_BY_ID[id];
    if (!preset) return;
    e.goToPreset(preset);
    this.set({ viewId: id });
  }

  resetView() {
    this.engine?.resetView();
    this.set({ viewId: 'three-quarter' });
  }

  frameAll() {
    this.engine?.frameAll();
    this.set({ viewId: 'custom' });
  }

  saveBookmark(): Bookmark | null {
    const e = this.engine;
    if (!e?.model) return null;
    const n = this.state.bookmarks.length + 1;
    const b: Bookmark = { id: `b${uid++}`, label: `Vista ${n}`, state: e.getViewState() };
    this.set({ bookmarks: [...this.state.bookmarks, b] });
    return b;
  }

  applyBookmark(id: string) {
    const b = this.state.bookmarks.find((x) => x.id === id);
    if (!b || !this.engine) return;
    this.engine.rig.setState(b.state, true);
    this.set({ cameraMode: b.state.mode, viewId: 'custom' });
  }

  removeBookmark(id: string) {
    this.set({ bookmarks: this.state.bookmarks.filter((b) => b.id !== id) });
  }

  renameBookmark(id: string, label: string) {
    this.set({ bookmarks: this.state.bookmarks.map((b) => (b.id === id ? { ...b, label: label.slice(0, 40) } : b)) });
  }

  /** Estado de visualización serializable (cámara, modos, componentes, sección). Sin datos del paciente. */
  exportViewState(): string {
    const s = this.state;
    return JSON.stringify(
      {
        schema: 'dentivisual-view/1',
        camera: this.engine?.getViewState(),
        displayMode: s.displayMode,
        globalOpacity: s.globalOpacity,
        clip: s.clip,
        components: s.components,
      },
      null,
      2,
    );
  }

  importViewState(text: string): boolean {
    try {
      const o = JSON.parse(text) as { schema?: string; camera?: unknown; displayMode?: DisplayMode; globalOpacity?: number; clip?: ClipState };
      if (o.schema !== 'dentivisual-view/1' || !isValidViewState(o.camera)) return false;
      this.engine?.rig.setState(o.camera as ViewState, true);
      this.set({ cameraMode: (o.camera as ViewState).mode, viewId: 'custom' });
      if (o.displayMode && ['original', 'solid', 'neutral', 'wireframe', 'normals'].includes(o.displayMode)) this.setDisplayMode(o.displayMode);
      if (typeof o.globalOpacity === 'number') this.setGlobalOpacity(o.globalOpacity);
      return true;
    } catch {
      return false;
    }
  }

  // ───────────── visualización ─────────────

  setDisplayMode(mode: DisplayMode) {
    this.engine?.setDisplayMode(mode);
    this.set({ displayMode: mode });
  }

  setGlobalOpacity(v: number) {
    const c = Math.min(1, Math.max(0.02, v));
    this.engine?.setGlobalOpacity(c);
    this.set({ globalOpacity: c });
  }

  // ───────────── herramientas ─────────────

  setTool(tool: ToolId) {
    const s = this.state;
    if (s.tool === tool) tool = 'navigate';
    if (s.pending) {
      this.engine?.setPendingPoint(null);
      this.set({ pending: null });
    }
    this.set({ tool });
    if (tool === 'section' && !s.clip.enabled) this.setClip({ enabled: true });
  }

  private onClick(hit: PickResult | null) {
    const { tool } = this.state;
    if (tool === 'measure') {
      if (!hit) return;
      const pending = this.state.pending;
      if (!pending) {
        this.set({ pending: hit.local });
        this.engine?.setPendingPoint(hit.local);
      } else {
        const m: Measurement = { id: `m${uid++}`, a: pending, b: hit.local };
        const list = [...this.state.measurements, m];
        this.set({ measurements: list, pending: null });
        this.engine?.setPendingPoint(null);
        this.engine?.setMeasurements(list);
      }
    } else if (tool === 'marker') {
      if (!hit) return;
      const list = [...this.state.markers, { id: `k${uid++}`, local: hit.local, label: `Marcador ${this.state.markers.length + 1}` }];
      this.set({ markers: list });
      this.engine?.setMarkers(list);
    } else {
      this.select(hit?.componentId ?? null);
    }
  }

  removeMarker(id: string) {
    const list = this.state.markers.filter((m) => m.id !== id);
    this.set({ markers: list });
    this.engine?.setMarkers(list);
  }
  renameMarker(id: string, label: string) {
    const list = this.state.markers.map((m) => (m.id === id ? { ...m, label: label.slice(0, 60) } : m));
    this.set({ markers: list });
    this.engine?.setMarkers(list);
  }
  removeMeasurement(id: string) {
    const list = this.state.measurements.filter((m) => m.id !== id);
    this.set({ measurements: list });
    this.engine?.setMeasurements(list);
  }
  clearAnnotations() {
    this.set({ markers: [], measurements: [], pending: null });
    this.engine?.setMarkers([]);
    this.engine?.setMeasurements([]);
    this.engine?.setPendingPoint(null);
  }

  setClip(patch: Partial<ClipState> | ((c: ClipState) => ClipState)) {
    const next = typeof patch === 'function' ? patch(this.state.clip) : { ...this.state.clip, ...patch };
    this.set({ clip: next });
    this.engine?.setClip(next);
  }

  // ───────────── calibración ─────────────

  setOrientation(up: Axis, front: Axis) {
    const m = this.engine?.model;
    if (!m || !axesCompatible(up, front)) return false;
    m.info.orientation = { up, front, verified: false, source: 'manual' };
    this.set({ orientation: m.info.orientation });
    this.engine?.recalibrate();
    this.set({ viewId: 'three-quarter' });
    return true;
  }

  verifyOrientation(verified: boolean) {
    const m = this.engine?.model;
    if (!m) return;
    m.info.orientation = { ...m.info.orientation, verified, source: verified ? 'manual' : m.info.orientation.source };
    this.set({ orientation: m.info.orientation });
  }

  setUnits(unit: LengthUnit, verified: boolean) {
    const m = this.engine?.model;
    if (!m) return;
    m.info.units = { unit, verified: verified && unit !== 'unknown', source: 'manual' };
    this.set({ units: m.info.units });
  }

  // ───────────── salida ─────────────

  async capture(): Promise<boolean> {
    const blob = await this.engine?.capture();
    if (!blob) return false;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dentivisual-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    return true;
  }
}

export const sessions: Record<SlotId, Session> = { A: new Session('A'), B: new Session('B') };
