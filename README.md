# Dentivisual

Visualizador 3D de modelos odontológicos para el navegador. Es una herramienta de **visualización**: no realiza diagnósticos, no es un producto sanitario y no está validada clínicamente. Los modelos se procesan localmente; nada se envía a servidores.

> Estado: el producto está construido y probado con **geometría sintética** (esferas y cajas). Aún no se ha probado con modelos odontológicos reales. Ver [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## Ejecutar

Requisitos: Node 20 o superior.

```powershell
npm install
npm run dev          # desarrollo en http://localhost:5173
npm run build        # comprueba tipos y compila a dist/
npm run preview      # sirve dist/ en http://localhost:4173
```

Pruebas:

```powershell
npm test                              # unitarias (Vitest)
npm run fixtures                      # genera archivos sintéticos en tests/fixtures/generated
npx playwright test --project=chromium   # e2e (compila en modo e2e y sirve en :4173)
npx playwright test --grep @smoke        # humo en todos los navegadores configurados
```

El modo `e2e` (`vite build --mode e2e`) activa `window.__dentivisual` y un botón de escena sintética. **No se incluye en la compilación de producción**.

## Despliegue

**En producción (Vercel): https://dentivisual-orpin.vercel.app** — HTTPS, instalable como PWA. Proyecto `dentivisual` del equipo `alejitoclavijoarce-8797`.

El proyecto de Vercel **no está enlazado a GitHub** (la cuenta de Vercel no tiene la «Login Connection» con GitHub), así que un `git push` no despliega solo. Cada despliegue es un deployment sin repositorio cuyo comando de compilación clona este repositorio público en un commit fijado, ejecuta `npm install && npm run build` y publica `app/dist`, con el `vercel.json` incluido en el propio deployment. Para actualizar: volver a crear el deployment apuntando al nuevo commit, o conectar GitHub en https://vercel.com/account/login-connections y enlazar el repositorio para tener despliegue automático.

Comprobado en producción (2026-12-16, commit `b7b7c06`): cabeceras de seguridad y CSP, manifiesto, service worker, instalabilidad (Chrome), uso sin conexión con importación de un modelo sintético y ausencia de los hooks de desarrollo.

`dist/` es estático: puede servirse desde cualquier hosting de archivos (Nginx, S3 + CDN, Netlify, etc.). Recomendaciones:

- **Vercel**: el repositorio incluye `vercel.json` (CSP y cabeceras de seguridad, caché inmutable para `assets/`, `sw.js` sin caché). Despliegue: `npx vercel deploy --prod` desde esta carpeta (compila en la nube con `npm run build`).
- Servir con HTTPS. El build incluye una CSP estricta mediante `<meta>`; si el hosting permite cabeceras, replícala allí y añade `frame-ancestors 'none'`.
- Cabeceras de caché largas para `assets/*` (nombres con hash) y corta para `index.html`.
- Los decodificadores Draco están en `public/draco/` (copiados de `three/examples/jsm/libs/draco/gltf`); se sirven desde el mismo origen. Si el despliegue usa una subruta, compila con `--base=/subruta/`.

## Usarla como app en el celular (PWA)

Dentivisual es una PWA: se instala desde el navegador y, tras la primera visita en línea, **funciona sin conexión** (la aplicación se guarda en el dispositivo; los modelos nunca se suben ni se guardan, se leen desde tus archivos).

- **Requisito**: servirla por **HTTPS** (en `localhost` también funciona). Sin HTTPS el navegador no ofrece instalar ni registra el service worker.
- **Android (Chrome/Edge)**: menú ⋮ → «Instalar app», o el botón de descarga de la barra superior cuando el navegador lo ofrece.
- **iPhone/iPad (Safari)**: Compartir → «Añadir a pantalla de inicio» (iOS no emite el aviso de instalación).
- **Escritorio (Chrome/Edge)**: icono de instalar en la barra de direcciones.
- **Actualizaciones**: al desplegar una versión nueva se descarga en segundo plano y se aplica la próxima vez que abras la app (no recarga a mitad de una sesión). Se avisa con una notificación.

Piezas: `public/manifest.webmanifest`, iconos en `public/icons/` (regenerables con `node scripts/gen-icons.mjs`), `src/pwa/sw.template.js` (el build emite `dist/sw.js` con la lista de archivos y su hash) y `src/pwa/register.ts`. El service worker solo atiende peticiones GET del mismo origen y no cachea modelos.

## Uso rápido

Abrir (`O`) o arrastrar un archivo GLB, GLTF, STL, OBJ o PLY. Atajos: `F` encuadrar, `R` restablecer, `1`–`0` perspectivas, `P` ortográfica, `M` medir, `N` marcador, `X` sección, `Z` modo inmersivo, `?` ayuda.

## Documentación

- [Arquitectura](docs/ARCHITECTURE.md)
- [Guía para incorporar los modelos odontológicos reales](docs/MODEL-INTEGRATION.md)
- [Rendimiento: mediciones y entorno](docs/PERFORMANCE.md)
- [Limitaciones y pendientes de validar con modelos reales](docs/LIMITATIONS.md)
