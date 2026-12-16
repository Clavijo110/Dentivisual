import { BufferGeometry, Material, Mesh, Texture, type Object3D } from 'three';

export function disposeTexture(t: Texture) {
  const img = t.image as { close?: () => void } | undefined;
  t.dispose();
  // ImageBitmap mantiene memoria fuera del heap de JS.
  if (img && typeof img.close === 'function') {
    try {
      img.close();
    } catch {
      /* ya cerrada */
    }
  }
}

export function disposeMaterial(m: Material, textures = true) {
  if (textures) {
    for (const v of Object.values(m)) {
      if (v && (v as Texture).isTexture) disposeTexture(v as Texture);
    }
  }
  m.dispose();
}

export function disposeGeometry(g: BufferGeometry) {
  (g as BufferGeometry & { disposeBoundsTree?: () => void }).disposeBoundsTree?.();
  g.dispose();
}

/** Libera geometrías, materiales y texturas de un subárbol. */
export function disposeObject(root: Object3D) {
  const seenMat = new Set<Material>();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (mesh.isMesh || (o as unknown as { isLine?: boolean }).isLine || (o as unknown as { isPoints?: boolean }).isPoints) {
      if (mesh.geometry) disposeGeometry(mesh.geometry);
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m && !seenMat.has(m)) {
          seenMat.add(m);
          disposeMaterial(m);
        }
      }
    }
  });
}
