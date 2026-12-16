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

## Dientes y seguimiento por etapas (opcional)

El visor **no segmenta** ni adivina qué parte de una malla es un diente: respeta los componentes que entrega el archivo. Para elegir «cada diente» y ver el tratamiento por etapas, el proveedor debe entregar **un componente (nodo/malla/grupo) por diente** y declarar su numeración FDI/ISO 3950 y, si hay plan, el movimiento por etapa.

Se añade al mismo bloque `dentivisual` (en `extras` del GLB, o en `NOMBRE.dentivisual.json` junto al modelo):

```json
{
  "schema": "dentivisual/1",
  "orientation": { "up": "+Y", "front": "+Z" },
  "units": "mm",
  "teeth": { "NombreDelNodo": "11", "OtroNodo": "21" },
  "stages": [{ "label": "Inicial" }, { "label": "Etapa 1" }, { "label": "Final" }],
  "movements": {
    "11": [
      { "t": [0, 0, 0], "q": [0, 0, 0, 1] },
      { "t": [0.3, 0, -0.1], "q": [0, 0.05, 0, 0.9987] },
      { "t": [0.9, 0, -0.5], "q": [0, 0.12, 0, 0.9928] }
    ]
  }
}
```

- `teeth`: número FDI (`11`–`48`, temporales `51`–`85`) por nombre de nodo. Un número solo puede estar en un componente.
- `stages`: al menos 2 (máx. 200). La etapa 0 es la posición original.
- `movements[FDI]`: una pose por etapa (misma longitud que `stages`), **relativa a la posición de la etapa 0**: `x' = R·(x − c) + c + t`, con `q` = cuaternión `[x,y,z,w]` de `R`, `t` en unidades del archivo y `c` el centro de la caja delimitadora del diente en la etapa 0, en el marco del archivo. Un diente sin entrada no se mueve.
- Sin `teeth`, si los nombres son números FDI («11», «Tooth_21», «UR1»…) y hay al menos 4, el visor **sugiere** la numeración y espera la confirmación del usuario; nunca la aplica en silencio. Los demás formatos (Universal, Palmer) deben declararse en `teeth`.
- Un modelo por etapa (p. ej. un STL por etapa y arcada) **no está soportado todavía**: requiere conocer la estructura real de los archivos del proveedor. Ver `docs/LIMITATIONS.md`.

Con plan, el visor ofrece línea de tiempo (reproducir, pausar, arrastrar), tabla de movimiento por diente (desplazamiento, giro y avance) y la silueta translúcida de la posición inicial. Son **datos geométricos del proveedor**: no calculan ni validan resultados clínicos.

## Primera carga con un modelo real (lista de comprobación)

1. Abrir el modelo y revisar el panel **Modelo → Avisos**.
2. **Orientación**: usar *Perspectivas → Frontal*. Si no es la vista frontal esperada, ajustar «Eje superior» y «Eje anterior» y marcar «Confirmo esta orientación». Con modelos de la misma procedencia, acordar con el proveedor un convenio fijo y declararlo en los metadatos.
3. **Unidades**: confirmar la unidad (p. ej. mm) y medir una dimensión conocida (ancho de un incisivo, un patrón de calibración) para comprobar la escala antes de dar valor a las medidas.
4. **Componentes**: comprobar que el árbol refleja las piezas suministradas (arcadas, dientes, encía…). Los nombres se muestran tal cual vienen en el archivo.
5. **Rendimiento**: probar con el modelo más pesado en el dispositivo más modesto previsto y registrar fps y tiempo de carga (ver `docs/PERFORMANCE.md`).
6. **Color/material**: comparar «Original», «Sólido» y «Anatómico neutro» con la referencia del proveedor.

## Privacidad

Los archivos se leen y procesan en el navegador. Para que el modelo siga ahí tras recargar, **se guarda una copia en el almacenamiento del navegador (IndexedDB) de este dispositivo**; «Quitar modelo» (barra superior) y el interruptor «Recordar el modelo al recargar» (panel Modelo) la borran. No se suben a ningún servidor ni se registra telemetría. Las preferencias guardadas (`localStorage`) no incluyen nombres de archivo. No uses datos de pacientes reales en entornos de prueba compartidos sin base legal y acuerdos adecuados.

## Cuando los modelos vengan de un servidor

Implementar `ModelSource` (o `ModelProvider` para listar) en `src/import/sources.ts` y llamar `session.load({ primary: source })`. `UrlSource` ya lee por `fetch` con progreso real, pero requiere CORS/`credentials` adecuados y ampliar `connect-src` de la CSP al origen concreto. La autenticación y el almacenamiento seguro quedan fuera del alcance actual.
