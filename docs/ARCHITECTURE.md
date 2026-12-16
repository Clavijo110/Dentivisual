# Arquitectura

Pila: TypeScript, React 19, Three.js (WebGL2), Zustand, Vite. Sin backend.

## Capas

```
src/
  core/      Tipos, orientación/unidades, vistas predefinidas, emisor de eventos. Sin React ni DOM.
  engine/    Motor 3D imperativo. No conoce React.
  import/    Importación desacoplada: orígenes, detección, validación, parsers, worker.
  app/       Sesiones (motor + estado), atajos, selector de archivos, hooks de desarrollo.
  state/     Preferencias persistidas (localStorage) y estado de interfaz.
  ui/        Componentes React. Solo hablan con una `Session`.
  dev/       Geometría sintética para pruebas (no entra en producción).
```

Dependencias permitidas: `ui → app → engine/import → core`. El motor no importa nada de `ui` ni `app`; `import` solo conoce del motor la función pura de árbol de componentes.

### Motor (`src/engine`)

| Módulo | Responsabilidad |
| --- | --- |
| `ViewerEngine` | Renderer, escena, bucle **bajo demanda**, calidad, contexto perdido, picking, sección, captura. |
| `CameraRig` | Estado de cámara (objetivo, distancia, orientación), órbita libre o plato giratorio, zoom hacia el puntero, gestos táctiles, transiciones. Perspectiva y ortográfica comparten estado, por lo que cambiar de modo conserva el encuadre. |
| `SceneModel` | Componentes, visibilidad/opacidad/color **no destructivos** (los materiales originales no se modifican), modos de visualización, calibración de orientación, liberación de recursos. |
| `quality` | Perfiles, `AutoTuner` con histéresis, estimación inicial del dispositivo, límite de píxeles. Lógica pura y probada. |
| `lighting`, `overlay`, `postfx` | Luces (siguen a la cámara o fijas en estudio), marcadores/medidas/caja de selección/planos de sección, oclusión ambiental (carga diferida). |

Decisiones:

- **WebGL2 con Three.js directo, sin React Three Fiber.** El control del bucle bajo demanda, la resolución adaptativa y la recreación del renderer son más sencillos de razonar de forma imperativa y mantienen el motor reemplazable. **WebGPU no se usa**: aún no aporta una ventaja necesaria aquí y reduce la compatibilidad (Safari, dispositivos modestos).
- **Marco de escena fijo**: +Y superior, +Z anterior, +X lado izquierdo del paciente. Cada archivo trae su propio marco; `OrientationProfile` indica qué ejes del archivo son «superior» y «anterior», y el modelo se rota (nunca se escala ni se deforma) hacia el marco de escena. Las vistas anatómicas se marcan como aproximadas mientras la orientación no esté verificada.
- **Renderizado bajo demanda**: un fotograma solo se programa cuando algo cambia (cámara, inercia, animación, redimensionado). En reposo el bucle se detiene (`loopActive === false`). Se pausa con la pestaña oculta.
- **Resolución adaptativa**: tope de DPR por perfil, escala durante la interacción y límite de píxeles absolutos. Nunca se reduce la geometría.
- **BVH** (`three-mesh-bvh`) para selección y zoom hacia el puntero; se construye en reposo, por fragmentos, tras cargar.

### Importación (`src/import`)

```
ModelSource (archivo local, URL, memoria; futuro: API/almacenamiento privado)
   └─ importModel(): leer (progreso real, cancelable) → detectar formato por contenido
        ├─ STL / OBJ / PLY → Web Worker (parsers puros en parsers/*) → geometría soldada + normales
        └─ GLB / GLTF → GLTFLoader (+ Draco local, Meshopt) con recursos externos bloqueados
      → validación (NaN, índices, límites, dimensiones) → árbol de componentes → ImportedModel
```

- Los parsers son funciones puras (`ArrayBuffer → ParseResult`) y se prueban en Node sin DOM.
- Límites configurables en `limits.ts` (tamaño, triángulos, componentes, textura).
- Seguridad: la extensión no basta (se valida la cabecera); los `.gltf` con URIs remotas se rechazan; solo se aceptan recursos externos entregados junto al modelo; las luces/cámaras/puntos/líneas del archivo se descartan; CSP estricta en el build; no hay telemetría.
- `ModelProvider` es la interfaz de integración futura (listar/abrir modelos desde un servidor). No hay implementación de red por defecto.

### Sesiones y estado (`src/app`, `src/state`)

Una `Session` encapsula un motor y un store Zustand propio. Hay dos (A y B) para el modo comparación; cada una tiene su cámara, componentes y herramientas. La UI recibe la sesión por contexto. Las preferencias (calidad, fondo, sensibilidad…) son globales y se persisten; **nunca se guardan nombres de archivo ni datos de modelos**.

### Interfaz (`src/ui`)

El visor ocupa todo el espacio; barra superior mínima, raíl de herramientas, inspector plegable (Componentes, Apariencia, Herramientas, Gráficos, Modelo) y modo inmersivo/presentación. En móvil el raíl pasa abajo y el inspector es una hoja inferior. El cubo de orientación es CSS 3D sincronizado con la cámara sin pasar por React.

## Dientes, plan y persistencia

- `core/teeth.ts` (numeración FDI, sugerencias por nombre) y `core/plan.ts` (poses por etapa, interpolación, desplazamiento y avance) son lógica pura y probada sin DOM.
- `SceneModel.setTeeth/setPlan/setStage/setGhost`: aplican la pose a la **matriz del nodo** del diente (la geometría no se toca); la silueta inicial comparte la geometría con el diente real. Cambiar de etapa cuesta ≈ 0,1 ms con 573 k triángulos y 28 dientes (medido).
- `ViewerEngine.playPlan`: la reproducción corre dentro del mismo bucle bajo demanda y el bucle se detiene al terminar.
- `state/persist.ts`: copia del último modelo y de sus ajustes (cámara, modo, numeración, etapa) en IndexedDB; `Session` la restaura al iniciar sin mostrar el estado vacío.

## Qué cambiar para…

- Sustituir el motor gráfico: implementar la superficie pública de `ViewerEngine` usada por `Session` (setModel, rig, setDisplayMode, setClip, pick, capture…).
- Añadir un origen de modelos: implementar `ModelSource`/`ModelProvider` y llamar `session.load({ primary })`.
- Añadir una herramienta de inspección: estado en `Session`, visual en `overlay.ts`, botón en `Rail`, hoja en `ToolsPanel`.
