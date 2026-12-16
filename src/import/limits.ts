export interface ImportLimits {
  maxFileBytes: number;
  maxAsciiBytes: number;
  maxTriangles: number;
  maxComponents: number;
  maxTextureDim: number;
}

/** Límites por defecto. Existen para evitar bloqueos y cargas maliciosas; son configurables por el integrador. */
export const DEFAULT_LIMITS: ImportLimits = {
  maxFileBytes: 400 * 1024 * 1024,
  maxAsciiBytes: 150 * 1024 * 1024,
  maxTriangles: 12_000_000,
  maxComponents: 5000,
  maxTextureDim: 8192,
};

export const ACCEPTED_EXTENSIONS = ['glb', 'gltf', 'stl', 'obj', 'ply'] as const;
export const ACCEPT_ATTR = ['.glb', '.gltf', '.stl', '.obj', '.ply', '.json', '.bin', '.png', '.jpg', '.jpeg', '.webp'].join(',');
