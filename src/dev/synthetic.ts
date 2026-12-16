/**
 * RECURSOS TEMPORALES DE DESARROLLO — no son modelos dentales ni representan anatomía.
 * Geometrías simples (esferas, cajas) para probar importación, rendimiento y herramientas.
 * Este módulo no se incluye en la compilación de producción (solo se importa desde pruebas, scripts y el modo e2e).
 * Mantener sin sintaxis específica de TypeScript (enum, parameter properties) para poder ejecutarse con Node.
 */

export function icosphere(subdivisions: number, radius = 1, center: [number, number, number] = [0, 0, 0]): Float32Array {
  const t = (1 + Math.sqrt(5)) / 2;
  const v: number[][] = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ].map((p) => {
    const l = Math.hypot(p[0], p[1], p[2]);
    return [p[0] / l, p[1] / l, p[2] / l];
  });
  const f = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  let tris = new Float32Array(f.length * 9);
  f.forEach((tri, i) => {
    tri.forEach((vi, k) => {
      tris[i * 9 + k * 3] = v[vi][0];
      tris[i * 9 + k * 3 + 1] = v[vi][1];
      tris[i * 9 + k * 3 + 2] = v[vi][2];
    });
  });
  for (let s = 0; s < subdivisions; s++) {
    const n = tris.length / 9;
    const next = new Float32Array(n * 4 * 9);
    const mid = (a: number, b: number, o: number) => {
      const x = (tris[a] + tris[b]) / 2;
      const y = (tris[a + 1] + tris[b + 1]) / 2;
      const z = (tris[a + 2] + tris[b + 2]) / 2;
      const l = Math.hypot(x, y, z);
      next[o] = x / l;
      next[o + 1] = y / l;
      next[o + 2] = z / l;
    };
    const copy = (a: number, o: number) => {
      next[o] = tris[a];
      next[o + 1] = tris[a + 1];
      next[o + 2] = tris[a + 2];
    };
    for (let i = 0; i < n; i++) {
      const b = i * 9;
      const A = b, B = b + 3, C = b + 6;
      const o = i * 36;
      // 4 triángulos: (A,ab,ca) (ab,B,bc) (ca,bc,C) (ab,bc,ca)
      copy(A, o); mid(A, B, o + 3); mid(C, A, o + 6);
      mid(A, B, o + 9); copy(B, o + 12); mid(B, C, o + 15);
      mid(C, A, o + 18); mid(B, C, o + 21); copy(C, o + 24);
      mid(A, B, o + 27); mid(B, C, o + 30); mid(C, A, o + 33);
    }
    tris = next;
  }
  for (let i = 0; i < tris.length; i += 3) {
    tris[i] = tris[i] * radius + center[0];
    tris[i + 1] = tris[i + 1] * radius + center[1];
    tris[i + 2] = tris[i + 2] * radius + center[2];
  }
  return tris;
}

export function box(sx: number, sy: number, sz: number, c: [number, number, number] = [0, 0, 0]): Float32Array {
  const x = sx / 2, y = sy / 2, z = sz / 2;
  const p = [
    [-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z],
    [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z],
  ];
  const q = [
    [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4], [3, 6, 2], [3, 7, 6],
    [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5],
  ];
  const out = new Float32Array(q.length * 9);
  q.forEach((tri, i) =>
    tri.forEach((vi, k) => {
      out[i * 9 + k * 3] = p[vi][0] + c[0];
      out[i * 9 + k * 3 + 1] = p[vi][1] + c[1];
      out[i * 9 + k * 3 + 2] = p[vi][2] + c[2];
    }),
  );
  return out;
}

/** STL binario a partir de triángulos sin indexar (9 floats por triángulo). */
export function binaryStl(tris: Float32Array): ArrayBuffer {
  const n = tris.length / 9;
  const buf = new ArrayBuffer(84 + n * 50);
  const dv = new DataView(buf);
  const hdr = 'SYNTHETIC DEV FIXTURE - NOT A DENTAL MODEL';
  for (let i = 0; i < hdr.length; i++) dv.setUint8(i, hdr.charCodeAt(i));
  dv.setUint32(80, n, true);
  let o = 84;
  for (let i = 0; i < n; i++) {
    const b = i * 9;
    const ux = tris[b + 3] - tris[b], uy = tris[b + 4] - tris[b + 1], uz = tris[b + 5] - tris[b + 2];
    const vx = tris[b + 6] - tris[b], vy = tris[b + 7] - tris[b + 1], vz = tris[b + 8] - tris[b + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    dv.setFloat32(o, nx, true); dv.setFloat32(o + 4, ny, true); dv.setFloat32(o + 8, nz, true);
    for (let k = 0; k < 9; k++) dv.setFloat32(o + 12 + k * 4, tris[b + k], true);
    o += 50;
  }
  return buf;
}

export function asciiStl(tris: Float32Array, name = 'fixture'): string {
  const lines = [`solid ${name}`];
  for (let i = 0; i < tris.length; i += 9) {
    lines.push('facet normal 0 0 0', ' outer loop');
    for (let k = 0; k < 3; k++) lines.push(`  vertex ${tris[i + k * 3]} ${tris[i + k * 3 + 1]} ${tris[i + k * 3 + 2]}`);
    lines.push(' endloop', 'endfacet');
  }
  lines.push(`endsolid ${name}`);
  return lines.join('\n');
}

export function objText(groups: Array<{ name: string; tris: Float32Array }>): string {
  const out: string[] = [];
  let base = 1;
  for (const g of groups) {
    out.push(`o ${g.name}`);
    const n = g.tris.length / 3;
    for (let i = 0; i < n; i++) out.push(`v ${g.tris[i * 3]} ${g.tris[i * 3 + 1]} ${g.tris[i * 3 + 2]}`);
    for (let i = 0; i < n; i += 3) out.push(`f ${base + i} ${base + i + 1} ${base + i + 2}`);
    base += n;
  }
  return out.join('\n');
}

/** PLY binario little-endian con caras triangulares (vértices sin soldar). */
export function binaryPly(tris: Float32Array): ArrayBuffer {
  const nv = tris.length / 3;
  const nf = nv / 3;
  const header = `ply\nformat binary_little_endian 1.0\nelement vertex ${nv}\nproperty float x\nproperty float y\nproperty float z\nelement face ${nf}\nproperty list uchar int vertex_indices\nend_header\n`;
  const hb = new TextEncoder().encode(header);
  const buf = new ArrayBuffer(hb.length + nv * 12 + nf * 13);
  new Uint8Array(buf).set(hb);
  const dv = new DataView(buf);
  let o = hb.length;
  for (let i = 0; i < tris.length; i++, o += 4) dv.setFloat32(o, tris[i], true);
  for (let f = 0; f < nf; f++) {
    dv.setUint8(o++, 3);
    for (let k = 0; k < 3; k++, o += 4) dv.setInt32(o, f * 3 + k, true);
  }
  return buf;
}

export interface GlbPart {
  name: string;
  /** Triángulos sin indexar (9 floats por triángulo). */
  tris: Float32Array;
  color?: [number, number, number, number];
}

/** GLB mínimo con un nodo por parte, normales suaves esféricas opcionales omitidas (el importador las calcula). */
export function buildGlb(parts: GlbPart[], extras?: Record<string, unknown>): ArrayBuffer {
  const bufferViews: unknown[] = [];
  const accessors: unknown[] = [];
  const meshes: unknown[] = [];
  const nodes: unknown[] = [];
  const materials: unknown[] = [];
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const push = (data: Uint8Array) => {
    const pad = (4 - (data.byteLength % 4)) % 4;
    const padded = new Uint8Array(data.byteLength + pad);
    padded.set(data);
    chunks.push(padded);
    const view = { buffer: 0, byteOffset: offset, byteLength: data.byteLength };
    offset += padded.byteLength;
    bufferViews.push(view);
    return bufferViews.length - 1;
  };
  parts.forEach((p, i) => {
    const n = p.tris.length / 3;
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < n; k++)
      for (let a = 0; a < 3; a++) {
        const v = p.tris[k * 3 + a];
        if (v < min[a]) min[a] = v;
        if (v > max[a]) max[a] = v;
      }
    const pos = push(new Uint8Array(p.tris.buffer.slice(p.tris.byteOffset, p.tris.byteOffset + p.tris.byteLength)));
    accessors.push({ bufferView: pos, componentType: 5126, count: n, type: 'VEC3', min, max });
    materials.push({
      name: `${p.name}-mat`,
      pbrMetallicRoughness: { baseColorFactor: p.color ?? [0.85, 0.83, 0.78, 1], metallicFactor: 0, roughnessFactor: 0.6 },
    });
    meshes.push({ name: p.name, primitives: [{ attributes: { POSITION: accessors.length - 1 }, material: i }] });
    nodes.push({ name: p.name, mesh: i });
  });
  const json = {
    asset: { version: '2.0', generator: 'dentivisual synthetic fixture', extras },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }],
  };
  let js = new TextEncoder().encode(JSON.stringify(json));
  const jpad = (4 - (js.byteLength % 4)) % 4;
  if (jpad) {
    const p = new Uint8Array(js.byteLength + jpad).fill(0x20);
    p.set(js);
    js = p;
  }
  const total = 12 + 8 + js.byteLength + 8 + offset;
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, js.byteLength, true);
  dv.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(out, 20, js.byteLength).set(js);
  let o = 20 + js.byteLength;
  dv.setUint32(o, offset, true);
  dv.setUint32(o + 4, 0x004e4942, true);
  o += 8;
  for (const c of chunks) {
    new Uint8Array(out, o, c.byteLength).set(c);
    o += c.byteLength;
  }
  return out;
}

/** Escena de prueba: tres esferas y una caja, claramente abstracta. */
export function demoParts(subdivisions = 3): GlbPart[] {
  return [
    { name: 'Esfera A', tris: icosphere(subdivisions, 10, [-18, 0, 0]), color: [0.82, 0.8, 0.74, 1] },
    { name: 'Esfera B', tris: icosphere(subdivisions, 10, [18, 0, 0]), color: [0.74, 0.8, 0.84, 1] },
    { name: 'Esfera C', tris: icosphere(subdivisions, 7, [0, 4, 14]), color: [0.9, 0.78, 0.76, 1] },
    { name: 'Caja', tris: box(40, 4, 24, [0, -12, 4]), color: [0.6, 0.62, 0.66, 1] },
  ];
}

/** Elipsoide (esfera escalada). */
export function ellipsoid(subdivisions: number, rx: number, ry: number, rz: number, c: [number, number, number]): Float32Array {
  const t = icosphere(subdivisions, 1);
  for (let i = 0; i < t.length; i += 3) {
    t[i] = t[i] * rx + c[0];
    t[i + 1] = t[i + 1] * ry + c[1];
    t[i + 2] = t[i + 2] * rz + c[2];
  }
  return t;
}

const KIND_SIZE = { 1: [4.2, 5, 3], 2: [3.6, 4.6, 3], 3: [3.6, 5.4, 3.6], 4: [3.8, 4.4, 4], 5: [3.8, 4.4, 4], 6: [5, 4.4, 5], 7: [4.8, 4.2, 4.8] };

/**
 * CASO SINTÉTICO de desarrollo: 28 elipsoides abstractos dispuestos en dos arcos, con números FDI, etapas y movimientos
 * deterministas. No representa anatomía; sirve para probar selección por diente y seguimiento por etapas.
 * `named: 'fdi'` → nombres «11»…; `named: 'coded'` → nombres «P01»… y numeración declarada en los metadatos.
 */
export function demoCase(opts: { subdivisions?: number; stages?: number; named?: 'fdi' | 'coded' } = {}) {
  const { subdivisions = 2, stages = 7, named = 'fdi' } = opts;
  const parts: GlbPart[] = [];
  const teethMap: Record<string, string> = {};
  const movements: Record<string, Array<{ t: number[]; q: number[] }>> = {};
  let k = 0;
  for (const q of [1, 2, 3, 4]) {
    for (let n = 1; n <= 7; n++) {
      const fdi = `${q}${n}`;
      const upper = q <= 2;
      const right = q === 1 || q === 4;
      const phi = 0.12 + (n - 1) * 0.22;
      const x = (right ? -1 : 1) * 24 * Math.sin(phi);
      const z = 18 * Math.cos(phi) - 4;
      const y = upper ? 4 : -4;
      const [rx, ry, rz] = KIND_SIZE[n as keyof typeof KIND_SIZE];
      const name = named === 'fdi' ? fdi : `P${String(++k).padStart(2, '0')}`;
      teethMap[name] = fdi;
      parts.push({ name, tris: ellipsoid(subdivisions, rx, ry, rz, [x, y, z]), color: upper ? [0.9, 0.88, 0.82, 1] : [0.86, 0.88, 0.9, 1] });
      // Movimiento planificado: incisivos y caninos se desplazan y giran; premolares poco; molares quietos.
      if (n <= 5) {
        const amp = n <= 3 ? 1 : 0.4;
        const total = { t: [(right ? 1 : -1) * 0.9 * amp, 0, -0.5 * amp * (upper ? 1 : -1)], ang: (n === 1 ? 14 : n === 2 ? -9 : 6) * amp };
        movements[fdi] = Array.from({ length: stages }, (_, s) => {
          const f = s / (stages - 1);
          const a = ((total.ang * f) * Math.PI) / 180;
          return { t: total.t.map((v) => +(v * f).toFixed(4)), q: [0, +Math.sin(a / 2).toFixed(5), 0, +Math.cos(a / 2).toFixed(5)] };
        });
      }
    }
  }
  const metadata = {
    schema: 'dentivisual/1',
    orientation: { up: '+Y', front: '+Z' },
    units: 'mm',
    ...(named === 'coded' ? { teeth: teethMap } : {}),
    stages: Array.from({ length: stages }, (_, s) => ({ label: s === 0 ? 'Inicial' : s === stages - 1 ? 'Final' : `Etapa ${s}` })),
    movements,
  };
  return { parts, metadata };
}
