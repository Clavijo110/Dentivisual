import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Line,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
  type Box3,
  type Camera,
} from 'three';
import type { Marker, Measurement } from '../core/types';

export const ACCENT = '#6ea0ff';
const ACCENT_WARM = '#ff8a6b';

function ringTexture(color: string, fill: boolean): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.lineWidth = 5;
  g.strokeStyle = 'rgba(10,12,15,0.9)';
  g.beginPath();
  g.arc(32, 32, 20, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = 3;
  g.strokeStyle = color;
  g.beginPath();
  g.arc(32, 32, 20, 0, Math.PI * 2);
  g.stroke();
  if (fill) {
    g.fillStyle = color;
    g.beginPath();
    g.arc(32, 32, 5, 0, Math.PI * 2);
    g.fill();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = 'srgb';
  return t;
}

/**
 * Capa de anotaciones y guías: marcadores, medidas, caja de selección y planos de sección.
 * Todo se dibuja sin prueba de profundidad para que nunca quede oculto por el modelo; no modifica la geometría.
 */
export class Overlay {
  readonly group = new Group();
  private markerTex = ringTexture(ACCENT, true);
  private pointTex = ringTexture(ACCENT_WARM, false);
  private markerSprites: Array<{ sprite: Sprite; world: Vector3 }> = [];
  private measureObjs: Array<{ line: Line; a: Sprite; b: Sprite; wa: Vector3; wb: Vector3 }> = [];
  private bracket: LineSegments | null = null;
  private planes: Mesh[] = [];
  private pending: Sprite | null = null;
  private pendingWorld = new Vector3();

  constructor() {
    this.group.name = 'overlay';
    this.group.renderOrder = 999;
  }

  private makeSprite(tex: CanvasTexture): Sprite {
    const s = new Sprite(new SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true }));
    s.renderOrder = 1000;
    return s;
  }

  setMarkers(markers: Marker[], toWorld: (p: [number, number, number]) => Vector3) {
    this.clearList(this.markerSprites.map((m) => m.sprite));
    this.markerSprites = markers.map((m) => {
      const sprite = this.makeSprite(this.markerTex);
      const world = toWorld(m.local);
      sprite.position.copy(world);
      this.group.add(sprite);
      return { sprite, world };
    });
  }

  setMeasurements(items: Measurement[], toWorld: (p: [number, number, number]) => Vector3) {
    for (const m of this.measureObjs) {
      this.clearList([m.a, m.b]);
      this.group.remove(m.line);
      m.line.geometry.dispose();
      (m.line.material as LineBasicMaterial).dispose();
    }
    this.measureObjs = items.map((it) => {
      const wa = toWorld(it.a);
      const wb = toWorld(it.b);
      const geo = new BufferGeometry().setFromPoints([wa, wb]);
      const line = new Line(geo, new LineBasicMaterial({ color: ACCENT_WARM, depthTest: false, transparent: true }));
      line.renderOrder = 998;
      line.frustumCulled = false;
      const a = this.makeSprite(this.pointTex);
      const b = this.makeSprite(this.pointTex);
      a.position.copy(wa);
      b.position.copy(wb);
      this.group.add(line, a, b);
      return { line, a, b, wa, wb };
    });
  }

  /** Primer punto de una medición en curso. */
  setPending(world: Vector3 | null) {
    if (this.pending) {
      this.clearList([this.pending]);
      this.pending = null;
    }
    if (world) {
      this.pending = this.makeSprite(this.pointTex);
      this.pending.position.copy(world);
      this.pendingWorld.copy(world);
      this.group.add(this.pending);
    }
  }

  setSelectionBox(box: Box3 | null) {
    if (this.bracket) {
      this.group.remove(this.bracket);
      this.bracket.geometry.dispose();
      (this.bracket.material as LineBasicMaterial).dispose();
      this.bracket = null;
    }
    if (!box || box.isEmpty()) return;
    const min = box.min;
    const max = box.max;
    const size = box.getSize(new Vector3());
    const l = Math.max(Math.min(size.x, size.y, size.z) * 0.22, Math.max(size.x, size.y, size.z) * 0.06);
    const pts: number[] = [];
    for (const x of [0, 1])
      for (const y of [0, 1])
        for (const z of [0, 1]) {
          const px = x ? max.x : min.x;
          const py = y ? max.y : min.y;
          const pz = z ? max.z : min.z;
          pts.push(px, py, pz, px + (x ? -l : l), py, pz);
          pts.push(px, py, pz, px, py + (y ? -l : l), pz);
          pts.push(px, py, pz, px, py, pz + (z ? -l : l));
        }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(pts), 3));
    this.bracket = new LineSegments(
      geo,
      new LineBasicMaterial({ color: new Color(ACCENT), depthTest: false, transparent: true, opacity: 0.95 }),
    );
    this.bracket.renderOrder = 997;
    this.bracket.frustumCulled = false;
    this.group.add(this.bracket);
  }

  /** `defs`: ejes activos con su posición en el marco de escena y límites de la caja. */
  setSectionPlanes(defs: Array<{ axis: 'x' | 'y' | 'z'; pos: number; box: Box3 }>) {
    for (const p of this.planes) {
      this.group.remove(p);
      p.geometry.dispose();
      (p.material as MeshBasicMaterial).dispose();
    }
    this.planes = defs.map(({ axis, pos, box }) => {
      const size = box.getSize(new Vector3());
      const c = box.getCenter(new Vector3());
      const w = axis === 'x' ? size.z : size.x;
      const h = axis === 'y' ? size.z : size.y;
      const mesh = new Mesh(
        new PlaneGeometry(w * 1.2, h * 1.2),
        new MeshBasicMaterial({
          color: ACCENT,
          transparent: true,
          opacity: 0.1,
          side: DoubleSide,
          depthWrite: false,
          depthTest: false,
        }),
      );
      mesh.renderOrder = 990;
      if (axis === 'x') {
        mesh.rotation.y = Math.PI / 2;
        mesh.position.set(pos, c.y, c.z);
      } else if (axis === 'y') {
        mesh.rotation.x = Math.PI / 2;
        mesh.position.set(c.x, pos, c.z);
      } else mesh.position.set(c.x, c.y, pos);
      this.group.add(mesh);
      return mesh;
    });
  }

  /** Mantiene el tamaño en pantalla constante de los marcadores. */
  update(camera: Camera, viewportH: number, ortho: boolean, orthoHalfH: number, fovRad: number) {
    const px = 22;
    const place = (s: Sprite, world: Vector3) => {
      let worldPerPx: number;
      if (ortho) worldPerPx = (2 * orthoHalfH) / viewportH;
      else {
        const d = Math.max(world.clone().sub(camera.position).dot(this.camForward(camera)), 1e-6);
        worldPerPx = (2 * d * Math.tan(fovRad / 2)) / viewportH;
      }
      const sz = px * worldPerPx;
      s.scale.set(sz, sz, 1);
    };
    for (const m of this.markerSprites) place(m.sprite, m.world);
    for (const m of this.measureObjs) {
      place(m.a, m.wa);
      place(m.b, m.wb);
    }
    if (this.pending) place(this.pending, this.pendingWorld);
  }

  private _f = new Vector3();
  private camForward(c: Camera): Vector3 {
    return c.getWorldDirection(this._f);
  }

  private clearList(sprites: Sprite[]) {
    for (const s of sprites) {
      this.group.remove(s);
      s.material.dispose();
    }
  }

  dispose() {
    this.setMarkers([], () => new Vector3());
    this.setMeasurements([], () => new Vector3());
    this.setPending(null);
    this.setSelectionBox(null);
    this.setSectionPlanes([]);
    this.markerTex.dispose();
    this.pointTex.dispose();
    this.group.removeFromParent();
  }
}
