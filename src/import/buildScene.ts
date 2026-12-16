import {
  BufferAttribute,
  BufferGeometry,
  Box3,
  Group,
  Material,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Texture,
  Vector3,
} from 'three';
import type { ComponentNode, ModelStats } from '../core/types';
import { hasMesh, relevantChildren, topLevel } from '../engine/SceneModel';
import type { ParsedPart } from './parsers/geometry';

/** Material por defecto para geometría sin material propio (STL/OBJ/PLY). Neutro, mate. */
export function defaultMaterial(vertexColors: boolean): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color: vertexColors ? '#ffffff' : '#d9d4c9',
    roughness: 0.6,
    metalness: 0,
    vertexColors,
  });
}

export function partsToObject(parts: ParsedPart[]): Group {
  const root = new Group();
  root.name = 'import-root';
  for (const p of parts) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(p.positions, 3));
    g.setIndex(new BufferAttribute(p.indices, 1));
    if (p.normals) g.setAttribute('normal', new BufferAttribute(p.normals, 3));
    if (p.colors) g.setAttribute('color', new BufferAttribute(p.colors, 3));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    const mesh = new Mesh(g, defaultMaterial(!!p.colors));
    mesh.name = p.name;
    root.add(mesh);
  }
  return root;
}

export interface TreeResult {
  tree: ComponentNode[];
  stats: Omit<ModelStats, 'bytes' | 'degenerateTriangles'>;
}

/** Construye el árbol de componentes y las estadísticas a partir del grafo de escena importado. */
export function buildTree(root: Object3D, categories?: Record<string, string>, teeth?: Record<string, string>): TreeResult {
  let counter = 0;
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  let triangles = 0;
  let vertices = 0;
  let meshes = 0;
  let vertexColors = false;
  let normals = true;

  const visit = (obj: Object3D, fallback: string): ComponentNode => {
    const id = `c${counter++}`;
    // GLTFLoader sanea los nombres (espacios → «_»); userData.name conserva el original del archivo.
    const rawName = (obj.userData?.name as string | undefined) ?? obj.name;
    const name = rawName?.trim() || fallback;
    const isMesh = (obj as Mesh).isMesh === true;
    let tri = 0;
    let vtx = 0;
    if (isMesh) {
      const mesh = obj as Mesh;
      const g = mesh.geometry;
      const pos = g.getAttribute('position');
      vtx = pos?.count ?? 0;
      tri = g.index ? g.index.count / 3 : vtx / 3;
      meshes++;
      triangles += tri;
      vertices += vtx;
      if (g.getAttribute('color')) vertexColors = true;
      if (!g.getAttribute('normal')) normals = false;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        materials.add(m);
        for (const v of Object.values(m)) if (v && (v as Texture).isTexture) textures.add(v as Texture);
      }
    }
    const children = relevantChildren(obj).map((c, i) => visit(c, `${name} · ${i + 1}`));
    const node: ComponentNode = {
      id,
      name,
      kind: isMesh ? 'mesh' : 'group',
      children,
      triangles: tri + children.reduce((s, c) => s + c.triangles, 0),
      vertices: vtx + children.reduce((s, c) => s + c.vertices, 0),
    };
    const cat = categories && (Object.hasOwn(categories, rawName) ? categories[rawName] : Object.hasOwn(categories, obj.name) ? categories[obj.name] : undefined);
    if (cat) node.category = cat;
    const tooth = teeth && (Object.hasOwn(teeth, rawName) ? teeth[rawName] : Object.hasOwn(teeth, obj.name) ? teeth[obj.name] : undefined);
    if (tooth) node.tooth = tooth;
    return node;
  };

  const tops = topLevel(root);
  const tree = tops.map((o, i) => visit(o, `Componente ${i + 1}`));
  const box = new Box3().setFromObject(root, true);
  const size = box.isEmpty() ? new Vector3() : box.getSize(new Vector3());
  return {
    tree,
    stats: {
      triangles,
      vertices,
      meshes,
      materials: materials.size,
      textures: textures.size,
      hasVertexColors: vertexColors,
      hasTextures: textures.size > 0,
      hasNormals: normals,
      size: [size.x, size.y, size.z],
    },
  };
}

export { hasMesh };
