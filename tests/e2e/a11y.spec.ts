import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { boot, openFile, settle, waitReady } from './helpers';

const summarize = (v: { id: string; impact?: string | null; nodes: { target: unknown }[] }[]) =>
  v.map((x) => `${x.id} (${x.impact}) × ${x.nodes.length}: ${x.nodes.slice(0, 3).map((n) => JSON.stringify(n.target)).join(' ')}`);

test.describe('accesibilidad (axe-core)', () => {
  test('estado vacío', async ({ page }) => {
    await boot(page);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(summarize(r.violations)).toEqual([]);
  });

  test('con modelo y panel abierto', async ({ page }) => {
    await boot(page);
    await openFile(page, 'demo.glb');
    await waitReady(page);
    await settle(page, 600);
    for (const tab of ['components', 'appearance', 'tools', 'graphics', 'model']) {
      await page.getByTestId(`tab-${tab}`).click();
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).exclude('canvas').analyze();
      expect(summarize(r.violations), `pestaña ${tab}`).toEqual([]);
    }
  });

  test('foco visible y navegación por teclado hasta el visor', async ({ page }) => {
    await boot(page);
    await openFile(page, 'demo.glb');
    await waitReady(page);
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const d = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        if (!a || a === document.body) return null;
        const cs = getComputedStyle(a);
        return { label: a.getAttribute('aria-label') ?? a.textContent?.trim().slice(0, 30) ?? a.tagName, outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0, testid: a.getAttribute('data-testid') };
      });
      if (d) {
        seen.add(d.testid ?? d.label ?? '');
        if (d.label && !/Visor 3D/.test(d.label)) expect(d.outline, `sin indicador de foco: ${d.label}`).toBe(true);
      }
    }
    expect([...seen].join(' / ')).toMatch(/viewport-A/);
  });

  test('preferencia de movimiento reducido desactiva transiciones de cámara', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await boot(page);
    await openFile(page, 'demo.glb');
    await waitReady(page);
    expect(await page.evaluate(() => document.documentElement.dataset.motion)).toBe('reduced');
    await page.keyboard.press('3');
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.engine.rig.isAnimating)).toBe(false);
    expect(await page.evaluate(() => (window as any).__dentivisual.sessions.A.state.viewId)).toBe('left');
    await ctx.close();
  });
});
