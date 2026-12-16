# Limitaciones y pendientes de validar

## Alcance

Dentivisual es una herramienta de **visualización**. No emite diagnósticos, no segmenta anatomía, no es un producto sanitario y **no declara cumplimiento normativo ni validación clínica**. Las medidas son distancias rectas entre puntos de la malla, no mediciones clínicas.

## No se ha probado con modelos odontológicos reales

Todas las pruebas usan geometría sintética (esferas, cajas) generada por `src/dev/synthetic.ts`. Queda por validar con los archivos definitivos:

| Pendiente | Qué comprobar |
| --- | --- |
| Orientación | Convenio de ejes de cada proveedor; las vistas anatómicas (frontal, oclusales, laterales) solo son fiables con orientación verificada. |
| Unidades y escala | Unidad real de cada formato/proveedor; contraste de una medida conocida antes de usar valores en mm. |
| Rendimiento | Densidad real de escáneres intraorales (millones de triángulos), tiempos de carga, memoria y fps en los equipos de destino. |
| Componentes | Nombres, jerarquía y categorías suministradas (arcadas, dientes, encías, implantes…). No se infieren. |
| Materiales y color | Aspecto de texturas, color por vértice y modos Sólido/Neutro frente a la referencia del proveedor. |
| Geometría defectuosa | Mallas con huecos, caras duplicadas, normales invertidas o múltiples islas; el visor las muestra tal cual, sin repararlas. |
| Formatos | Variantes reales de STL (con color), PLY y OBJ de cada exportador; GLB con KTX2/Basis (no soportado). |

## Dientes y seguimiento: alcance real

- La selección por diente depende de que el archivo traiga **un componente por diente**. No hay segmentación automática de mallas.
- La numeración FDI debe venir declarada o confirmada por el usuario (nunca se aplica por nombre en silencio). Solo el odontograma de dentición permanente (32) se dibuja; los temporales se pueden asignar pero no aparecen en el odontograma.
- El plan por etapas usa un formato propio (poses relativas por diente, ver `docs/MODEL-INTEGRATION.md`). **No se ha probado con datos reales de ningún proveedor** ni con el visor web de Archform, cuyo formato no se ha inspeccionado. No hay importación de «un modelo por etapa», archivos ZIP ni animaciones glTF (se ignoran).
- «Avance» y «desplazamiento» son magnitudes geométricas respecto a la etapa 0; no son métricas clínicas, no incluyen IPR, ataches ni oclusión.
- **Persistencia**: el último modelo se guarda en IndexedDB del navegador (datos potencialmente clínicos en el dispositivo). Está activada por defecto; se borra con «Quitar modelo» o al desactivar «Recordar». Si el almacenamiento está lleno o bloqueado, la app funciona igual pero no recuerda el modelo. No se cifra.

## Funciones no implementadas o limitadas (decisión consciente)

- **Superposición de modelos en comparación**: la comparación es lado a lado con cámaras sincronizables. No hay superposición por transparencia porque no existe un registro/alineación validado entre dos modelos; presentarlo como comparación anatómica sería engañoso.
- **Sección**: es un corte visual con planos alineados a los ejes de la escena; no genera tapas ni curvas de sección ni mide sobre el corte.
- **Medidas**: solo distancia entre dos puntos. Sin ángulos, áreas ni espesores. Con unidad sin verificar se expresan en «u».
- **Niveles de detalle / simplificación de geometría**: no se implementan. La resolución adaptativa y los efectos sí se ajustan, pero la malla nunca se reduce (para no falsear la geometría). Si hiciera falta, la decimación debería hacerse offline con trazabilidad y marcarse como derivada.
- **Marcadores, medidas y vistas guardadas**: viven solo en la sesión; no se persisten (decisión de privacidad). La exportación del estado de vista no incluye el modelo.
- **Etiquetas de marcadores y medidas**: se muestran siempre, incluso si el punto queda detrás del modelo (no hay oclusión de etiquetas).
- **Draco y Meshopt**: el decodificador Draco (JS) se sirve desde `public/draco/` y Meshopt va incluido, pero **no se ha probado con un archivo comprimido real** (no hay codificador en el entorno de pruebas).
- **Animaciones/esqueletos de glTF, luces y cámaras del archivo**: se ignoran. KTX2/Basis no soportado.
- **WebGPU**: no se usa (WebGL2 es suficiente y más compatible).
- **Tema claro de la interfaz**: solo hay tema oscuro (el fondo del visor sí es configurable).
- **Backend, pacientes, anotaciones persistentes, colaboración**: fuera de alcance; la arquitectura (`ModelProvider`, sesiones independientes) deja los puntos de integración.

## Seguridad y privacidad: lo que sí hay y lo que no

- Procesamiento local, sin telemetría, CSP estricta en el build, recursos externos de glTF bloqueados, límites de tamaño y de complejidad, validación de cabeceras y de valores no finitos.
- No se ha realizado una auditoría de seguridad externa. La CSP se sirve por `<meta>`; en producción conviene reproducirla como cabecera HTTP.
- El visor no cifra ni protege el archivo en el equipo del usuario; la gestión segura de almacenamiento se abordará cuando se integren orígenes remotos.

## PWA

- Requiere HTTPS para instalarse y registrar el service worker. Probado: manifiesto, iconos, instalabilidad (Chrome, sin errores salvo el propio de contextos de prueba), precache y **uso sin conexión completo** (recarga + importar y ver un modelo local) en Chrome. **No probado**: instalación real en Android o iOS, comportamiento de la app instalada (pantalla completa, notch/zona segura), ni el almacenamiento tras expulsión por falta de espacio.
- iOS Safari no emite el aviso de instalación (se indica el procedimiento manual en la ayuda) y puede purgar el almacenamiento de sitios poco usados: tras volver a abrir, la app puede necesitar conexión una vez.
- No hay «abrir con» (file handlers) ni recepción de archivos compartidos (share target): los modelos se abren con el selector o arrastrando. Se evitó a propósito para no guardar archivos de pacientes en la caché del service worker.
- El service worker es de caché de aplicación completa; un despliegue nuevo se aplica al reabrir (no hay recarga forzada).

## Navegadores

El resultado real de cada navegador figura en `docs/PERFORMANCE.md` (sección «Compatibilidad»). Lo no ejecutado se indica como tal.
