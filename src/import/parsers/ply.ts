import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { ImportError } from '../errors';
import type { ImportLimits } from '../limits';
import {
  assertFinite,
  assertIndicesInRange,
  computeSmoothNormals,
  countDegenerate,
  weldVertices,
  type ParseResult,
} from './geometry';

function srgbToLinear(c: number) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function parsePly(buf: ArrayBuffer, name: string, limits: ImportLimits): ParseResult {
  const magic = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(buf.byteLength, 8))).trimStart();
  if (!magic.startsWith('ply')) throw new ImportError('CORRUPT', `“${name}” no es un PLY válido (falta la cabecera «ply»).`);
  const head = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(buf.byteLength, 4096)));
  const headerEnd = head.indexOf('end_header');
  if (headerEnd < 0) throw new ImportError('CORRUPT', `“${name}” no tiene cabecera PLY completa.`);
  const header = head.slice(0, headerEnd);
  if (/format\s+ascii/i.test(header) && buf.byteLength > limits.maxAsciiBytes) {
    throw new ImportError('FILE_TOO_LARGE', 'El PLY de texto es demasiado grande.', 'Expórtalo como PLY binario.');
  }
  const count = (el: string) => Number(new RegExp(`element\\s+${el}\\s+(\\d+)`, 'i').exec(header)?.[1] ?? 0);
  if (count('face') > limits.maxTriangles * 2 || count('vertex') > limits.maxTriangles * 3) {
    throw new ImportError('TOO_COMPLEX', 'El PLY declara más vértices o caras de los permitidos.', 'Simplifica el modelo antes de importarlo.');
  }
  let geo;
  try {
    geo = new PLYLoader().parse(buf);
  } catch (e) {
    throw new ImportError('CORRUPT', `“${name}” no es un PLY legible: ${(e as Error).message}`);
  }
  const pos = geo.getAttribute('position');
  if (!pos || pos.count === 0) throw new ImportError('NO_GEOMETRY', `“${name}” no contiene vértices.`);
  let positions: Float32Array = new Float32Array(pos.array as ArrayLike<number>);
  assertFinite(positions, 'El PLY');
  if (geo.getAttribute('normal')) assertFinite(geo.getAttribute('normal').array, 'Las normales del PLY');
  let indices: Uint32Array;
  let normals: Float32Array | undefined;
  let colors: Float32Array | undefined;

  const nAttr = geo.getAttribute('normal');
  const cAttr = geo.getAttribute('color');
  if (cAttr) {
    colors = new Float32Array(cAttr.count * 3);
    for (let i = 0; i < cAttr.count; i++) {
      const r = cAttr.getX(i);
      const g = cAttr.getY(i);
      const b = cAttr.getZ(i);
      // Si el atributo es entero normalizado el color es sRGB sin convertir; si es float ya vino en lineal.
      colors[3 * i] = cAttr.normalized ? srgbToLinear(r) : r;
      colors[3 * i + 1] = cAttr.normalized ? srgbToLinear(g) : g;
      colors[3 * i + 2] = cAttr.normalized ? srgbToLinear(b) : b;
    }
  }
  if (colors) assertFinite(colors, 'Los colores del PLY');
  if (geo.index) {
    indices = new Uint32Array(geo.index.array as ArrayLike<number>);
    normals = nAttr ? new Float32Array(nAttr.array as ArrayLike<number>) : undefined;
  } else {
    // Sin caras: nube de puntos (no es una superficie).
    if (pos.count % 3 !== 0 || pos.count === 0) {
      throw new ImportError(
        'UNSUPPORTED_FEATURE',
        'El PLY no contiene caras (parece una nube de puntos).',
        'Genera una malla de triángulos antes de importarlo.',
      );
    }
    const w = weldVertices(positions);
    positions = w.positions;
    indices = w.indices;
    colors = undefined;
  }
  if (indices.length / 3 > limits.maxTriangles) {
    throw new ImportError('TOO_COMPLEX', 'El modelo supera el máximo de triángulos permitido.');
  }
  assertIndicesInRange(indices, positions.length / 3);
  if (!normals || normals.length !== positions.length) normals = computeSmoothNormals(positions, indices);
  return {
    parts: [{ name: name.replace(/\.[^.]+$/, ''), positions, indices, normals, colors }],
    degenerateTriangles: countDegenerate(positions, indices),
    warnings: [],
  };
}
