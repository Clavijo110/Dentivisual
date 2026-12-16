import { ImportError } from '../errors';
import type { ImportLimits } from '../limits';
import {
  assertFinite,
  assertIndicesInRange,
  computeSmoothNormals,
  countDegenerate,
  type ParsedPart,
  type ParseResult,
} from './geometry';

/**
 * Lector OBJ propio: respeta grupos/objetos como componentes, triangula por abanico, ignora MTL y rutas externas.
 */
export function parseObj(buf: ArrayBuffer, name: string, limits: ImportLimits): ParseResult {
  if (buf.byteLength > limits.maxAsciiBytes) {
    throw new ImportError('FILE_TOO_LARGE', 'El OBJ es demasiado grande.', 'Usa GLB o STL binario para modelos densos.');
  }
  const text = new TextDecoder().decode(buf);
  const V: number[] = [];
  const VC: number[] = [];
  const VN: number[] = [];
  let hasColors = false;

  interface Acc {
    name: string;
    pos: number[];
    nor: number[];
    col: number[];
    idx: number[];
    map: Map<number, number>;
    hasNormals: boolean;
  }
  const groups: Acc[] = [];
  const newGroup = (n: string): Acc => {
    const g: Acc = { name: n, pos: [], nor: [], col: [], idx: [], map: new Map(), hasNormals: true };
    groups.push(g);
    return g;
  };
  let cur = newGroup(stripExt(name));
  let curFresh = true;
  let tris = 0;

  const lines = text.split(/\r?\n/);
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const c = line.charCodeAt(0);
    if (c === 35 /* # */ || line.length < 2) continue;
    if (c === 118 /* v */) {
      const t = line.split(/\s+/);
      if (t[0] === 'v') {
        V.push(+t[1], +t[2], +t[3]);
        if (t.length >= 7) {
          VC.push(+t[4], +t[5], +t[6]);
          hasColors = true;
        } else VC.push(0.8, 0.8, 0.8);
      } else if (t[0] === 'vn') VN.push(+t[1], +t[2], +t[3]);
    } else if (c === 102 /* f */) {
      const t = line.trim().split(/\s+/);
      if (t.length < 4) continue;
      const corner: number[] = [];
      const nV = V.length / 3;
      const nN = VN.length / 3;
      for (let k = 1; k < t.length; k++) {
        const parts = t[k].split('/');
        let vi = parseInt(parts[0], 10);
        if (!Number.isFinite(vi) || vi === 0) throw new ImportError('CORRUPT', `Índice de vértice no válido en la línea ${li + 1}.`);
        vi = vi < 0 ? nV + vi : vi - 1;
        if (vi < 0 || vi >= nV) throw new ImportError('CORRUPT', `Índice fuera de rango en la línea ${li + 1}.`);
        let ni = -1;
        if (parts.length >= 3 && parts[2] !== '') {
          ni = parseInt(parts[2], 10);
          ni = Number.isFinite(ni) ? (ni < 0 ? nN + ni : ni - 1) : -1;
          if (ni < 0 || ni >= nN) ni = -1;
        }
        const key = vi * (nN + 1) + (ni + 1);
        let idx = cur.map.get(key);
        if (idx === undefined) {
          idx = cur.pos.length / 3;
          cur.map.set(key, idx);
          cur.pos.push(V[vi * 3], V[vi * 3 + 1], V[vi * 3 + 2]);
          cur.col.push(VC[vi * 3], VC[vi * 3 + 1], VC[vi * 3 + 2]);
          if (ni >= 0) cur.nor.push(VN[ni * 3], VN[ni * 3 + 1], VN[ni * 3 + 2]);
          else cur.hasNormals = false;
        }
        corner.push(idx);
      }
      for (let k = 1; k + 1 < corner.length; k++) {
        cur.idx.push(corner[0], corner[k], corner[k + 1]);
        if (++tris > limits.maxTriangles) {
          throw new ImportError('TOO_COMPLEX', 'El modelo supera el máximo de triángulos permitido.');
        }
      }
      curFresh = false;
    } else if (c === 111 /* o */ || c === 103 /* g */) {
      const n = line.slice(2).trim() || `Grupo ${groups.length + 1}`;
      if (curFresh && cur.idx.length === 0) cur.name = n;
      else cur = newGroup(n);
      curFresh = true;
      if (groups.length > limits.maxComponents) throw new ImportError('TOO_COMPLEX', 'Demasiados componentes.');
    }
  }

  const parts: ParsedPart[] = [];
  let degenerate = 0;
  for (const g of groups) {
    if (g.idx.length === 0) continue;
    const positions = new Float32Array(g.pos);
    const indices = new Uint32Array(g.idx);
    assertFinite(positions, 'El OBJ');
    assertFinite(g.nor, 'Las normales del OBJ');
    assertFinite(g.col, 'Los colores del OBJ');
    assertIndicesInRange(indices, positions.length / 3);
    const normals = g.hasNormals && g.nor.length === g.pos.length ? new Float32Array(g.nor) : computeSmoothNormals(positions, indices);
    degenerate += countDegenerate(positions, indices);
    parts.push({
      name: g.name,
      positions,
      indices,
      normals,
      colors: hasColors ? new Float32Array(g.col) : undefined,
    });
  }
  if (!parts.length) throw new ImportError('NO_GEOMETRY', `“${name}” no contiene caras.`);
  const warnings = ['Los materiales MTL externos se ignoran.'];
  return { parts, degenerateTriangles: degenerate, warnings };
}

function stripExt(n: string) {
  return n.replace(/\.[^.]+$/, '');
}
