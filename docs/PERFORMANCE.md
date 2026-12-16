# Rendimiento y compatibilidad: mediciones reales

Todas las cifras proceden de `tests/e2e/perf.spec.ts` (informe crudo en `evidence/perf-report.final.json`) con **geometría sintética** (esferas). Se midieron en un equipo sin GPU utilizable por el navegador, por lo que **el renderizado es por software (SwiftShader)**. Los fotogramas por segundo son una cota inferior muy pesimista y **no representan** el rendimiento en un equipo con GPU. Sirven para comparar perfiles, detectar regresiones y validar el uso de memoria y la carga.

## Entorno

| | |
| --- | --- |
| CPU / RAM | Intel Core i5-7360U, 4 hilos lógicos, 8 GB |
| Navegador | Chrome 160 estable (canal `chrome` de Playwright), WebGL2 vía ANGLE + SwiftShader (Vulkan por software) |
| Viewport / DPR | 1440 × 900, DPR 1 |
| Fecha | 2026-12-16 |

## Carga y fluidez (rotación continua con el ratón)

| Modelo | Perfil | Carga total* | Índice de selección | Fotograma mediana / p95 | fps | Heap JS |
| --- | --- | --- | --- | --- | --- | --- |
| 5 120 tri | Rendimiento | 1,1 s | 0,09 s | 167 / 183 ms | 6 | 10 MB |
| 5 120 tri | Alta calidad | 6,8 s | 0,13 s | 2 150 / 2 417 ms | 0,5 | 9 MB |
| 81 920 tri | Rendimiento | 6,7 s | 0,8 s | 267 / 300 ms | 3,8 | 18 MB |
| 81 920 tri | Alta calidad | 8,3 s | 1,1 s | 2 250 / 2 567 ms | 0,4 | 11 MB |
| 327 680 tri | Rendimiento | 7,5 s | 0,6 s | 383 / 450 ms | 2,6 | 19 MB |
| 327 680 tri | Alta calidad | 11,2 s | 5,3 s | 2 683 / 3 167 ms | 0,4 | 19 MB |
| 1 310 720 tri (STL 65 MB) | Rendimiento | 6,4 s | 2,2 s | 583 / 617 ms | 1,7 | 49 MB |

\* Desde seleccionar el archivo hasta modelo listo, incluyendo lectura, análisis en worker, soldado de vértices, normales y primer dibujo. Con software GL los primeros dibujos compilan shaders lentamente; en GPU real ese tiempo es muy inferior.

Lecturas fiables aun con render por software:

- **El coste no depende apenas del número de triángulos, sino de los píxeles** (rasterización por CPU): de 5 k a 1,3 M triángulos el fotograma pasa de 167 a 583 ms; la carga y el análisis de 1,3 M triángulos (65 MB) tardan unos 6 s sin bloquear la interfaz (el análisis corre en un Web Worker).
- **Alta calidad (oclusión ambiental + sombras + 2,5× de resolución) es ~10 veces más cara** que Rendimiento: confirma que los efectos son opcionales y que el modo Automático parte de «Rendimiento» al detectar renderizado por software.
- **El índice de selección (BVH) se construye en reposo**, por fragmentos de ~12 ms, sin congelar la interfaz; hasta que termina se indica «indexando selección…». Con 328 k triángulos en el perfil alto tardó 5,3 s porque compite con el dibujo por la misma CPU.

## Objetivos y estado

| Objetivo | Estado | Evidencia |
| --- | --- | --- |
| ~60 fps en dispositivos capaces | **No verificado** (no hay GPU en el entorno de pruebas) | Pendiente de medir en equipos reales |
| Uso estable en dispositivos modestos | Parcial: perfil Rendimiento (sin MSAA, sin sombras, 0,7× al mover) usable a 3–6 fps incluso en software puro | tabla anterior |
| Sin bloqueos largos al cargar | Aprobada: el análisis STL/OBJ/PLY va en un worker; glTF se interpreta en el hilo principal | `perf.spec.ts`; la interfaz responde durante la carga |
| Memoria controlada y estable al sustituir | Aprobada: tras 13 sustituciones consecutivas las geometrías de GPU vuelven a 1 (= base); heap JS 11 → 25 MB (sin recolección forzada; se esperan oscilaciones del GC) | `replacement` en el informe |
| Sin dibujo continuo en reposo | Aprobada: `loopActive === false` y 0 fotogramas en 1,2 s de reposo | e2e «renderizado bajo demanda» |
| Pausa con pestaña oculta | Implementada (`visibilitychange`); sin prueba e2e automatizada | — |
| Recuperación de contexto perdido | Aprobada con `WEBGL_lose_context` | e2e «recuperación tras pérdida del contexto gráfico» |

## Cómo reproducir

```powershell
npm run fixtures -- --stress
npx playwright test --project=chromium --grep @perf
```

El informe se escribe en `evidence/perf-report.json`. Repetir en el hardware objetivo antes de fijar límites en `src/import/limits.ts`.

## Calidad adaptativa

`Automático` parte de una estimación por dispositivo (cadena del renderizador, núcleos, memoria, puntero táctil) y la corrige con la mediana de 30–90 fotogramas continuos: baja de nivel tras 1,2 s por encima de 24 ms; sube tras 8 s por debajo de 13 ms y 15 s desde el último cambio; si una subida debe revertirse se bloquea 60 s (y definitivamente tras dos reversiones). El cambio se aplaza hasta soltar el ratón. Lógica probada en `tests/unit/core.test.ts`. El comportamiento con GPU real y con modelos reales está **pendiente de validar**.

## Compatibilidad de navegadores

| Navegador | Resultado |
| --- | --- |
| Chrome 160 (escritorio) | **Aprobada**: 44 e2e + 4 accesibilidad (axe-core WCAG 2.1 AA) + 5 PWA; 48 unitarias (Vitest). El último ajuste de dos pruebas de tiempo se verificó con el grupo «navegación 3D» (8/8), no con una repetición completa |
| Firefox (Playwright) | **Aprobada**: 16 pruebas de humo (importación, rechazo de archivos, navegación, calidad, inmersivo, manifiesto) |
| WebKit (Playwright, motor de Safari) | **Aprobada**: 16 pruebas de humo. Es el motor, **no Safari real** |
| Edge (escritorio, `msedge`) | Evidencia previa reutilizada: 15/15 de humo antes de añadir la PWA; no repetida con la versión final |
| Emulación Pixel 7 y iPad (Chromium) | **Aprobada**: 2 pruebas por perfil (diseño y gestos táctiles simulados); **no son dispositivos reales** |
| Safari real (macOS/iOS), Android real, PWA instalada en un teléfono | **No ejecutada** |

Todos los navegadores de esta tabla usaron renderizado por software (WebGL por CPU o equivalente), por lo que no validan fluidez, solo funcionalidad.
