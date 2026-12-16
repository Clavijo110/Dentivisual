import { ImportError } from '../errors';

export interface ParsedPart {
  name: string;
  positions: Float32Array;
  indices: Uint32Array;
  normals?: Float32Array;
  /** RGB lineal, 0..1. */
  colors?: Float32Array;
}

export interface ParseResult {
  parts: ParsedPart[];
  degenerateTriangles: number;
  warnings: string[];
}

function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/** Une vértices idénticos (coincidencia exacta de bits). Resultado indexado: menos memoria y normales suaves. */
export function weldVertices(src: Float32Array): { positions: Float32Array; indices: Uint32Array } {
  const n = src.length / 3;
  const cap = nextPow2(Math.max(16, n * 2));
  const mask = cap - 1;
  const table = new Int32Array(cap).fill(-1);
  const out = new Float32Array(src.length);
  const indices = new Uint32Array(n);
  const bits = new Uint32Array(src.buffer, src.byteOffset, src.length);
  let count = 0;
  for (let i = 0; i < n; i++) {
    const x = src[3 * i];
    const y = src[3 * i + 1];
    const z = src[3 * i + 2];
    const bx = x === 0 ? 0 : bits[3 * i];
    const by = y === 0 ? 0 : bits[3 * i + 1];
    const bz = z === 0 ? 0 : bits[3 * i + 2];
    let h = (Math.imul(bx, 73856093) ^ Math.imul(by, 19349663) ^ Math.imul(bz, 83492791)) >>> 0;
    let j = h & mask;
    let v: number;
    for (;;) {
      v = table[j];
      if (v === -1) {
        table[j] = count;
        out[3 * count] = x;
        out[3 * count + 1] = y;
        out[3 * count + 2] = z;
        v = count++;
        break;
      }
      if (out[3 * v] === x && out[3 * v + 1] === y && out[3 * v + 2] === z) break;
      j = (j + 1) & mask;
    }
    indices[i] = v;
    h = 0;
  }
  return { positions: out.slice(0, count * 3), indices };
}

/** Normales suaves ponderadas por área. */
export function computeSmoothNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3;
    const b = indices[t + 1] * 3;
    const c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a];
    const uy = positions[b + 1] - positions[a + 1];
    const uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a];
    const vy = positions[c + 1] - positions[a + 1];
    const vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      normals[k] += nx;
      normals[k + 1] += ny;
      normals[k + 2] += nz;
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (l > 0) {
      normals[i] /= l;
      normals[i + 1] /= l;
      normals[i + 2] /= l;
    } else normals[i + 1] = 1;
  }
  return normals;
}

/** Triángulos de área cero o con índices repetidos. No se eliminan (fidelidad); solo se informan. */
export function countDegenerate(positions: Float32Array, indices: Uint32Array): number {
  let d = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const ia = indices[t];
    const ib = indices[t + 1];
    const ic = indices[t + 2];
    if (ia === ib || ib === ic || ia === ic) {
      d++;
      continue;
    }
    const a = ia * 3;
    const b = ib * 3;
    const c = ic * 3;
    const ux = positions[b] - positions[a];
    const uy = positions[b + 1] - positions[a + 1];
    const uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a];
    const vy = positions[c + 1] - positions[a + 1];
    const vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (nx === 0 && ny === 0 && nz === 0) d++;
  }
  return d;
}

export function assertFinite(arr: ArrayLike<number>, what: string) {
  for (let i = 0; i < arr.length; i++) {
    if (!Number.isFinite(arr[i])) {
      throw new ImportError(
        'INVALID_GEOMETRY',
        `${what} contiene valores no numéricos (NaN o infinito).`,
        'Reexporta el modelo desde el programa de origen.',
      );
    }
  }
}

export function assertIndicesInRange(indices: Uint32Array, vertexCount: number) {
  for (let i = 0; i < indices.length; i++) {
    if (indices[i] >= vertexCount) {
      throw new ImportError('CORRUPT', 'Los índices de triángulos apuntan fuera de la lista de vértices.');
    }
  }
}
