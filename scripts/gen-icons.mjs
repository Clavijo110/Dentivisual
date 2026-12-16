// Genera los iconos PNG de la PWA a partir del logotipo (renderizado con Chrome vía Playwright).
// Uso: node scripts/gen-icons.mjs
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
mkdirSync(out, { recursive: true });

/** `scale` = fracción del lado que ocupa el logotipo (maskable necesita zona segura ≈ 60 %). */
const svg = (scale) => `
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#14161a"/>
  <g transform="translate(256 256) scale(${(512 * scale) / 32}) translate(-16 -16)">
    <path d="M16 4.5 26 10.5v11L16 27.5 6 21.5v-11z" fill="none" stroke="#6ea0ff" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M6 10.5 16 16.5l10-6M16 16.5v11" fill="none" stroke="#6ea0ff" stroke-width="1.2" stroke-linejoin="round" opacity=".6"/>
  </g>
</svg>`;

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
const targets = [
  ['icon-512.png', 512, 0.72],
  ['icon-192.png', 192, 0.72],
  ['icon-maskable-512.png', 512, 0.5],
  ['apple-touch-icon.png', 180, 0.72],
];
for (const [name, size, scale] of targets) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg(scale)}`);
  await page.screenshot({ path: join(out, name), clip: { x: 0, y: 0, width: size, height: size } });
  console.log('·', name);
}
await browser.close();
