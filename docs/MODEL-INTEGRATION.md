# Guía: incorporar los modelos odontológicos reales

No hace falta modificar código para cargar modelos: se abren desde el selector o arrastrándolos. Esta guía indica cómo entregarlos para que la visualización sea correcta y qué verificar la primera vez.

## Formatos

| Formato | Recomendación | Notas |
| --- | --- | --- |
| **GLB** | Preferido | Autocontenido; admite componentes con nombre, materiales, texturas, Draco y Meshopt. |
| **GLTF** | Válido | Solo si se arrastran juntos el `.gltf`, los `.bin` y las texturas. Las URL remotas se bloquean. |
| **STL** | Válido (binario) | Sin unidades, color ni componentes. El STL de texto está limitado (≈150 MB). |
| **OBJ** | Válido | Los grupos/objetos (`o`, `g`) se convierten en componentes. Los MTL externos se ignoran. |
| **PLY** | Válido | Con caras triangulares y, opcionalmente, color por vértice. Las nubes de puntos se rechazan. |

Límites por defecto (`src/import/limits.ts`): 400 MB por archivo, 12 M de triángulos, 5000 componentes. Ajústalos según los equipos objetivo **tras medir con los archivos reales**.

## Metadatos del proveedor (recomendado)

El visor no asume orientación, escala ni unidades. Para que las vistas anatómicas y las medidas se presenten como verificadas, el proveedor puede declararlas:

**En un GLB/GLTF** (`asset.extras` o `extras` raíz):

```json
{ "asset": { "version": "2.0", "extras": { "dentivisual": {
  "schema": "dentivisual/1",
  "orientation": { "up": "+Y", "front": "+Z" },
  "units": "mm",
  "categories": { "NombreDelNodo": "Etiqueta visible" }
} } } }
```

**Para cualquier formato**: un archivo `NOMBRE.dentivisual.json` con el mismo contenido, soltado junto al modelo.

- `up`: eje del archivo que apunta hacia superior (cráneo). `front`: eje que apunta hacia anterior (hacia donde mira el paciente). Valores `+X -X +Y -Y +Z -Z`, no paralelos.
- `units`: `mm`, `cm` o `m`.
- `categories`: etiquetas **declaradas** por nombre de nodo (arcada, encía, implante…). El visor no clasifica ni segmenta por su cuenta.

Sin metadatos, orientación y unidades quedan como «sin verificar»: las vistas anatómicas se marcan con «≈» y las distancias se expresan en «u» (unidades del archivo).

## Primera carga con un modelo real (lista de comprobación)

1. Abrir el modelo y revisar el panel **Modelo → Avisos**.
2. **Orientación**: usar *Perspectivas → Frontal*. Si no es la vista frontal esperada, ajustar «Eje superior» y «Eje anterior» y marcar «Confirmo esta orientación». Con modelos de la misma procedencia, acordar con el proveedor un convenio fijo y declararlo en los metadatos.
3. **Unidades**: confirmar la unidad (p. ej. mm) y medir una dimensión conocida (ancho de un incisivo, un patrón de calibración) para comprobar la escala antes de dar valor a las medidas.
4. **Componentes**: comprobar que el árbol refleja las piezas suministradas (arcadas, dientes, encía…). Los nombres se muestran tal cual vienen en el archivo.
5. **Rendimiento**: probar con el modelo más pesado en el dispositivo más modesto previsto y registrar fps y tiempo de carga (ver `docs/PERFORMANCE.md`).
6. **Color/material**: comparar «Original», «Sólido» y «Anatómico neutro» con la referencia del proveedor.

## Privacidad

Los archivos se leen y procesan en el navegador. No se suben a ningún servidor ni se registra telemetría. Las preferencias guardadas (`localStorage`) no incluyen nombres de archivo. No uses datos de pacientes reales en entornos de prueba compartidos sin base legal y acuerdos adecuados.

## Cuando los modelos vengan de un servidor

Implementar `ModelSource` (o `ModelProvider` para listar) en `src/import/sources.ts` y llamar `session.load({ primary: source })`. `UrlSource` ya lee por `fetch` con progreso real, pero requiere CORS/`credentials` adecuados y ampliar `connect-src` de la CSP al origen concreto. La autenticación y el almacenamiento seguro quedan fuera del alcance actual.
