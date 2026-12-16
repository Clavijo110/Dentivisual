import { expect, type Page } from '@playwright/test';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';

export const FIX = (name: string) => join(process.cwd(), 'tests', 'fixtures', 'generated', name);
export const EVIDENCE = join(process.cwd(), 'evidence');
mkdirSync(EVIDENCE, { recursive: true });

type Slot = 'A' | 'B';

export async function boot(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  await page.goto('/');
  await page.waitForFunction(() => !!(window as any).__dentivisual?.sessions.A.engine);
  return errors;
}

export async function openFile(page: Page, name: string) {
  await page.getByTestId('file-input').setInputFiles(FIX(name));
}

export async function waitReady(page: Page, slot: Slot = 'A') {
  await page.waitForFunction((s) => (window as any).__dentivisual.sessions[s].state.status === 'ready', slot, { timeout: 30_000 });
}

export async function waitPicking(page: Page, slot: Slot = 'A') {
  await page.waitForFunction((s) => (window as any).__dentivisual.sessions[s].engine?.isPickingReady, slot, { timeout: 30_000 });
}

/** Espera a que el motor quede en reposo (con GL por software el primer arranque puede tardar varios segundos). */
export async function waitIdle(page: Page, slot: Slot = 'A') {
  await waitPicking(page, slot);
  await expect
    .poll(
      async () => {
        const f = () => page.evaluate((s) => (window as any).__dentivisual.stats(s).frameCount as number, slot);
        const a = await f();
        await page.waitForTimeout(1500);
        return (await f()) === a;
      },
      { timeout: 60_000, intervals: [100] },
    )
    .toBe(true);
}

export const rigState = (page: Page, slot: Slot = 'A') =>
  page.evaluate((s) => (window as any).__dentivisual.sessions[s].engine.rig.getState(), slot) as Promise<{
    target: number[];
    distance: number;
    quaternion: number[];
    mode: string;
  }>;

export const sessionState = (page: Page, slot: Slot = 'A') =>
  page.evaluate((s) => {
    const st = (window as any).__dentivisual.sessions[s].state;
    const { info, ...rest } = st;
    return { ...rest, infoName: info?.name, triangles: info?.stats.triangles };
  }, slot) as Promise<Record<string, any>>;

export async function settle(page: Page, ms = 900) {
  await page.waitForTimeout(ms);
}

export async function shot(page: Page, name: string) {
  await page.screenshot({ path: join(EVIDENCE, `${name}.png`) });
}

/** Busca dos o más puntos de pantalla que caen sobre el modelo (usa el picking real del motor). */
export function surfacePoints(page: Page, count: number) {
  return page.evaluate((n) => {
    const e = (window as any).__dentivisual.sessions.A.engine;
    const r = document.querySelector('[data-testid=viewport-A]')!.getBoundingClientRect();
    const out: number[][] = [];
    for (let y = 0.25; y < 0.9 && out.length < n; y += 0.07)
      for (let x = 0.2; x < 0.9 && out.length < n; x += 0.1) {
        if (e.pick(r.left + r.width * x, r.top + r.height * y)) out.push([r.left + r.width * x, r.top + r.height * y]);
      }
    return out;
  }, count);
}

export function expectNoErrors(errors: string[]) {
  const real = errors.filter((e) => !/GPU stall|swiftshader|Automatic fallback to software WebGL/i.test(e));
  expect(real, real.join('\n')).toEqual([]);
}
