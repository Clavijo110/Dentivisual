import { describe, expect, it } from 'vitest';
import { Color, Mesh, MeshStandardMaterial, Plane, Vector3 } from 'three';
import { icosphere, box } from '../../src/dev/synthetic';
import { buildTree, partsToObject } from '../../src/import/buildScene';
import { computeSmoothNormals, weldVertices } from '../../src/import/parsers/geometry';
import { SceneModel } from '../../src/engine/SceneModel';
import { CameraRig } from '../../src/engine/CameraRig';
import { VIEW_BY_ID } from '../../src/core/views';
import type { ModelInfo } from '../../src/core/types';

function part(name: string, tris: Float32Array) {
  const w = weldVertices(tris);
  return { name, positions: w.positions, indices: w.indices, normals: computeSmoothNormals(w.positions, w.indices) };
}

function makeModel() {
  const root = partsToObject([part('A', icosphere(2, 10, [-15, 0, 0])), part('B', box(10, 10, 10, [15, 0, 0]))]);
  const { tree, stats } = buildTree(root);
  const info: ModelInfo = {
    name: 't.obj',
    format: 'obj',
    bytes: 1,
    stats: { ...stats, bytes: 1, degenerateTriangles: 0 },
    tree,
    orientation: { up: '+Y', front: '+Z', verified: false, source: 'default' },
    units: { unit: 'unknown', verified: false, source: 'default' },
    warnings: [],
  };
  const model = new SceneModel(root, info);
  const meshes = model.allMeshes();
  return { model, meshes, tree };
}

describe('SceneModel', () => {
  it('construye el árbol real del archivo sin inventar componentes', () => {
    const { tree } = makeModel();
    expect(tree.map((n) => n.name)).toEqual(['A', 'B']);
    expect(tree[0].triangles).toBe(320);
    expect(tree[1].triangles).toBe(12);
    expect(tree.every((n) => n.category === undefined)).toBe(true);
  });

  it('opacidad, color y modos son no destructivos', () => {
    const { model, meshes, tree } = makeModel();
    const original = meshes[0].material as MeshStandardMaterial;
    const origColor = original.color.getHexString();
    model.setOpacity(tree[0].id, 0.4);
    model.setColor(tree[0].id, '#ff0000');
    const applied = meshes[0].material as MeshStandardMaterial;
    expect(applied).not.toBe(original);
    expect(applied.opacity).toBeCloseTo(0.4);
    expect(applied.transparent).toBe(true);
    expect(applied.color.getHexString()).toBe('ff0000');
    // El material original del archivo sigue intacto.
    expect(original.opacity).toBe(1);
    expect(original.color.getHexString()).toBe(origColor);
    model.setDisplayMode('wireframe');
    expect(((meshes[1].material as unknown) as { wireframe: boolean }).wireframe).toBe(true);
    model.setDisplayMode('original');
    model.resetAll();
    expect(meshes[0].material).toBe(original);
    expect(model.states.get(tree[0].id)).toMatchObject({ opacity: 1, color: null, visible: true });
  });

  it('quitar el color temporal restaura color y textura aunque siga habiendo opacidad', () => {
    const { model, meshes, tree } = makeModel();
    const original = meshes[0].material as MeshStandardMaterial;
    const baseHex = original.color.getHexString();
    model.setColor(tree[0].id, '#ff0000');
    model.setOpacity(tree[0].id, 0.5);
    model.setColor(tree[0].id, null);
    const m = meshes[0].material as MeshStandardMaterial;
    expect(m.opacity).toBeCloseTo(0.5);
    expect(m.color.getHexString()).toBe(baseHex);
  });

  it('aislar oculta el resto y mostrar todo lo restaura', () => {
    const { model, meshes, tree } = makeModel();
    model.isolate(tree[1].id);
    expect(meshes[0].visible).toBe(false);
    expect(meshes[1].visible).toBe(true);
    expect(model.pickables()).toEqual([meshes[1]]);
    model.showAll();
    expect(model.pickables()).toHaveLength(2);
  });

  it('modo enfoque atenúa lo no seleccionado', () => {
    const { model, meshes, tree } = makeModel();
    model.setSelection(tree[0].id, true);
    expect((meshes[1].material as MeshStandardMaterial).opacity).toBeLessThan(0.2);
    expect(meshes[0].material).toBe(meshes[0].material);
    model.setSelection(tree[0].id, false);
    expect((meshes[1].material as MeshStandardMaterial).opacity).toBe(1);
  });

  it('el plano de sección se aplica a los materiales y se retira', () => {
    const { model, meshes } = makeModel();
    model.setClipPlanes([new Plane(new Vector3(0, -1, 0), 0)]);
    expect((meshes[0].material as MeshStandardMaterial).clippingPlanes).toHaveLength(1);
    model.setClipPlanes([]);
    expect((meshes[0].material as MeshStandardMaterial).clippingPlanes ?? null).toBeNull();
  });

  it('la calibración solo rota: no cambia el tamaño del modelo', () => {
    const { model } = makeModel();
    const before = model.worldBounds().getSize(new Vector3()).length();
    model.info.orientation = { up: '+Z', front: '-Y', verified: false, source: 'manual' };
    model.applyOrientation();
    expect(model.worldBounds().getSize(new Vector3()).length()).toBeCloseTo(before, 3);
  });

  it('dispose libera geometrías y materiales', () => {
    const { model, meshes } = makeModel();
    let geo = 0;
    let mat = 0;
    meshes.forEach((m: Mesh) => {
      m.geometry.addEventListener('dispose', () => geo++);
      (m.material as MeshStandardMaterial).addEventListener('dispose', () => mat++);
    });
    model.setOpacity(model.components[0].id, 0.5);
    model.dispose();
    expect(geo).toBe(2);
    expect(mat).toBeGreaterThanOrEqual(2);
    expect(model.group.children).toHaveLength(0);
  });
});

describe('CameraRig', () => {
  const rig = () => {
    const r = new CameraRig();
    r.settings.reducedMotion = true;
    r.setBounds({ center: new Vector3(0, 0, 0), radius: 10 });
    r.setAspect(1.5);
    r.goToPreset(VIEW_BY_ID.front, false);
    return r;
  };

  it('encuadre inicial: la esfera del modelo cabe en pantalla', () => {
    const r = rig();
    const d = r.distance;
    const half = Math.tan((30 * Math.PI) / 360); // fov vertical 30°, aspecto > 1
    expect(d * half).toBeGreaterThanOrEqual(10);
    expect(d * half).toBeLessThan(10 * 1.3);
  });

  it('el zoom hacia el cursor mantiene fijo el punto anclado', () => {
    const r = rig();
    const ndc = { x: 0.4, y: -0.3 };
    const project = () => new Vector3().copy(anchor).project(r.camera);
    const halfH = r.distance * Math.tan((30 * Math.PI) / 360);
    const anchor = new Vector3(ndc.x * halfH * 1.5, ndc.y * halfH, 0);
    r.pickPoint = () => anchor.clone();
    r.apply();
    const before = project();
    r.zoomBy(1.8, ndc);
    r.apply();
    const after = project();
    expect(after.x).toBeCloseTo(before.x, 4);
    expect(after.y).toBeCloseTo(before.y, 4);
    expect(r.distance).toBeLessThan(halfH / Math.tan((30 * Math.PI) / 360));
  });

  it('respeta límites de aproximación y alejamiento', () => {
    const r = rig();
    for (let i = 0; i < 100; i++) r.zoomBy(2);
    expect(r.distance).toBeCloseTo(r.minDistance, 8);
    expect(r.minDistance).toBeCloseTo(10 * 0.04, 8);
    for (let i = 0; i < 100; i++) r.zoomBy(0.5);
    expect(r.distance).toBeCloseTo(r.maxDistance, 6);
  });

  it('near/far se ajustan para no recortar al acercarse', () => {
    const r = rig();
    r.zoomBy(30);
    r.apply();
    expect(r.perspective.near).toBeGreaterThan(0);
    expect(r.perspective.far / r.perspective.near).toBeLessThan(1e5);
    expect(r.perspective.near).toBeLessThan(r.distance);
  });

  it('cambiar entre perspectiva y ortográfica conserva el encuadre', () => {
    const r = rig();
    const d = r.distance;
    r.setMode('orthographic');
    const halfH = d * Math.tan((30 * Math.PI) / 360);
    expect(r.orthographic.top).toBeCloseTo(halfH, 6);
    expect(r.distance).toBe(d);
    r.setMode('perspective');
    expect(r.camera).toBe(r.perspective);
  });

  it('el modo plato giratorio mantiene la vertical y limita el cabeceo', () => {
    const r = rig();
    r.settings.rotationMode = 'turntable';
    for (let i = 0; i < 50; i++) r.rotateBy(0.1, 0.2);
    const up = new Vector3(0, 1, 0).applyQuaternion(r.quaternion);
    expect(up.y).toBeGreaterThan(0); // nunca cabeza abajo
    const right = new Vector3(1, 0, 0).applyQuaternion(r.quaternion);
    expect(Math.abs(right.y)).toBeLessThan(1e-6); // sin alabeo
  });

  it('estado normalizado: round-trip entre modelos de distinto tamaño', () => {
    const a = rig();
    a.zoomBy(1.5);
    a.panBy(30, 10, 600);
    const n = a.getNormalized();
    const b = new CameraRig();
    b.setBounds({ center: new Vector3(100, 0, 0), radius: 50 });
    b.setNormalized(n);
    const n2 = b.getNormalized();
    expect(n2.d).toBeCloseTo(n.d, 6);
    expect(n2.t[0]).toBeCloseTo(n.t[0], 6);
    for (let i = 0; i < 4; i++) expect(n2.q[i]).toBeCloseTo(n.q[i], 6);
  });

  it('las transiciones llegan exactamente al destino', async () => {
    const r = new CameraRig();
    r.setBounds({ center: new Vector3(), radius: 10 });
    r.setAspect(1);
    const target = new Vector3(1, 2, 3);
    r.goTo(target, 40, r.quaternion.clone(), true);
    expect(r.isAnimating).toBe(true);
    await new Promise((res) => setTimeout(res, 600));
    r.update(0.016);
    expect(r.isAnimating).toBe(false);
    expect(r.distance).toBeCloseTo(40, 6);
    expect(r.target.distanceTo(target)).toBeLessThan(1e-9);
  });

  it('color por defecto no se usa fuera de rango (sanidad de THREE)', () => {
    expect(new Color('#d9d4c9').getHexString()).toBe('d9d4c9');
  });
});
