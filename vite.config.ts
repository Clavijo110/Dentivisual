import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/** CSP estricta solo en build: en dev Vite inyecta scripts inline para HMR. */
function cspPlugin(): Plugin {
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self' blob: data:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'dentivisual-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<!--CSP-->',
        `<meta http-equiv="Content-Security-Policy" content="${csp}" />`,
      );
    },
  };
}

function listPublic(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? listPublic(p, base) : [relative(base, p).replace(/\\/g, '/')];
  });
}

/** Emite sw.js con la lista de archivos de la aplicación (hash incluido) para uso sin conexión. */
function pwaPlugin(): Plugin {
  return {
    name: 'dentivisual-pwa',
    apply: 'build',
    generateBundle(_o, bundle) {
      const files = new Set<string>(['./', 'index.html']); // el HTML se emite después del bundle: se añade explícito
      for (const f of Object.keys(bundle)) files.add(f);
      for (const f of listPublic(join(process.cwd(), 'public'))) files.add(f);
      files.delete('sw.js');
      const list = [...files].sort();
      const version = createHash('sha256')
        .update(list.join('|'))
        .update(Object.values(bundle).map((b) => (b.type === 'chunk' ? b.code : String(b.source))).join(''))
        .digest('hex')
        .slice(0, 12);
      const tpl = readFileSync(join(process.cwd(), 'src', 'pwa', 'sw.template.js'), 'utf8');
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: tpl.replace(/__VERSION__/g, version).replace('__PRECACHE__', JSON.stringify(list.map((f) => (f === './' ? './' : f)))),
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), cspPlugin(), pwaPlugin()],
  define: {
    __E2E__: JSON.stringify(mode === 'e2e'),
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    // Sin recursos incrustados en base64: mantiene la CSP estricta (font-src 'self').
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/three/')) return 'three';
          if (id.includes('node_modules/react')) return 'react';
        },
      },
    },
  },
  worker: { format: 'es' },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
  },
}));
