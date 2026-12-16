import {
  Box3,
  Color,
  DoubleSide,
  Group,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshNormalMaterial,
  MeshStandardMaterial,
  Object3D,
  Plane,
  Sphere,
  Vector3,
  type BufferGeometry,
} from 'three';
import type { ComponentNode, ComponentState, DisplayMode, ModelInfo, ShadingMode } from '../core/types';
import { orientationMatrix } from '../core/orientation';
import { Matrix4, Quaternion } from 'three';
import { poseAt, type TreatmentPlan } from '../core/plan';
import type { ToothId } from '../core/teeth';
import { disposeMaterial, disposeObject } from './dispose';

interface MeshRecord {
  mesh: Mesh;
  /** ids de componente desde la raíz hasta la malla (inclusive). */
  path: string[];
  original: Material | Material[];
  /** Materiales propios modificados (opacidad/color/corte). Se liberan con el modelo. */
  work: Map<string, Material | Material[]>;
  triangles: number;
}

const FOCUS_DIM = 0.1;
const _vt = new Vector3();
const _vc = new Vector3();
const _q = new Quaternion();
const _mR = new Matrix4();
const _mA = new Matrix4();
const _mB = new Matrix4();
const _mP = new Matrix4();

function makeSharedMaterial(mode: DisplayMode): Material | null {
  switch (mode) {
    case 'solid':
      return new MeshStandardMaterial({ color: '#b4b9c1', roughness: 0.92, metalness: 0, envMapIntensity: 0.6 });
    case 'neutral':
      return new MeshStandardMaterial({ color: '#d9d4c9', roughness: 0.58, metalness: 0, envMapIntensity: 0.85 });
    case 'wireframe':
      return new MeshBasicMaterial({ color: '#9db6de', wireframe: true, toneMapped: false });
    case 'normals':
      return new MeshNormalMaterial();
    default:
      return null;
  }
}

export interface ClipPlanes {
  planes: Plane[];
}

/**
 * Contenedor del modelo en la escena: componentes, apariencia no destructiva (los materiales originales
 * nunca se modifican), calibración de orientación y limpieza completa de recursos.
 */
export class SceneModel {
  /** Grupo calibrado: lleva el marco del archivo al marco de escena (Y arriba, Z anterior). */
  readonly group = new Group();
  readonly info: ModelInfo;
  private readonly fileRoot: Object3D;
  private records: MeshRecord[] = [];
  private nodes = new Map<string, Object3D>();
  private meshToId = new Map<Mesh, string>();
  private idToRecords = new Map<string, MeshRecord[]>();
  private parentOf = new Map<string, string | null>();
  states = new Map<string, ComponentState>();
  private shared = new Map<DisplayMode, Material>();
  private mode: DisplayMode = 'original';
  private globalOpacity = 1;
  private shading: ShadingMode = 'smooth';
  private clip: Plane[] = [];
  private selectedId: string | null = null;
  private focusOn = false;
  private disposed = false;
  // Plan de tratamiento: transformaciones por diente (no se toca la geometría, solo la matriz del nodo).
  private teethNodes = new Map<ToothId, { id: string; obj: Object3D; m0: Matrix4; c: Vector3 }>();
  private plan: TreatmentPlan | null = null;
  private stage = 0;
  private ghost: Group | null = null;
  private ghostOn = false;
  private ghostMat: MeshBasicMaterial | null = null;

  constructor(root: Object3D, info: ModelInfo) {
    this.info = info;
    this.fileRoot = root;
    this.group.name = 'model-calibrated';
    this.group.add(root);
    this.applyOrientation();
    this.index(info.tree, root);
    for (const m of ['solid', 'neutral', 'wireframe', 'normals'] as DisplayMode[]) {
      const mat = makeSharedMaterial(m);
      if (mat) this.shared.set(m, mat);
    }
    this.refreshAll();
  }

  /** Reaplica la orientación (tras calibración manual). Solo rota; nunca escala ni altera la geometría. */
  applyOrientation() {
    const o = this.info.orientation;
    const e = orientationMatrix(o);
    const m = new Matrix4().set(e[0], e[1], e[2], 0, e[3], e[4], e[5], 0, e[6], e[7], e[8], 0, 0, 0, 0, 1);
    this.group.quaternion.setFromRotationMatrix(m);
    this.group.updateMatrixWorld(true);
  }

  // ───────────── índice de componentes ─────────────

  /** Reconstruye ids a partir del árbol declarado por el importador (recorrido paralelo al grafo de escena). */
  private index(tree: ComponentNode[], root: Object3D) {
    const visit = (node: ComponentNode, obj: Object3D, path: string[], parent: string | null) => {
      this.nodes.set(node.id, obj);
      this.parentOf.set(node.id, parent);
      this.states.set(node.id, { visible: obj.visible, opacity: 1, color: null });
      const p = [...path, node.id];
      if ((obj as Mesh).isMesh) {
        const mesh = obj as Mesh;
        const rec: MeshRecord = {
          mesh,
          path: p,
          original: mesh.material,
          work: new Map(),
          triangles: node.triangles,
        };
        this.records.push(rec);
        this.meshToId.set(mesh, node.id);
        for (const id of p) {
          const arr = this.idToRecords.get(id) ?? [];
          arr.push(rec);
          this.idToRecords.set(id, arr);
        }
      }
      // Los hijos del árbol declarado coinciden por posición con los hijos "relevantes" del objeto.
      const kids = relevantChildren(obj);
      node.children.forEach((c, i) => {
        if (kids[i]) visit(c, kids[i], p, node.id);
      });
    };
    const tops = topLevel(root);
    tree.forEach((n, i) => {
      if (tops[i]) visit(n, tops[i], [], null);
    });
  }

  get components(): ComponentNode[] {
    return this.info.tree;
  }

  getState(id: string): ComponentState | undefined {
    return this.states.get(id);
  }

  parent(id: string): string | null {
    return this.parentOf.get(id) ?? null;
  }

  descendantsOf(id: string): string[] {
    const out: string[] = [];
    const walk = (nodes: ComponentNode[]) => {
      for (const n of nodes) {
        if (n.id === id) collect(n);
        else walk(n.children);
      }
    };
    const collect = (n: ComponentNode) => {
      out.push(n.id);
      n.children.forEach(collect);
    };
    walk(this.info.tree);
    return out;
  }

  idForMesh(mesh: Object3D): string | null {
    return this.meshToId.get(mesh as Mesh) ?? null;
  }

  // ───────────── estado de componentes ─────────────

  setVisible(id: string, visible: boolean) {
    const s = this.states.get(id);
    const obj = this.nodes.get(id);
    if (!s || !obj) return;
    s.visible = visible;
    obj.visible = visible;
  }

  setOpacity(id: string, opacity: number) {
    const s = this.states.get(id);
    if (!s) return;
    s.opacity = Math.min(1, Math.max(0, opacity));
    this.refreshComponent(id);
  }

  setColor(id: string, color: string | null) {
    const s = this.states.get(id);
    if (!s) return;
    s.color = color && /^#[0-9a-f]{6}$/i.test(color) ? color : null;
    this.refreshComponent(id);
  }

  /** Aísla el componente: oculta el resto (reversible con `showAll`). */
  isolate(id: string) {
    const keep = new Set<string>([id, ...this.descendantsOf(id)]);
    let p = this.parentOf.get(id) ?? null;
    while (p) {
      keep.add(p);
      p = this.parentOf.get(p) ?? null;
    }
    for (const [cid] of this.states) this.setVisible(cid, keep.has(cid));
  }

  showAll() {
    for (const [cid] of this.states) this.setVisible(cid, true);
  }

  resetComponent(id: string) {
    for (const cid of [id, ...this.descendantsOf(id)]) {
      const s = this.states.get(cid);
      if (!s) continue;
      s.opacity = 1;
      s.color = null;
      this.setVisible(cid, true);
    }
    this.refreshComponent(id);
  }

  resetAll() {
    for (const [cid, s] of this.states) {
      s.opacity = 1;
      s.color = null;
      this.setVisible(cid, true);
    }
    this.refreshAll();
  }

  // ───────────── dientes y plan de tratamiento ─────────────

  /** Asigna números FDI a componentes (componentId → diente) y recalcula el centro de cada uno. */
  setTeeth(map: Record<string, ToothId>) {
    this.resetPlanTransforms();
    this.teethNodes.clear();
    this.group.updateMatrixWorld(true);
    for (const [cid, tooth] of Object.entries(map)) {
      const obj = this.nodes.get(cid);
      if (!obj) continue;
      const box = new Box3().setFromObject(obj);
      if (box.isEmpty()) continue;
      const c = box.getCenter(new Vector3());
      obj.parent?.worldToLocal(c);
      this.teethNodes.set(tooth, { id: cid, obj, m0: obj.matrix.clone(), c });
    }
    if (this.plan) {
      this.applyStage();
      this.rebuildGhost();
    }
  }

  setPlan(plan: TreatmentPlan | null) {
    this.resetPlanTransforms();
    this.plan = plan;
    this.stage = 0;
    this.rebuildGhost();
  }

  get planStageCount(): number {
    return this.plan?.stages.length ?? 0;
  }

  get stageValue(): number {
    return this.stage;
  }

  /** Dientes del plan que tienen componente asignado. */
  planTeeth(): ToothId[] {
    return this.plan ? Object.keys(this.plan.poses).filter((t) => this.teethNodes.has(t)) : [];
  }

  setStage(s: number) {
    if (!this.plan) return;
    const last = this.plan.stages.length - 1;
    this.stage = Math.min(Math.max(s, 0), last);
    this.applyStage();
  }

  private applyStage() {
    if (!this.plan) return;
    for (const [tooth, n] of this.teethNodes) {
      const poses = this.plan.poses[tooth];
      if (!poses) continue;
      const p = poseAt(poses, this.stage);
      _vt.set(p.t[0], p.t[1], p.t[2]).add(n.c);
      _mA.makeTranslation(_vt.x, _vt.y, _vt.z);
      _q.set(p.q[0], p.q[1], p.q[2], p.q[3]);
      _mR.makeRotationFromQuaternion(_q);
      _vc.copy(n.c).negate();
      _mB.makeTranslation(_vc.x, _vc.y, _vc.z);
      _mP.multiplyMatrices(_mA, _mR).multiply(_mB);
      n.obj.matrixAutoUpdate = false;
      n.obj.matrix.multiplyMatrices(_mP, n.m0);
      n.obj.matrixWorldNeedsUpdate = true;
    }
    this.group.updateMatrixWorld(true);
  }

  private resetPlanTransforms() {
    for (const n of this.teethNodes.values()) {
      n.obj.matrixAutoUpdate = true;
      n.obj.matrix.copy(n.m0);
      n.obj.matrixWorldNeedsUpdate = true;
    }
    this.group.updateMatrixWorld(true);
  }

  /** Silueta translúcida de la posición inicial (comparte la geometría; no la duplica). */
  setGhost(on: boolean) {
    this.ghostOn = on;
    this.rebuildGhost();
  }

  private rebuildGhost() {
    if (this.ghost) {
      this.ghost.removeFromParent();
      this.ghost = null;
    }
    if (!this.ghostOn || !this.plan || !this.teethNodes.size) return;
    this.ghostMat ??= new MeshBasicMaterial({ color: '#6ea0ff', transparent: true, opacity: 0.2, depthWrite: false, toneMapped: false });
    const ghost = new Group();
    ghost.name = 'ghost-initial';
    this.group.updateMatrixWorld(true);
    const inv = new Matrix4().copy(this.group.matrixWorld).invert();
    for (const [tooth, n] of this.teethNodes) {
      if (!this.plan.poses[tooth]) continue;
      const saved = n.obj.matrix.clone();
      const savedAuto = n.obj.matrixAutoUpdate;
      n.obj.matrix.copy(n.m0);
      n.obj.updateMatrixWorld(true);
      n.obj.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        const g = new Mesh(m.geometry, this.ghostMat!);
        g.matrixAutoUpdate = false;
        g.matrix.multiplyMatrices(inv, m.matrixWorld);
        g.raycast = () => undefined; // no participa en la selección
        g.renderOrder = 2;
        ghost.add(g);
      });
      n.obj.matrix.copy(saved);
      n.obj.matrixAutoUpdate = savedAuto;
      n.obj.matrixWorldNeedsUpdate = true;
    }
    this.group.updateMatrixWorld(true);
    this.group.add(ghost);
    this.ghost = ghost;
  }

  // ───────────── modos de visualización ─────────────

  setDisplayMode(mode: DisplayMode) {
    this.mode = mode;
    this.refreshAll();
  }
  setGlobalOpacity(v: number) {
    this.globalOpacity = Math.min(1, Math.max(0.02, v));
    this.refreshAll();
  }
  setShading(s: ShadingMode) {
    this.shading = s;
    this.refreshAll();
  }
  setClipPlanes(planes: Plane[]) {
    this.clip = planes;
    this.refreshAll();
  }
  setSelection(id: string | null, focus: boolean) {
    const changed = this.selectedId !== id || this.focusOn !== focus;
    this.selectedId = id;
    this.focusOn = focus;
    if (changed) this.refreshAll();
  }

  // ───────────── materiales ─────────────

  private effective(rec: MeshRecord) {
    let opacity = this.globalOpacity;
    let color: string | null = null;
    for (const id of rec.path) {
      const s = this.states.get(id)!;
      opacity *= s.opacity;
      if (s.color) color = s.color;
    }
    if (this.focusOn && this.selectedId && !rec.path.includes(this.selectedId)) {
      // Modo enfoque: atenúa todo lo que no pertenece al componente seleccionado.
      opacity *= FOCUS_DIM;
    }
    return { opacity, color };
  }

  private refreshComponent(id: string) {
    for (const rec of this.idToRecords.get(id) ?? []) this.refreshRecord(rec);
  }
  private refreshAll() {
    for (const rec of this.records) this.refreshRecord(rec);
  }

  private refreshRecord(rec: MeshRecord) {
    const { opacity, color } = this.effective(rec);
    const mode = this.mode;
    const clipping = this.clip.length > 0;
    const faceted = this.shading === 'faceted';
    const pristine = opacity >= 0.999 && !color && !clipping && !faceted;

    if (pristine) {
      rec.mesh.material = mode === 'original' ? rec.original : (this.shared.get(mode) as Material);
      return;
    }
    let work = rec.work.get(mode);
    if (!work) {
      work = cloneMaterial(mode === 'original' ? rec.original : (this.shared.get(mode) as Material));
      rec.work.set(mode, work);
    }
    const list = Array.isArray(work) ? work : [work];
    list.forEach((m, i) => {
      const base = (Array.isArray(rec.original) ? rec.original[i] : rec.original) as Material;
      const baseOpacity = mode === 'original' ? (base?.userData.__baseOpacity ?? base?.opacity ?? 1) : 1;
      const baseTransparent = mode === 'original' ? !!base?.transparent : false;
      m.opacity = baseOpacity * opacity;
      m.transparent = baseTransparent || opacity < 0.999;
      m.depthWrite = opacity >= 0.999 ? !baseTransparent || (base?.depthWrite ?? true) : opacity > 0.6;
      m.clippingPlanes = clipping ? this.clip : null;
      if (clipping) m.side = DoubleSide;
      else m.side = base && mode === 'original' ? base.side : m.side;
      const anyM = m as Material & { flatShading?: boolean; color?: Color; map?: unknown; vertexColors?: boolean };
      if ('flatShading' in anyM) anyM.flatShading = faceted;
      const tpl = (mode === 'original' ? base : this.shared.get(mode)) as typeof anyM | undefined;
      if (color && mode !== 'wireframe' && mode !== 'normals' && anyM.color) {
        anyM.color.set(color);
        anyM.map = null;
        anyM.vertexColors = false;
      } else if (tpl && anyM.color && tpl.color) {
        // Sin color temporal: restaura color, textura y color por vértice del material de origen.
        anyM.color.copy(tpl.color);
        anyM.map = tpl.map;
        anyM.vertexColors = tpl.vertexColors;
      }
      m.needsUpdate = true;
    });
    rec.mesh.material = Array.isArray(work) ? work : work;
  }

  // ───────────── consultas ─────────────

  /** Mallas visibles (jerarquía completa) para picking. */
  pickables(): Mesh[] {
    const out: Mesh[] = [];
    for (const r of this.records) {
      let o: Object3D | null = r.mesh;
      let vis = true;
      while (o) {
        if (!o.visible) {
          vis = false;
          break;
        }
        o = o.parent;
      }
      if (vis) out.push(r.mesh);
    }
    return out;
  }

  allMeshes(): Mesh[] {
    return this.records.map((r) => r.mesh);
  }

  geometries(): BufferGeometry[] {
    return this.records.map((r) => r.mesh.geometry);
  }

  worldBounds(ids?: string[]): Box3 {
    const box = new Box3();
    this.group.updateMatrixWorld(true);
    const recs = ids ? ids.flatMap((id) => this.idToRecords.get(id) ?? []) : this.records;
    for (const r of recs) {
      let o: Object3D | null = r.mesh;
      let vis = true;
      while (o) {
        if (!o.visible) {
          vis = false;
          break;
        }
        o = o.parent;
      }
      if (!vis) continue;
      const g = r.mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      box.union(g.boundingBox!.clone().applyMatrix4(r.mesh.matrixWorld));
    }
    return box;
  }

  worldSphere(ids?: string[]): Sphere {
    const b = this.worldBounds(ids);
    if (b.isEmpty()) return new Sphere(new Vector3(), 1);
    const s = b.getBoundingSphere(new Sphere());
    s.radius = Math.max(s.radius, 1e-6);
    return s;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const rec of this.records) {
      // Devuelve el material original a la malla para que disposeObject libere el del archivo (no el temporal).
      rec.mesh.material = rec.original;
      for (const w of rec.work.values()) {
        (Array.isArray(w) ? w : [w]).forEach((m) => disposeMaterial(m, false));
      }
      rec.work.clear();
    }
    this.ghost?.removeFromParent();
    this.ghostMat?.dispose();
    this.resetPlanTransforms();
    for (const m of this.shared.values()) disposeMaterial(m, false);
    this.shared.clear();
    disposeObject(this.fileRoot);
    this.group.removeFromParent();
    this.group.clear();
    this.records = [];
    this.nodes.clear();
    this.idToRecords.clear();
    this.meshToId.clear();
    this.states.clear();
  }
}

function cloneMaterial(m: Material | Material[]): Material | Material[] {
  const one = (x: Material) => {
    const c = x.clone();
    // Conserva la opacidad original como base para modulación.
    c.userData = { ...x.userData, __baseOpacity: x.userData.__baseOpacity ?? x.opacity };
    return c;
  };
  return Array.isArray(m) ? m.map(one) : one(m);
}

/** Nodos de nivel superior del árbol de componentes. */
export function topLevel(root: Object3D): Object3D[] {
  return (root as Mesh).isMesh ? [root] : relevantChildren(root);
}

/** Hijos que importan para el árbol de componentes: mallas o grupos que contienen mallas. */
export function relevantChildren(obj: Object3D): Object3D[] {
  return obj.children.filter((c) => hasMesh(c));
}

export function hasMesh(o: Object3D): boolean {
  if ((o as Mesh).isMesh) return true;
  for (const c of o.children) if (hasMesh(c)) return true;
  return false;
}
