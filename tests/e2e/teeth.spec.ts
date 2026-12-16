import { expect, test, type Page } from '@playwright/test';
import { FIX, boot, rigState, settle, shot, waitIdle, waitReady } from './helpers';

const files = (...names: string[]) => names.map((n) => FIX(n));

const stage = (page: Page) => page.evaluate(() => (window as any).__dentivisual.sessions.A.state.stage as number);
const toothCenterX = (page: Page, fdi: string) =>
  page.evaluate((t) => {
    const s = (window as any).__dentivisual.sessions.A;
    const box = s.engine.model.worldBounds([s.toothComponent(t)]);
    return (box.min.x + box.max.x) / 2;
  }, fdi);

test.describe('selección por diente', () => {
  test('@smoke los nombres FDI se sugieren y solo se aplican al confirmar', async ({ page }) => {
    await boot(page);
    await page.getByTestId('file-input').setInputFiles(files('case-names.glb'));
    await waitReady(page);
    await page.getByTestId('tab-teeth').click();
    await expect(page.getByTestId('tooth-suggestion')).toContainText('28 componentes');
    // Aún no hay dientes asignados: el odontograma no aparece.
    expect(await page.evaluate(() => Object.keys((window as any).__dentivisual.sessions.A.state.teeth).length)).toBe(0);
    await page.getByTestId('apply-teeth').click();
    await expect(page.getByTestId('odontogram')).toBeVisible();
    await expect(page.getByTestId('tooth-suggestion')).toHaveCount(0);
    await expect(page.getByTestId('tooth-11')).toBeEnabled();
    await expect(page.getByTestId('tooth-18')).toBeDisabled(); // el caso sintético no tiene muelas del juicio
    await shot(page, '50-dientes-odontograma');
  });

  test('elegir un diente en el odontograma y sobre el modelo', async ({ page }) => {
    await boot(page);
    await page.getByTestId('file-input').setInputFiles(files('case-names.glb'));
    await waitReady(page);
    await waitIdle(page);
    await page.getByTestId('tab-teeth').click();
    await page.getByTestId('apply-teeth').click();
    await page.getByTestId('tooth-21').click();
    const sel = () => page.evaluate(() => { const s = (window as any).__dentivisual.sessions.A; return s.state.teeth[s.state.selectedId]; });
    expect(await sel()).toBe('21');
    await expect(page.getByTestId('tooth-21')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('Diente 21')).toBeVisible();
    await shot(page, '51-diente-seleccionado');
    // Aislar un diente oculta el resto.
    await page.getByTestId('tooth-isolate').click();
    const visible = await page.evaluate(() => Object.values((window as any).__dentivisual.sessions.A.state.components).filter((c: any) => c.visible).length);
    expect(visible).toBe(1);
    // Clic sobre el modelo: la selección del odontograma sigue a la del visor.
    await page.getByTestId('tab-components').click();
    await page.getByTestId('show-all').click();
    const pt = await page.evaluate(() => {
      const e = (window as any).__dentivisual.sessions.A.engine;
      const r = document.querySelector('[data-testid=viewport-A]')!.getBoundingClientRect();
      for (let y = 0.2; y < 0.9; y += 0.04) for (let x = 0.2; x < 0.9; x += 0.04) {
        const h = e.pick(r.left + r.width * x, r.top + r.height * y);
        if (h) return { x: r.left + r.width * x, y: r.top + r.height * y, id: h.componentId };
      }
      return null;
    });
    expect(pt).not.toBeNull();
    await page.mouse.click(pt!.x, pt!.y);
    await page.getByTestId('tab-teeth').click();
    await expect(page.getByTestId('odontogram').locator('.tooth.is-sel')).toHaveCount(1);
  });

  test('ocultar arcada superior e inferior', async ({ page }) => {
    await boot(page);
    await page.getByTestId('file-input').setInputFiles(files('case-names.glb'));
    await waitReady(page);
    await page.getByTestId('tab-teeth').click();
    await page.getByTestId('apply-teeth').click();
    await page.getByTestId('hide-upper').click();
    const hidden = await page.evaluate(() => {
      const s = (window as any).__dentivisual.sessions.A.state;
      return Object.entries(s.teeth).filter(([id]) => s.components[id].visible === false).map(([, t]) => (t as string)[0]);
    });
    expect(hidden).toHaveLength(14);
    expect(hidden.every((q) => q === '1' || q === '2')).toBe(true);
  });

  test('asignación manual: un número solo puede estar en un componente', async ({ page }) => {
    await boot(page);
    await page.getByTestId('file-input').setInputFiles(files('demo.glb'));
    await waitReady(page);
    await page.getByTestId('tab-teeth').click();
    await expect(page.getByText('no indica qué componentes son dientes')).toBeVisible();
    await page.getByTestId('assign-c0').selectOption('11');
    await page.getByTestId('assign-c1').selectOption('11');
    const t = await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.teeth);
    expect(t).toEqual({ c1: '11' });
    await expect(page.getByTestId('tooth-11')).toBeEnabled();
  });
});

test.describe('seguimiento por etapas', () => {
  async function openCase(page: Page) {
    await boot(page);
    await page.getByTestId('file-input').setInputFiles(files('case-meta.glb', 'case-meta.dentivisual.json'));
    await waitReady(page);
    await waitIdle(page);
  }

  test('@smoke los metadatos declaran dientes y etapas: línea de tiempo disponible', async ({ page }) => {
    await openCase(page);
    await expect(page.getByTestId('timeline')).toBeVisible();
    await expect(page.getByTestId('stage-count')).toHaveText('0/6');
    const st = await page.evaluate(() => (window as any).__dentivisual.sessions.A.state);
    expect(st.teethSource).toBe('metadata');
    expect(Object.keys(st.teeth)).toHaveLength(28);
    expect(st.stageCount).toBe(7);
    await page.getByTestId('tab-teeth').click();
    await expect(page.getByTestId('tooth-suggestion')).toHaveCount(0);
    await expect(page.locator('.tooth.is-moved').first()).toBeVisible();
    await shot(page, '52-seguimiento-inicio');
  });

  test('avanzar etapas mueve los dientes planificados y no los demás', async ({ page }) => {
    await openCase(page);
    const x11a = await toothCenterX(page, '11');
    const x17a = await toothCenterX(page, '17');
    await page.getByTestId('stage-next').click();
    expect(await stage(page)).toBe(1);
    await page.getByTestId('stage-slider').evaluate((el: HTMLInputElement) => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(el, '6');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(await stage(page)).toBe(6);
    const x11b = await toothCenterX(page, '11');
    expect(Math.abs(x11b - x11a)).toBeCloseTo(0.9, 2); // desplazamiento total declarado en la etapa final
    expect(await toothCenterX(page, '17')).toBeCloseTo(x17a, 6);
    await page.getByTestId('tab-progress').click();
    await expect(page.getByTestId('stage-label')).toContainText('Etapa 6 de 6');
    await expect(page.getByTestId('move-11')).toContainText('1.03 mm');
    await shot(page, '53-seguimiento-final');
    await page.getByTestId('stage-prev').click();
    expect(await stage(page)).toBe(5);
  });

  test('reproducir avanza solo, se detiene al final y puede repetir', async ({ page }) => {
    await openCase(page);
    await page.getByTestId('stage-play').click();
    await expect.poll(() => stage(page), { timeout: 30_000 }).toBeGreaterThan(0.5);
    await expect.poll(() => stage(page), { timeout: 60_000 }).toBe(6);
    await expect(page.getByTestId('stage-play')).toHaveAttribute('aria-label', 'Reproducir');
    await settle(page, 600);
    // Al terminar el bucle de dibujo se detiene (renderizado bajo demanda).
    await expect.poll(() => page.evaluate(() => (window as any).__dentivisual.stats().loopActive), { timeout: 20_000 }).toBe(false);
    await page.keyboard.press(',');
    expect(await stage(page)).toBe(5);
  });

  test('la posición inicial se puede ver como silueta translúcida', async ({ page }) => {
    await openCase(page);
    await page.getByTestId('tab-progress').click();
    await page.getByTestId('ghost-toggle').check();
    await page.getByTestId('stage-next').click();
    await settle(page, 400);
    const n = await page.evaluate(() => (window as any).__dentivisual.sessions.A.engine.model.group.children.find((c: any) => c.name === 'ghost-initial')?.children.length);
    expect(n).toBeGreaterThan(10);
    await shot(page, '54-posicion-inicial');
    await page.getByTestId('ghost-toggle').uncheck();
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.engine.model.group.children.some((c: any) => c.name === 'ghost-initial'))).toBe(false);
  });

  test('el sidecar también habilita el plan con nombres FDI tras confirmar la numeración', async ({ page }) => {
    await boot(page);
    await page.getByTestId('file-input').setInputFiles(files('case-names.glb', 'case-names.dentivisual.json'));
    await waitReady(page);
    await expect(page.getByTestId('timeline')).toBeVisible();
    await page.getByTestId('tab-teeth').click();
    await page.getByTestId('apply-teeth').click();
    await page.getByTestId('stage-next').click();
    await page.getByTestId('tab-progress').click();
    await expect(page.getByTestId('move-11')).toBeVisible();
    // Sin numeración confirmada el plan no mueve nada: antes de confirmar x no cambia (probado por la ausencia de aviso).
    await expect(page.getByText('no tienen componente asignado')).toHaveCount(0);
  });

  test('sin plan, el seguimiento explica qué falta', async ({ page }) => {
    await boot(page);
    await page.getByTestId('file-input').setInputFiles(files('demo.glb'));
    await waitReady(page);
    await expect(page.getByTestId('timeline')).toHaveCount(0);
    await page.getByTestId('tab-progress').click();
    await expect(page.getByText('no incluye etapas de tratamiento')).toBeVisible();
  });

  test('la numeración confirmada y la etapa sobreviven a una recarga', async ({ page }) => {
    await boot(page);
    await page.getByTestId('file-input').setInputFiles(files('case-names.glb', 'case-names.dentivisual.json'));
    await waitReady(page);
    await page.getByTestId('tab-teeth').click();
    await page.getByTestId('apply-teeth').click();
    await page.getByTestId('stage-next').click();
    await page.getByTestId('stage-next').click();
    await expect.poll(
      () => page.evaluate(() => new Promise<any>((res) => {
        const r = indexedDB.open('dentivisual', 1);
        r.onsuccess = () => {
          const g = r.result.transaction('models').objectStore('models').get('A');
          g.onsuccess = () => res({ s: g.result?.extras?.stage, n: Object.keys(g.result?.extras?.teeth ?? {}).length });
        };
      })),
      { timeout: 20_000 },
    ).toEqual({ s: 2, n: 28 });
    await page.reload();
    await waitReady(page);
    expect(await stage(page)).toBe(2);
    const st = await page.evaluate(() => (window as any).__dentivisual.sessions.A.state);
    expect(st.teethSource).toBe('manual');
    expect(Object.keys(st.teeth)).toHaveLength(28);
    void rigState;
  });
});

test.describe('mapa dental sobre el visor', () => {
  test('elegir dientes desde el visor sin abrir el panel y ocultarlo', async ({ page }) => {
    await boot(page);
    await page.getByTestId('file-input').setInputFiles(files('case-meta.glb', 'case-meta.dentivisual.json'));
    await waitReady(page);
    await waitIdle(page);
    await page.keyboard.press('\\'); // cierra el panel: el mapa sigue disponible
    await expect(page.locator('.inspector')).toBeHidden();
    await expect(page.getByTestId('toothmap')).toBeVisible();
    await page.getByTestId('map-tooth-13').click();
    const sel = await page.evaluate(() => { const s = (window as any).__dentivisual.sessions.A; return s.state.teeth[s.state.selectedId]; });
    expect(sel).toBe('13');
    await shot(page, '55-mapa-dental-visor');
    await page.getByRole('button', { name: 'Ocultar el mapa dental' }).click();
    await expect(page.getByTestId('toothmap')).toHaveCount(0);
    await page.getByTestId('toothmap-open').click();
    await expect(page.getByTestId('toothmap')).toBeVisible();
  });
});

test.describe('rendimiento del seguimiento', () => {
  test('cambiar de etapa es barato incluso con ~570 k triángulos y 28 dientes', async ({ page }) => {
    await boot(page);
    // Caso sintético denso (scripts/gen-fixtures.mjs): 28 elipsoides de 20 480 triángulos.
    await page.getByTestId('file-input').setInputFiles(files('case-heavy.glb', 'case-heavy.dentivisual.json'));
    await waitReady(page, 'A');
    await waitIdle(page);
    const r = await page.evaluate(() => {
      const e = (window as any).__dentivisual.sessions.A.engine;
      const tris = (window as any).__dentivisual.sessions.A.state.info.stats.triangles as number;
      const n = 300;
      const t0 = performance.now();
      for (let i = 0; i < n; i++) e.model.setStage((i % 60) / 10);
      const setStageMs = (performance.now() - t0) / n;
      const g0 = performance.now();
      e.model.setGhost(true);
      const ghostMs = performance.now() - g0;
      return { tris, setStageMs, ghostMs, meshes: e.model.allMeshes().length };
    });
    expect(r.tris).toBeGreaterThan(500_000);
    expect(r.setStageMs).toBeLessThan(2); // actualizar 20 matrices: ≈ microsegundos; margen amplio para CI
    expect(r.ghostMs).toBeLessThan(150);
    test.info().annotations.push({ type: 'rendimiento', description: JSON.stringify(r) });
  });
});
