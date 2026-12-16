import { isBinaryStl } from '../detect';
import { ImportError } from '../errors';
import type { ImportLimits } from '../limits';
import {
  assertFinite,
  computeSmoothNormals,
  countDegenerate,
  weldVertices,
  type ParseResult,
} from './geometry';

export function parseStl(buf: ArrayBuffer, name: string, limits: ImportLimits): ParseResult {
  const raw = isBinaryStl(buf) ? readBinary(buf, limits) : readAscii(buf, limits);
  if (raw.length === 0) throw new ImportError('NO_GEOMETRY', `“${name}” no contiene triángulos.`);
  assertFinite(raw, 'El STL');
  const { positions, indices } = weldVertices(raw);
  const normals = computeSmoothNormals(positions, indices);
  return {
    parts: [{ name: stripExt(name), positions, indices, normals }],
    degenerateTriangles: countDegenerate(positions, indices),
    warnings: [],
  };
}

function stripExt(n: string) {
  return n.replace(/\.[^.]+$/, '');
}

function readBinary(buf: ArrayBuffer, limits: ImportLimits): Float32Array {
  const dv = new DataView(buf);
  const n = dv.getUint32(80, true);
  if (n > limits.maxTriangles) {
    throw new ImportError(
      'TOO_COMPLEX',
      `El modelo tiene ${n.toLocaleString('es')} triángulos; el límite es ${limits.maxTriangles.toLocaleString('es')}.`,
      'Simplifica el modelo (decimación) antes de importarlo.',
    );
  }
  if (84 + n * 50 > buf.byteLength) {
    throw new ImportError('CORRUPT', 'El STL está truncado: el tamaño no coincide con el número de triángulos.');
  }
  const out = new Float32Array(n * 9);
  let o = 84;
  for (let i = 0; i < n; i++) {
    const b = o + 12;
    const k = i * 9;
    out[k] = dv.getFloat32(b, true);
    out[k + 1] = dv.getFloat32(b + 4, true);
    out[k + 2] = dv.getFloat32(b + 8, true);
    out[k + 3] = dv.getFloat32(b + 12, true);
    out[k + 4] = dv.getFloat32(b + 16, true);
    out[k + 5] = dv.getFloat32(b + 20, true);
    out[k + 6] = dv.getFloat32(b + 24, true);
    out[k + 7] = dv.getFloat32(b + 28, true);
    out[k + 8] = dv.getFloat32(b + 32, true);
    o += 50;
  }
  return out;
}

function readAscii(buf: ArrayBuffer, limits: ImportLimits): Float32Array {
  if (buf.byteLength > limits.maxAsciiBytes) {
    throw new ImportError(
      'FILE_TOO_LARGE',
      'El STL de texto es demasiado grande.',
      'Expórtalo como STL binario; ocupa unas 6 veces menos.',
    );
  }
  const text = new TextDecoder().decode(buf);
  const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g;
  let arr = new Float32Array(3 * 3 * 1024);
  let n = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (n + 3 > arr.length) {
      const bigger = new Float32Array(arr.length * 2);
      bigger.set(arr);
      arr = bigger;
    }
    arr[n++] = parseFloat(m[1]);
    arr[n++] = parseFloat(m[2]);
    arr[n++] = parseFloat(m[3]);
    if (n / 9 > limits.maxTriangles) {
      throw new ImportError('TOO_COMPLEX', 'El modelo supera el máximo de triángulos permitido.');
    }
  }
  if (n % 9 !== 0) throw new ImportError('CORRUPT', 'El STL de texto tiene facetas incompletas.');
  return arr.slice(0, n);
}
