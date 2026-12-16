import { expect, test, type Page } from '@playwright/test';
import { boot, openFile, rigState, settle, waitReady } from './helpers';

async function savedRecord(page: Page) {
  return page.evaluate(
    () =>
      new Promise<any>((resolve) => {
        const req = indexedDB.open('dentivisual', 1);
        req.onerror = () => resolve(null);
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('models')) return resolve(null);
          const g = db.transaction('models').objectStore('models').get('A');
          g.onsuccess = () => {
            const r = g.result;
            resolve(r ? { name: r.name, files: r.files.length, hasCamera: !!r.extras?.camera, mode: r.extras?.displayMode } : null);
          };
          g.onerror = () => resolve(null);
        };
      }),
  );
}

test.describe('quitar modelo y recordarlo al recargar', () => {
  test('@smoke el modelo y la vista sobreviven a una recarga', async ({ page }) => {
    await boot(page);
    await openFile(page, 'sphere-4.stl');
    await waitReady(page);
    await page.getByTestId('tab-appearance').click();
    await page.getByTestId('display-mode').locator('[data-value="wireframe"]').click();
    await page.keyboard.press('3');
    await settle(page, 1200);
    const before = (await rigState(page)).quaternion;
    // Espera a que se guarden los ajustes (debounce de 1,2 s).
    await expect.poll(async () => (await savedRecord(page))?.mode, { timeout: 15_000 }).toBe('wireframe');
    await expect.poll(async () => (await savedRecord(page))?.hasCamera).toBe(true);

    await page.reload();
    // No aparece el estado vacío mientras se restaura.
    await expect(page.getByTestId('empty-A')).toHaveCount(0);
    await waitReady(page);
    await expect(page.getByTestId('doc-title')).toContainText('sphere-4.stl');
    const st = await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.displayMode);
    expect(st).toBe('wireframe');
    const after = (await rigState(page)).quaternion;
    for (let i = 0; i < 4; i++) expect(after[i]).toBeCloseTo(before[i], 3);
  });

  test('quitar modelo lo borra del dispositivo y no reaparece al recargar', async ({ page }) => {
    await boot(page);
    await openFile(page, 'demo.glb');
    await waitReady(page);
    await expect.poll(() => savedRecord(page)).not.toBeNull();
    await page.getByTestId('remove-model').click();
    await expect(page.getByTestId('empty-A')).toBeVisible();
    await expect(page.getByTestId('doc-title')).toContainText('Sin modelo');
    await expect.poll(() => savedRecord(page)).toBeNull();
    await page.reload();
    await expect(page.getByTestId('empty-A')).toBeVisible();
  });

  test('desactivar «Recordar» borra lo guardado', async ({ page }) => {
    await boot(page);
    await openFile(page, 'demo.glb');
    await waitReady(page);
    await expect.poll(() => savedRecord(page)).not.toBeNull();
    await page.getByTestId('tab-model').click();
    await page.getByTestId('remember-model').uncheck();
    await expect.poll(() => savedRecord(page)).toBeNull();
    await page.reload();
    await expect(page.getByTestId('empty-A')).toBeVisible();
  });

  test('un archivo guardado dañado se descarta sin bloquear la app', async ({ page }) => {
    await boot(page);
    await openFile(page, 'demo.glb');
    await waitReady(page);
    await expect.poll(() => savedRecord(page)).not.toBeNull();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const req = indexedDB.open('dentivisual', 1);
          req.onsuccess = () => {
            const db = req.result;
            const t = db.transaction('models', 'readwrite');
            const s = t.objectStore('models');
            const g = s.get('A');
            g.onsuccess = () => {
              const r = g.result;
              r.files = [{ name: r.primary, type: '', blob: new Blob(['no es un glb']) }];
              s.put(r);
            };
            t.oncomplete = () => resolve();
          };
        }),
    );
    await page.reload();
    await expect(page.getByTestId('empty-A')).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => savedRecord(page)).toBeNull();
  });
});
