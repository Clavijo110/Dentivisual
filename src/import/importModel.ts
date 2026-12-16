import type { ImportedModel } from '../core/model';
import type { ModelFormat, ModelInfo, ProviderMetadata } from '../core/types';
import { applyMetadata, parseProviderMetadata } from '../core/orientation';
import { parsePlan } from '../core/plan';
import { Box3 } from 'three';
import { buildTree, partsToObject } from './buildScene';
import { detectFormat, extensionOf, isModelFileName } from './detect';
import { ImportError, toImportError, type SerializedImportError } from './errors';
import { loadGltf } from './gltf';
import { DEFAULT_LIMITS, type ImportLimits } from './limits';
import { LocalFileSource, type ModelSource } from './sources';
import type { ParseResult } from './parsers/geometry';
import type { WorkerRequest, WorkerResponse } from './worker/parse.worker';

export type ImportStage = 'reading' | 'parsing' | 'building';

export interface ImportProgress {
  stage: ImportStage;
  /** 0..1, o null si es indeterminado. */
  fraction: number | null;
}

export interface ImportBundle {
  primary: ModelSource;
  /** Recursos asociados a un .gltf (bin, texturas), por nombre de archivo. */
  resources?: Map<string, File>;
  /** Metadatos del proveedor (sidecar *.dentivisual.json), ya leídos. */
  metadata?: ProviderMetadata | null;
}

export interface ImportOptions {
  signal?: AbortSignal;
  onProgress?: (p: ImportProgress) => void;
  limits?: Partial<ImportLimits>;
}

/** Agrupa los archivos soltados: elige el modelo principal y asocia recursos y metadatos. */
export async function bundleFromFiles(files: File[]): Promise<ImportBundle> {
  const models = files.filter((f) => isModelFileName(f.name));
  if (!models.length) {
    const first = files[0];
    throw new ImportError(
      'UNSUPPORTED_FORMAT',
      first ? `“${first.name}” no es un modelo compatible.` : 'No se recibió ningún archivo.',
      'Formatos admitidos: GLB, GLTF, STL, OBJ y PLY.',
    );
  }
  // Un GLB/STL/OBJ/PLY suelto manda sobre un .gltf si hay varios; el resto se ignora (una carga = un modelo).
  const primary = models[0];
  const resources = new Map<string, File>();
  let metadata: ProviderMetadata | null = null;
  for (const f of files) {
    if (f === primary) continue;
    const lower = f.name.toLowerCase();
    if (lower.endsWith('.dentivisual.json') && f.size < 256 * 1024) {
      try {
        metadata = parseProviderMetadata(JSON.parse(await f.text()));
      } catch {
        /* metadatos inválidos: se ignoran */
      }
    } else resources.set(lower, f);
  }
  return { primary: new LocalFileSource(primary), resources, metadata };
}

export async function importModel(bundle: ImportBundle, opts: ImportOptions = {}): Promise<ImportedModel> {
  const limits = { ...DEFAULT_LIMITS, ...opts.limits };
  const { signal, onProgress } = opts;
  const check = () => {
    if (signal?.aborted) throw new ImportError('CANCELLED', 'La carga se canceló.');
  };
  const src = bundle.primary;

  try {
    if (src.size !== null && src.size > limits.maxFileBytes) {
      throw new ImportError(
        'FILE_TOO_LARGE',
        `“${src.name}” pesa ${(src.size / 1048576).toFixed(0)} MB; el máximo es ${(limits.maxFileBytes / 1048576).toFixed(0)} MB.`,
        'Reduce el modelo o exporta en GLB comprimido.',
      );
    }
    onProgress?.({ stage: 'reading', fraction: 0 });
    const buffer = await src.read({
      signal,
      onProgress: (p) => onProgress?.({ stage: 'reading', fraction: p.total ? p.loaded / p.total : null }),
    });
    check();
    if (buffer.byteLength > limits.maxFileBytes) {
      throw new ImportError('FILE_TOO_LARGE', 'El archivo supera el tamaño máximo permitido.');
    }
    const byteLength = buffer.byteLength; // el buffer se transfiere al worker y queda vacío
    const format: ModelFormat = detectFormat(src.name, new Uint8Array(buffer, 0, Math.min(1024, buffer.byteLength)), buffer.byteLength);

    onProgress?.({ stage: 'parsing', fraction: null });
    let root;
    let metadata = bundle.metadata ?? null;
    let degenerate = 0;
    const warnings: string[] = [];

    if (format === 'glb' || format === 'gltf') {
      const g = await loadGltf(buffer, bundle.resources ?? new Map(), limits, signal);
      root = g.root;
      metadata = metadata ?? g.metadata;
      warnings.push(...g.warnings);
      degenerate = 0;
    } else {
      const result = await parseInWorker(format, src.name, buffer, limits, signal);
      check();
      onProgress?.({ stage: 'building', fraction: null });
      root = partsToObject(result.parts);
      degenerate = result.degenerateTriangles;
      warnings.push(...result.warnings);
    }
    check();
    onProgress?.({ stage: 'building', fraction: null });

    const { tree, stats } = buildTree(root, metadata?.categories, metadata?.teeth);
    if (stats.meshes === 0) {
      throw new ImportError('NO_GEOMETRY', `“${src.name}” no contiene geometría visible.`, 'Comprueba que el archivo incluye mallas de triángulos.');
    }
    if (stats.triangles > limits.maxTriangles) {
      throw new ImportError(
        'TOO_COMPLEX',
        `El modelo tiene ${Math.round(stats.triangles).toLocaleString('es')} triángulos; el límite es ${limits.maxTriangles.toLocaleString('es')}.`,
        'Simplifica el modelo antes de importarlo.',
      );
    }
    if (countNodes(tree) > limits.maxComponents) {
      throw new ImportError('TOO_COMPLEX', 'El modelo tiene demasiados componentes.');
    }
    const box = new Box3().setFromObject(root, true);
    const dims = box.getSize(box.min.clone());
    if (box.isEmpty() || ![dims.x, dims.y, dims.z].every(Number.isFinite) || Math.max(dims.x, dims.y, dims.z) === 0) {
      throw new ImportError('INVALID_GEOMETRY', 'El modelo tiene dimensiones nulas o no válidas.');
    }
    if (degenerate > 0) warnings.push(`${degenerate.toLocaleString('es')} triángulos degenerados (área cero); se conservan tal cual.`);
    if (!metadata?.orientation) warnings.push('Orientación no verificada: las vistas anatómicas son aproximadas hasta calibrarla.');

    const { orientation, units } = applyMetadata(format, metadata);
    const info: ModelInfo = {
      name: src.name,
      format,
      bytes: byteLength,
      stats: { ...stats, bytes: byteLength, degenerateTriangles: degenerate },
      tree,
      orientation,
      units,
      warnings,
      plan: parsePlan(metadata?.stages, metadata?.movements) ?? undefined,
    };
    return { root, info };
  } catch (e) {
    throw toImportError(e);
  }
}

function countNodes(tree: { children: unknown[] }[]): number {
  let n = 0;
  const walk = (a: { children: unknown[] }[]) => {
    for (const x of a) {
      n++;
      walk(x.children as { children: unknown[] }[]);
    }
  };
  walk(tree);
  return n;
}

function parseInWorker(
  format: 'stl' | 'obj' | 'ply',
  name: string,
  buffer: ArrayBuffer,
  limits: ImportLimits,
  signal?: AbortSignal,
): Promise<ParseResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker/parse.worker.ts', import.meta.url), { type: 'module' });
    const done = () => {
      signal?.removeEventListener('abort', onAbort);
      worker.terminate();
    };
    const onAbort = () => {
      done();
      reject(new ImportError('CANCELLED', 'La carga se canceló.'));
    };
    if (signal?.aborted) return onAbort();
    signal?.addEventListener('abort', onAbort, { once: true });
    worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      done();
      if (ev.data.ok) resolve(ev.data.result);
      else reject(rehydrate(ev.data.error));
    };
    worker.onerror = (ev) => {
      done();
      reject(new ImportError('INTERNAL', ev.message || 'Falló el procesamiento del archivo.'));
    };
    const req: WorkerRequest = { format, name, buffer, limits };
    worker.postMessage(req, [buffer]);
  });
}

function rehydrate(e: SerializedImportError): ImportError {
  return new ImportError(e.code, e.message, e.hint);
}

export { extensionOf };
