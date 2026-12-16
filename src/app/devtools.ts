/**
 * Utilidades SOLO para desarrollo y pruebas e2e (se activan con `__E2E__` o en `vite dev`).
 * Generan geometría sintética simple; jamás se usan en el flujo del producto.
 */
import { asciiStl, binaryStl, buildGlb, demoParts, icosphere } from '../dev/synthetic';
import { sessions } from './Session';
import { useUI } from '../state/ui';
import { usePrefs } from '../state/prefs';

export type FixtureKind = 'demo-glb' | 'sphere-stl' | 'sphere-stl-ascii' | 'oriented-glb' | 'broken-stl' | 'bad-ext';

export function makeFixture(kind: FixtureKind, detail = 4): File {
  switch (kind) {
    case 'demo-glb':
      return new File([buildGlb(demoParts(Math.min(detail, 5)))], 'prueba-sintetica.glb');
    case 'oriented-glb':
      return new File(
        [buildGlb(demoParts(3), { dentivisual: { schema: 'dentivisual/1', orientation: { up: '+Y', front: '+Z' }, units: 'mm' } })],
        'prueba-orientada.glb',
      );
    case 'sphere-stl':
      return new File([binaryStl(icosphere(detail, 20))], `esfera-${detail}.stl`);
    case 'sphere-stl-ascii':
      return new File([asciiStl(icosphere(Math.min(detail, 3), 20))], 'esfera-ascii.stl');
    case 'broken-stl': {
      const b = binaryStl(icosphere(2, 20));
      return new File([b.slice(0, b.byteLength - 70)], 'truncado.stl');
    }
    case 'bad-ext':
      return new File(['hola'], 'notas.txt');
  }
}

export function installDevHooks() {
  const api = {
    sessions,
    ui: useUI,
    prefs: usePrefs,
    makeFixture,
    async load(kind: FixtureKind, detail = 4, slot: 'A' | 'B' = 'A') {
      await sessions[slot].loadFiles([makeFixture(kind, detail)]);
    },
    stats(slot: 'A' | 'B' = 'A') {
      const e = sessions[slot].engine;
      return e ? { ...e.getStats(), loopActive: e.loopActive, frameCount: e.frameCount, bvh: e.isPickingReady } : null;
    },
    heapMB() {
      const m = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
      return m ? m.usedJSHeapSize / 1048576 : null;
    },
  };
  (window as unknown as { __dentivisual: typeof api }).__dentivisual = api;
}
