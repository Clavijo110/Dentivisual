# Dentivisual

Visualizador 3D odontológico (visualización, no diagnóstico). Vite + React 19 + TypeScript + Three.js (WebGL2) + Zustand. Sin backend.

## Comandos

- `npm run dev` · `npm run build` (tsc + vite) · `npm test` (Vitest) · `npm run fixtures` (archivos sintéticos)
- E2E: `npx playwright test --project=chromium` (usa Chrome instalado; GL por software). Humo en otros navegadores: `--grep @smoke`.
- Rendimiento: `npm run fixtures -- --stress` y luego `npx playwright test --grep @perf`.

## Reglas del proyecto

- **No hay modelos dentales en el repo ni se deben generar.** Solo geometría sintética en `src/dev/synthetic.ts` (nunca en producción).
- Capas: `ui → app → engine/import → core`. El motor (`src/engine`) no importa React.
- No presentar como verificado lo que no lo está: orientación y unidades dependen de metadatos o confirmación explícita.
- La apariencia (modos, opacidad, color, sección) es no destructiva; la geometría nunca se modifica ni se simplifica silenciosamente.
- Sin telemetría ni subida de archivos. CSP estricta en el build (`vite.config.ts`).
- Evidencia: capturas y resultados en `evidence/`. Informar cada prueba como Aprobada/Fallida/No ejecutada/Bloqueada.

PWA: manifiesto en `public/`, SW generado en el build (`vite.config.ts` → `src/pwa/sw.template.js`); solo se registra en producción (o `?sw=1` en el build e2e). No cachear modelos ni datos del usuario en el SW.

Documentación: `README.md`, `docs/ARCHITECTURE.md`, `docs/MODEL-INTEGRATION.md`, `docs/PERFORMANCE.md`, `docs/LIMITATIONS.md`.
