import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { demoCase } from '../../src/dev/synthetic';
import { displacement, parsePlan, poseAt, progress, type ToothPose } from '../../src/core/plan';
import { isValidFdi, suggestTeethFromNames, toothArch, toothKind, DECIDUOUS_LOWER, PERMANENT_LOWER, PERMANENT_UPPER } from '../../src/core/teeth';
import { parseProviderMetadata } from '../../src/core/orientation';
import { buildTree, partsToObject } from '../../src/import/buildScene';
import { computeSmoothNormals, weldVertices } from '../../src/import/parsers/geometry';
import { SceneModel } from '../../src/engine/SceneModel';
import type { ModelInfo } from '../../src/core/types';

const pose = (tx: number, deg: number): ToothPose => {
  const a = (deg * Math.PI) / 180;
  return { t: [tx, 0, 0], q: [0, Math.sin(a / 2), 0, Math.cos(a / 2)] };
};

describe('numeración FDI', () => {
  it('32 dientes permanentes y validación', () => {
    expect(PERMANENT_UPPER).toHaveLength(16);
    expect(PERMANENT_LOWER).toHaveLength(16);
    expect(PERMANENT_UPPER[0]).toBe('18');
    expect(PERMANENT_UPPER[8]).toBe('21');
    expect(isValidFdi('11')).toBe(true);
    expect(isValidFdi('55')).toBe(true);
    expect(isValidFdi('19')).toBe(false);
    expect(isValidFdi('9')).toBe(false);
    expect(isValidFdi(11)).toBe(false);
    expect(DECIDUOUS_LOWER).toHaveLength(10);
  });

  it('arcada y tipo de diente', () => {
    expect(toothArch('11')).toBe('upper');
    expect(toothArch('36')).toBe('lower');
    expect(toothArch('65')).toBe('upper');
    expect(toothKind('21')).toBe('incisor');
    expect(toothKind('33')).toBe('canine');
    expect(toothKind('14')).toBe('premolar');
    expect(toothKind('46')).toBe('molar');
    expect(toothKind('54')).toBe('molar'); // temporales: sin premolares
  });

  it('sugiere numeración por nombre solo con varias coincidencias y sin duplicados', () => {
    const nodes = ['11', 'Tooth_12', 'diente 13', 'UL1', 'Encía', '11'].map((name, i) => ({ id: `c${i}`, name }));
    const s = suggestTeethFromNames(nodes);
    expect(s).toEqual({ c0: '11', c1: '12', c2: '13', c3: '21' }); // el segundo «11» se descarta
    expect(suggestTeethFromNames([{ id: 'a', name: '12' }, { id: 'b', name: 'Base' }])).toEqual({}); // coincidencia aislada
    expect(suggestTeethFromNames(['99', '19', '00', '7'].map((name, i) => ({ id: `x${i}`, name })))).toEqual({});
  });
});

describe('plan por etapas', () => {
  it('interpola traslación y rotación entre etapas', () => {
    const poses = [pose(0, 0), pose(2, 10), pose(4, 20)];
    expect(poseAt(poses, 0).t[0]).toBe(0);
    expect(poseAt(poses, 1.5).t[0]).toBeCloseTo(3, 9);
    expect(displacement(poseAt(poses, 1.5)).angleDeg).toBeCloseTo(15, 4);
    expect(poseAt(poses, 99).t[0]).toBe(4); // se limita al final
    expect(poseAt(poses, -3).t[0]).toBe(0);
  });

  it('el avance es la fracción del movimiento total', () => {
    const poses = [pose(0, 0), pose(2, 10), pose(4, 20)];
    expect(progress(poses, 0)).toBe(0);
    expect(progress(poses, 1)).toBeCloseTo(0.5, 6);
    expect(progress(poses, 2)).toBe(1);
    expect(progress([pose(0, 0), pose(0, 0)], 1)).toBe(1); // diente sin movimiento planificado
  });

  it('valida planes externos', () => {
    const ok = parsePlan([{}, {}, {}], { '11': [{ t: [0, 0, 0] }, { t: [1, 0, 0] }, { t: [2, 0, 0], q: [0, 0, 0, 2] }] });
    expect(ok?.stages.map((s) => s.label)).toEqual(['Inicial', 'Etapa 1', 'Etapa 2']);
    expect(ok?.poses['11'][2].q).toEqual([0, 0, 0, 1]); // se normaliza
    expect(parsePlan([{}], { '11': [{ t: [0, 0, 0] }] })).toBeNull(); // mínimo 2 etapas
    expect(parsePlan([{}, {}], { '11': [{ t: [0, 0, 0] }] })).toBeNull(); // longitud distinta
    expect(parsePlan([{}, {}], { '11': [{ t: [0, 0, NaN] }, { t: [0, 0, 0] }] })).toBeNull();
    expect(parsePlan([{}, {}], { '99': [{ t: [0, 0, 0] }, { t: [0, 0, 0] }] })).toBeNull(); // FDI inválido
    expect(parsePlan(new Array(500).fill({}), {})).toBeNull();
    expect(parsePlan([{}, {}], { '11': [{ t: [1e9, 0, 0] }, { t: [0, 0, 0] }] })).toBeNull();
  });

  it('los metadatos del proveedor traen dientes y plan validados', () => {
    const { metadata } = demoCase({ named: 'coded' });
    const m = parseProviderMetadata(metadata)!;
    expect(Object.keys(m.teeth!)).toHaveLength(28);
    expect(m.stages).toHaveLength(7);
    expect(Object.keys(m.movements!).length).toBeGreaterThan(10);
    expect(parseProviderMetadata({ teeth: { a: '19', b: 'xx' } })?.teeth).toBeUndefined();
  });
});

describe('SceneModel con plan', () => {
  function build() {
    const { parts, metadata } = demoCase({ subdivisions: 1, named: 'fdi' });
    const root = partsToObject(
      parts.map((p) => {
        const w = weldVertices(p.tris);
        return { name: p.name, positions: w.positions, indices: w.indices, normals: computeSmoothNormals(w.positions, w.indices) };
      }),
    );
    const { tree, stats } = buildTree(root);
    const plan = parsePlan(metadata.stages, metadata.movements)!;
    const info: ModelInfo = {
      name: 'c.glb', format: 'glb', bytes: 1, stats: { ...stats, bytes: 1, degenerateTriangles: 0 }, tree,
      orientation: { up: '+Y', front: '+Z', verified: true, source: 'metadata' },
      units: { unit: 'mm', verified: true, source: 'metadata' }, warnings: [], plan,
    };
    const model = new SceneModel(root, info);
    const teeth = Object.fromEntries(tree.map((n) => [n.id, n.name]));
    return { model, tree, plan, teeth };
  }
  const center = (model: SceneModel, id: string) => model.worldBounds([id]).getCenter(new Vector3());

  it('mover una etapa desplaza el diente según el plan y volver a la etapa 0 lo restaura exactamente', () => {
    const { model, tree, plan, teeth } = build();
    model.setPlan(plan);
    model.setTeeth(teeth);
    const id11 = tree.find((n) => n.name === '11')!.id;
    const id17 = tree.find((n) => n.name === '17')!.id; // molar: sin movimiento
    const c0 = center(model, id11);
    const m0 = center(model, id17);
    model.setStage(6);
    const c6 = center(model, id11);
    const expected = plan.poses['11'][6].t;
    const delta = c6.clone().sub(c0);
    // El centro del diente se desplaza t (la rotación es sobre su propio centro).
    expect(delta.x).toBeCloseTo(expected[0], 3);
    expect(delta.z).toBeCloseTo(expected[2], 3);
    expect(center(model, id17).distanceTo(m0)).toBeLessThan(1e-9);
    model.setStage(0);
    expect(center(model, id11).distanceTo(c0)).toBeLessThan(1e-9);
    model.setStage(3.5); // fraccionaria
    expect(center(model, id11).x - c0.x).toBeCloseTo((expected[0] * 3.5) / 6, 3);
  });

  it('la silueta inicial comparte la geometría y no participa en la selección', () => {
    const { model, plan, teeth } = build();
    model.setPlan(plan);
    model.setTeeth(teeth);
    const before = model.allMeshes().length;
    model.setGhost(true);
    const ghost = model.group.children.find((c) => c.name === 'ghost-initial')!;
    expect(ghost.children.length).toBeGreaterThan(10);
    expect(model.allMeshes()).toHaveLength(before); // no es un componente
    const g = (ghost.children[0] as unknown as { geometry: unknown }).geometry;
    expect(model.geometries()).toContain(g); // geometría compartida
    model.setGhost(false);
    expect(model.group.children.find((c) => c.name === 'ghost-initial')).toBeUndefined();
  });

  it('quitar el plan restaura las matrices originales', () => {
    const { model, tree, plan, teeth } = build();
    model.setPlan(plan);
    model.setTeeth(teeth);
    const id = tree[0].id;
    const c0 = center(model, id);
    model.setStage(6);
    model.setPlan(null);
    expect(center(model, id).distanceTo(c0)).toBeLessThan(1e-9);
  });
});
