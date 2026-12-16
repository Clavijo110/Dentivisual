import { expect, test, type Page } from '@playwright/test';
import { FIX, boot, shot, waitReady } from './helpers';

/** El service worker solo se registra en el build e2e con ?sw=1 para no interferir con el resto de pruebas. */
async function bootWithSw(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?sw=1');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  // Con la primera instalación la página aún no está controlada: se recarga.
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 15_000 });
  await page.waitForFunction(() => !!(window as any).__dentivisual?.sessions.A.engine);
  return errors;
}

test.describe('PWA', () => {
  test('@smoke el manifiesto es válido y sus iconos existen', async ({ page, request }) => {
    await page.goto('/');
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(href).toBeTruthy();
    const res = await request.get(new URL(href!, page.url()).href);
    expect(res.ok()).toBe(true);
    const m = await res.json();
    expect(m).toMatchObject({ display: 'standalone', start_url: './', scope: './', lang: 'es', theme_color: '#14161a' });
    expect(m.name).toContain('Dentivisual');
    const sizes = m.icons.map((i: any) => `${i.sizes}:${i.purpose}`);
    expect(sizes).toEqual(expect.arrayContaining(['192x192:any', '512x512:any', '512x512:maskable']));
    for (const icon of m.icons.filter((i: any) => i.type === 'image/png')) {
      const r = await request.get(new URL(icon.src, new URL(href!, page.url())).href);
      expect(r.ok(), icon.src).toBe(true);
      expect(r.headers()['content-type']).toContain('image/png');
    }
    expect(await page.locator('link[rel="apple-touch-icon"]').count()).toBe(1);
  });

  test('el service worker precachea la aplicación y funciona sin conexión', async ({ page, context }) => {
    test.setTimeout(120_000);
    const errors = await bootWithSw(page);
    const cached = await page.evaluate(async () => {
      const keys = await caches.keys();
      const c = await caches.open(keys.find((k) => k.startsWith('dentivisual-'))!);
      return (await c.keys()).map((r) => new URL(r.url).pathname);
    });
    for (const must of ['/index.html', '/manifest.webmanifest', '/draco/draco_decoder.js', '/icons/icon-192.png', '/favicon.svg']) {
      expect(cached, must).toContain(must);
    }
    expect(cached.some((p) => /^\/assets\/index-.*\.js$/.test(p))).toBe(true);
    expect(cached.some((p) => /^\/assets\/three-.*\.js$/.test(p))).toBe(true);
    expect(cached.some((p) => /parse\.worker-.*\.js$/.test(p))).toBe(true);

    // Sin red: recarga y uso completo (importar un modelo local y verlo).
    await context.setOffline(true);
    await page.reload();
    await page.waitForFunction(() => !!(window as any).__dentivisual?.sessions.A.engine, undefined, { timeout: 30_000 });
    await expect(page.getByRole('heading', { name: 'Abre un modelo 3D' })).toBeVisible();
    await page.getByTestId('file-input').setInputFiles(FIX('sphere-4.stl'));
    await waitReady(page);
    await expect(page.getByTestId('doc-title')).toContainText('sphere-4.stl');
    await shot(page, `30-pwa-sin-conexion-${test.info().project.name}`);
    await context.setOffline(false);
    expect(errors).toEqual([]);
  });

  test('un navegador de escritorio la considera instalable (sin errores de instalabilidad)', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'getInstallabilityErrors solo existe en Chromium');
    await bootWithSw(page);
    const cdp = await context.newCDPSession(page);
    const r = (await cdp.send('Page.getInstallabilityErrors' as any)) as { installabilityErrors: Array<{ errorId: string }> };
    // «in-incognito» es propio del contexto de pruebas de Playwright, no de la aplicación.
    expect(r.installabilityErrors.map((e) => e.errorId).filter((e) => e !== 'in-incognito')).toEqual([]);
  });

  test('aparece el botón de instalar cuando el navegador lo ofrece', async ({ page }) => {
    await boot(page);
    await expect(page.getByTestId('install-app')).toHaveCount(0);
    await page.evaluate(() => {
      const ev: any = new Event('beforeinstallprompt', { cancelable: true });
      (window as any).__prompted = false;
      ev.prompt = async () => ((window as any).__prompted = true);
      ev.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(ev);
    });
    await expect(page.getByTestId('install-app')).toBeVisible();
    await page.getByTestId('install-app').click();
    await expect.poll(() => page.evaluate(() => (window as any).__prompted)).toBe(true);
    await expect(page.getByTestId('install-app')).toHaveCount(0);
  });

  test('la ayuda explica cómo instalarla', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('?');
    await expect(page.getByTestId('install-hint')).toContainText(/Instalar app|Añadir a pantalla de inicio/);
  });
});
