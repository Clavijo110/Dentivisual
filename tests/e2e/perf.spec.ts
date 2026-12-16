import { expect, test } from '@playwright/test';
import { existsSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { join } from 'node:path';
import { EVIDENCE, FIX, boot, settle, waitReady } from './helpers';

/**
 * Mediciones de rendimiento con geometría SINTÉTICA (esferas). El entorno de pruebas usa renderizado por software
 * (SwiftShader), por lo que los fps absolutos son una cota inferior pesimista; sirven para comparar perfiles y
 * detectar regresiones, no para prometer rendimiento en equipos reales.
 */
const CASES = [
  { file: 'sphere-4.stl', label: '5 k tri' },
  { file: 'sphere-6.stl', label: '82 k tri' },
  { file: 'sphere-7.stl', label: '328 k tri' },
  { file: 'stress-8.stl', label: '1,3 M tri' },
];

test('@perf informe de rendimiento', async ({ page }) => {
  test.setTimeout(20 * 60_000);
  await boot(page);
  const env = await page.evaluate(() => {
    const e = (window as any).__dentivisual.sessions.A.engine;
    const gl = e.renderer.getContext() as WebGL2RenderingContext;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      userAgent: navigator.userAgent,
      gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'desconocido',
      devicePixelRatio: devicePixelRatio,
      viewport: `${innerWidth}x${innerHeight}`,
    };
  });
  const report: any = {
    generatedAt: new Date().toISOString(),
    environment: { ...env, cpu: cpus()[0].model, logicalCores: cpus().length, ramGB: Math.round(totalmem() / 1e9), note: 'Render por software (SwiftShader): cota inferior pesimista.' },
    cases: [] as any[],
  };

  for (const c of CASES) {
    if (!existsSync(FIX(c.file))) {
      report.cases.push({ ...c, skipped: 'archivo no generado (npm run fixtures -- --stress)' });
      continue;
    }
    const row: any = { ...c };
    // El caso de 1,3 M solo se mide con el perfil de rendimiento: en render por software el perfil alto no es utilizable.
    const profiles = c.file === 'stress-8.stl' ? (['performance'] as const) : (['performance', 'high'] as const);
    const steps = c.file === 'stress-8.stl' ? 16 : 60;
    for (const profile of profiles) {
      await page.evaluate(() => (window as any).__dentivisual.sessions.A.clearModel());
      await page.evaluate((p) => (window as any).__dentivisual.prefs.getState().set({ quality: p, qualityOverrides: {} }), profile);
      await settle(page, 400);
      const t0 = Date.now();
      await page.getByTestId('file-input').setInputFiles(FIX(c.file));
      await waitReady(page);
      const loadMs = Date.now() - t0;
      const tBvh = Date.now();
      await page.waitForFunction(() => (window as any).__dentivisual.sessions.A.engine.isPickingReady, undefined, { timeout: 240_000 });
      const bvhMs = Date.now() - tBvh;
      await settle(page, 800);

      // Muestreo de fotogramas durante una rotación continua (arrastre con el ratón).
      await page.evaluate(() => {
        const w = window as any;
        w.__frames = [];
        let last = performance.now();
        const tick = (t: number) => {
          w.__frames.push(t - last);
          last = t;
          w.__raf = requestAnimationFrame(tick);
        };
        w.__raf = requestAnimationFrame(tick);
      });
      const box = (await page.getByTestId('viewport-A').boundingBox())!;
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      await page.mouse.move(cx - 200, cy);
      await page.mouse.down();
      for (let i = 0; i <= steps; i++) {
        await page.mouse.move(cx - 200 + (i * 390) / steps, cy + Math.sin(i / 8) * 40);
        await page.waitForTimeout(16);
      }
      await page.mouse.up();
      const frames: number[] = await page.evaluate(() => {
        const w = window as any;
        cancelAnimationFrame(w.__raf);
        return w.__frames.slice(2);
      });
      const sorted = [...frames].sort((a, b) => a - b);
      const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
      const s = await page.evaluate(() => (window as any).__dentivisual.stats());
      const heap = await page.evaluate(() => (window as any).__dentivisual.heapMB());
      row[profile] = {
        loadMs,
        pickingIndexMs: bvhMs,
        frameMsMedian: +q(0.5).toFixed(1),
        frameMsP95: +q(0.95).toFixed(1),
        fpsMedian: +(1000 / q(0.5)).toFixed(1),
        samples: frames.length,
        pixelRatio: s.pixelRatio,
        drawCalls: s.calls,
        trianglesRendered: s.triangles,
        gpuGeometries: s.geometries,
        jsHeapMB: heap ? +heap.toFixed(0) : null,
      };
    }
    report.cases.push(row);
    writeFileSync(join(EVIDENCE, 'perf-report.json'), JSON.stringify(report, null, 2));
  }

  // Estabilidad: 12 sustituciones consecutivas; la memoria no debe crecer de forma sostenida.
  await page.evaluate(() => (window as any).__dentivisual.prefs.getState().set({ quality: 'balanced', qualityOverrides: {} }));
  await page.getByTestId('file-input').setInputFiles(FIX('sphere-6.stl'));
  await waitReady(page);
  await settle(page, 500);
  const heap0 = await page.evaluate(() => (window as any).__dentivisual.heapMB());
  const geo0 = (await page.evaluate(() => (window as any).__dentivisual.stats())).geometries;
  for (let i = 0; i < 12; i++) {
    await page.getByTestId('file-input').setInputFiles(FIX(i % 2 ? 'sphere-6.stl' : 'sphere-4.stl'));
    await waitReady(page);
  }
  await page.getByTestId('file-input').setInputFiles(FIX('sphere-6.stl'));
  await waitReady(page);
  await settle(page, 1000);
  await page.evaluate(() => (window as any).gc?.());
  const heap1 = await page.evaluate(() => (window as any).__dentivisual.heapMB());
  const geo1 = (await page.evaluate(() => (window as any).__dentivisual.stats())).geometries;
  report.replacement = { replacements: 13, heapBeforeMB: heap0 && +heap0.toFixed(0), heapAfterMB: heap1 && +heap1.toFixed(0), gpuGeometriesBefore: geo0, gpuGeometriesAfter: geo1 };
  writeFileSync(join(EVIDENCE, 'perf-report.json'), JSON.stringify(report, null, 2));
  expect(geo1).toBe(geo0);
});
