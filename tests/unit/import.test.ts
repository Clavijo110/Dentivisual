import { describe, expect, it } from 'vitest';
import { asciiStl, binaryPly, binaryStl, box, icosphere, objText } from '../../src/dev/synthetic';
import { detectFormat, isBinaryStl } from '../../src/import/detect';
import { ImportError } from '../../src/import/errors';
import { DEFAULT_LIMITS } from '../../src/import/limits';
import { computeSmoothNormals, countDegenerate, weldVertices } from '../../src/import/parsers/geometry';
import { parseObj } from '../../src/import/parsers/obj';
import { parsePly } from '../../src/import/parsers/ply';
import { parseStl } from '../../src/import/parsers/stl';
import { checkExternalUris } from '../../src/import/gltf';

const enc = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as ImportError).code;
  }
  return 'NO_ERROR';
};

describe('geometría', () => {
  it('suelda vértices idénticos y conserva la topología', () => {
    const tris = icosphere(2, 1); // 320 triángulos
    const w = weldVertices(tris);
    expect(w.indices.length).toBe(tris.length / 3);
    expect(w.positions.length / 3).toBe(162); // 10·4^n + 2 vértices de una esfera geodésica
  });

  it('las normales de una esfera apuntan hacia fuera', () => {
    const w = weldVertices(icosphere(3, 5));
    const n = computeSmoothNormals(w.positions, w.indices);
    for (let i = 0; i < n.length; i += 3) {
      const dot = (n[i] * w.positions[i] + n[i + 1] * w.positions[i + 1] + n[i + 2] * w.positions[i + 2]) / 5;
      expect(dot).toBeGreaterThan(0.97);
    }
  });

  it('cuenta triángulos degenerados sin eliminarlos', () => {
    const pos = new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect(countDegenerate(pos, new Uint32Array([0, 1, 2, 3, 4, 5]))).toBe(1);
    expect(countDegenerate(pos, new Uint32Array([0, 0, 1]))).toBe(1);
  });
});

describe('detección de formato', () => {
  const head = (s: string) => new TextEncoder().encode(s);
  it('valida por contenido y no solo por extensión', () => {
    expect(detectFormat('a.glb', head('glTF....'), 100)).toBe('glb');
    expect(detectFormat('a.gltf', head('{"asset":{}}'), 100)).toBe('gltf');
    expect(detectFormat('a.ply', head('ply\nformat'), 100)).toBe('ply');
    expect(detectFormat('a.stl', head('solid x'), 100)).toBe('stl');
    expect(detectFormat('a.obj', head('v 0 0 0'), 100)).toBe('obj');
    expect(code(() => detectFormat('a.glb', head('PK..'), 100))).toBe('CORRUPT');
    expect(code(() => detectFormat('a.txt', head('x'), 1))).toBe('UNSUPPORTED_FORMAT');
    expect(code(() => detectFormat('a.stl', head(''), 0))).toBe('EMPTY_FILE');
    expect(code(() => detectFormat('a.ply', head('hola'), 10))).toBe('CORRUPT');
  });

  it('distingue STL binario de ASCII', () => {
    expect(isBinaryStl(binaryStl(icosphere(1, 1)))).toBe(true);
    expect(isBinaryStl(enc(asciiStl(icosphere(1, 1))))).toBe(false);
  });
});

describe('STL', () => {
  it('lee binario y devuelve geometría soldada', () => {
    const r = parseStl(binaryStl(icosphere(2, 10)), 'esfera.stl', DEFAULT_LIMITS);
    expect(r.parts).toHaveLength(1);
    expect(r.parts[0].indices.length / 3).toBe(320);
    expect(r.parts[0].normals).toBeDefined();
    expect(r.degenerateTriangles).toBe(0);
  });

  it('lee ASCII', () => {
    const r = parseStl(enc(asciiStl(box(2, 2, 2))), 'caja.stl', DEFAULT_LIMITS);
    expect(r.parts[0].indices.length / 3).toBe(12);
    expect(r.parts[0].positions.length / 3).toBe(8);
  });

  it('rechaza archivos truncados, con NaN y sobre el límite', () => {
    const b = binaryStl(icosphere(2, 10));
    expect(code(() => parseStl(b.slice(0, b.byteLength - 70), 'x.stl', DEFAULT_LIMITS))).toBe('CORRUPT');
    const nan = icosphere(1, 1);
    nan[7] = NaN;
    expect(code(() => parseStl(binaryStl(nan), 'x.stl', DEFAULT_LIMITS))).toBe('INVALID_GEOMETRY');
    expect(code(() => parseStl(b, 'x.stl', { ...DEFAULT_LIMITS, maxTriangles: 100 }))).toBe('TOO_COMPLEX');
    expect(code(() => parseStl(enc('solid vacio\nendsolid'), 'x.stl', DEFAULT_LIMITS))).toBe('NO_GEOMETRY');
  });
});

describe('OBJ', () => {
  it('conserva grupos como partes y triangula polígonos', () => {
    const src = 'o Uno\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1 2 3 4\no Dos\nv 5 0 0\nv 6 0 0\nv 6 1 0\nf 5 6 7\n';
    const r = parseObj(enc(src), 'x.obj', DEFAULT_LIMITS);
    expect(r.parts.map((p) => p.name)).toEqual(['Uno', 'Dos']);
    expect(r.parts[0].indices.length / 3).toBe(2);
  });

  it('acepta índices negativos y rechaza índices fuera de rango', () => {
    expect(parseObj(enc('v 0 0 0\nv 1 0 0\nv 0 1 0\nf -3 -2 -1'), 'x.obj', DEFAULT_LIMITS).parts[0].indices.length).toBe(3);
    expect(code(() => parseObj(enc('v 0 0 0\nf 1 2 3'), 'x.obj', DEFAULT_LIMITS))).toBe('CORRUPT');
    expect(code(() => parseObj(enc('# nada'), 'x.obj', DEFAULT_LIMITS))).toBe('NO_GEOMETRY');
  });

  it('round-trip con el generador sintético', () => {
    const r = parseObj(enc(objText([{ name: 'A', tris: icosphere(1, 1) }, { name: 'B', tris: box(1, 1, 1) }])), 'x.obj', DEFAULT_LIMITS);
    expect(r.parts).toHaveLength(2);
    expect(r.parts[0].indices.length / 3).toBe(80);
  });
});

describe('PLY', () => {
  it('lee PLY binario con caras', () => {
    const r = parsePly(binaryPly(icosphere(2, 3)), 'x.ply', DEFAULT_LIMITS);
    expect(r.parts[0].indices.length / 3).toBe(320);
    expect(r.parts[0].normals?.length).toBe(r.parts[0].positions.length);
  });
  it('rechaza contenido que no es PLY', () => {
    expect(code(() => parsePly(enc('no es un ply'), 'x.ply', DEFAULT_LIMITS))).toBe('CORRUPT');
  });
});

describe('seguridad de glTF', () => {
  it('bloquea recursos remotos y detecta archivos faltantes; los incrustados se aceptan', () => {
    const json = {
      buffers: [{ uri: 'https://evil.example/x.bin' }, { uri: 'data:application/octet-stream;base64,AAAA' }, { uri: 'm.bin' }],
      images: [{ uri: '//cdn.example/t.png' }, { uri: 'tex%20a.png' }],
    };
    const r = checkExternalUris(json, new Set(['m.bin']));
    expect(r.remote).toEqual(['https://evil.example/x.bin', '//cdn.example/t.png']);
    expect(r.missing).toEqual(['tex%20a.png']);
    expect(checkExternalUris(json, new Set(['m.bin', 'tex a.png'])).missing).toEqual([]);
  });
});

describe('archivos hostiles', () => {
  it('PLY con cabecera que declara miles de millones de elementos se rechaza antes de leerlo', () => {
    const hdr = 'ply\nformat binary_little_endian 1.0\nelement vertex 1000000000\nproperty float x\nproperty float y\nproperty float z\nelement face 1000000000\nproperty list uchar int vertex_indices\nend_header\n';
    expect(code(() => parsePly(enc(hdr), 'x.ply', DEFAULT_LIMITS))).toBe('TOO_COMPLEX');
  });

  it('OBJ con normales o índices NaN no corrompe la malla', () => {
    const src = 'v 0 0 0\nv 1 0 0\nv 0 1 0\nvn nan 0 0\nf 1//1 2//1 3//1\n';
    expect(code(() => parseObj(enc(src), 'x.obj', DEFAULT_LIMITS))).toBe('INVALID_GEOMETRY');
    const ok = parseObj(enc('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1//zz 2//zz 3//zz\n'), 'x.obj', DEFAULT_LIMITS);
    expect(ok.parts[0].positions.length / 3).toBe(3);
  });

  it('las categorías no heredan propiedades del prototipo', async () => {
    const { parseProviderMetadata } = await import('../../src/core/orientation');
    const m = parseProviderMetadata({ categories: { Arcada: 'Superior' } })!;
    expect(Object.hasOwn(m.categories!, 'constructor')).toBe(false);
    expect(m.categories!.constructor).toBeUndefined();
  });
});
