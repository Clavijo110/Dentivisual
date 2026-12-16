// Genera archivos de prueba SINTÉTICOS (esferas/cajas) en tests/fixtures/generated.
// No son modelos dentales. Uso: node scripts/gen-fixtures.mjs [--stress]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asciiStl, binaryPly, binaryStl, box, buildGlb, demoCase, demoParts, icosphere, objText } from '../src/dev/synthetic.ts';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures', 'generated');
mkdirSync(out, { recursive: true });
const w = (name, data) => {
  writeFileSync(join(out, name), typeof data === 'string' ? data : Buffer.from(data));
  console.log('·', name);
};

w('demo.glb', buildGlb(demoParts(3)));
w(
  'oriented.glb',
  buildGlb(demoParts(3), { dentivisual: { schema: 'dentivisual/1', orientation: { up: '+Y', front: '+Z' }, units: 'mm' } }),
);
for (const n of [4, 6, 7]) w(`sphere-${n}.stl`, binaryStl(icosphere(n, 20)));
w('sphere-ascii.stl', asciiStl(icosphere(2, 20)));
w('parts.obj', objText([{ name: 'Esfera', tris: icosphere(2, 10, [-15, 0, 0]) }, { name: 'Caja', tris: box(10, 10, 10, [15, 0, 0]) }]));
w('sphere.ply', binaryPly(icosphere(3, 20)));
const broken = Buffer.from(binaryStl(icosphere(2, 20)));
w('truncated.stl', broken.subarray(0, broken.length - 70));
w('empty.stl', '');
w('notes.txt', 'esto no es un modelo');
const nan = new Float32Array(icosphere(1, 5));
nan[10] = NaN;
w('nan.stl', binaryStl(nan));
w(
  'external.gltf',
  JSON.stringify({
    asset: { version: '2.0' },
    buffers: [{ uri: 'https://example.invalid/data.bin', byteLength: 12 }],
    scenes: [{ nodes: [] }],
  }),
);
w('fake.glb', 'glTFxxxxxxxxxxxxxxxxxxxxxxxxxxxx');
// Caso sintético por etapas: nombres FDI sin metadatos (flujo de sugerencia) y nombres neutros con metadatos en sidecar.
const byName = demoCase({ named: 'fdi' });
w('case-names.glb', buildGlb(byName.parts));
const coded = demoCase({ named: 'coded' });
w('case-meta.glb', buildGlb(coded.parts));
w('case-meta.dentivisual.json', JSON.stringify(coded.metadata));
w('case-names.dentivisual.json', JSON.stringify(byName.metadata));
// Caso denso (≈570 k triángulos) para medir el coste de cambiar de etapa.
const heavy = demoCase({ named: 'coded', subdivisions: 5, stages: 13 });
w('case-heavy.glb', buildGlb(heavy.parts));
w('case-heavy.dentivisual.json', JSON.stringify(heavy.metadata));
if (process.argv.includes('--stress')) {
  w('stress-8.stl', binaryStl(icosphere(8, 20))); // ~1,3 M triángulos
}
