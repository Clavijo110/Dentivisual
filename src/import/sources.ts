import { ImportError } from './errors';

const MAX_URL_BYTES = 400 * 1024 * 1024;

export interface ReadProgress {
  loaded: number;
  /** null si el tamaño total no se conoce. */
  total: number | null;
}

/**
 * Origen de bytes de un modelo. La importación solo conoce esta interfaz: el origen puede ser un archivo local,
 * una URL o, en el futuro, un almacenamiento privado o una API.
 */
export interface ModelSource {
  readonly name: string;
  readonly size: number | null;
  read(opts?: { signal?: AbortSignal; onProgress?: (p: ReadProgress) => void }): Promise<ArrayBuffer>;
}

/** Descriptor de un modelo ofrecido por un proveedor (servidor, API, almacenamiento). */
export interface ModelDescriptor {
  id: string;
  name: string;
  size?: number;
  updatedAt?: string;
}

/** Punto de integración futuro. No se incluye ninguna implementación de red por defecto. */
export interface ModelProvider {
  readonly id: string;
  list(signal?: AbortSignal): Promise<ModelDescriptor[]>;
  open(id: string): ModelSource;
}

export class LocalFileSource implements ModelSource {
  constructor(private file: File) {}
  get name() {
    return this.file.name;
  }
  get size() {
    return this.file.size;
  }
  get blob(): File {
    return this.file;
  }

  async read(opts: { signal?: AbortSignal; onProgress?: (p: ReadProgress) => void } = {}): Promise<ArrayBuffer> {
    const { signal, onProgress } = opts;
    try {
      if (!this.file.stream) return await this.file.arrayBuffer();
      const total = this.file.size;
      const out = new Uint8Array(total);
      const reader = this.file.stream().getReader();
      let off = 0;
      for (;;) {
        if (signal?.aborted) {
          void reader.cancel();
          throw new ImportError('CANCELLED', 'La carga se canceló.');
        }
        const { done, value } = await reader.read();
        if (done) break;
        out.set(value, off);
        off += value.length;
        onProgress?.({ loaded: off, total });
      }
      return out.buffer;
    } catch (e) {
      if (e instanceof ImportError) throw e;
      throw new ImportError('READ_FAILED', `No se pudo leer “${this.file.name}”.`, 'Comprueba que el archivo sigue disponible y tienes permiso para leerlo.');
    }
  }
}

/** Descarga desde una URL (mismo origen o CORS). Con progreso real si el servidor informa Content-Length. */
export class UrlSource implements ModelSource {
  constructor(
    readonly url: string,
    readonly name: string,
    private init: RequestInit = { credentials: 'same-origin', referrerPolicy: 'no-referrer' },
  ) {}
  size: number | null = null;

  async read(opts: { signal?: AbortSignal; onProgress?: (p: ReadProgress) => void } = {}): Promise<ArrayBuffer> {
    const { signal, onProgress } = opts;
    const parsed = new URL(this.url, location.href);
    if (parsed.origin !== location.origin && parsed.protocol !== 'https:') {
      throw new ImportError('EXTERNAL_RESOURCES', 'Solo se admiten URL https o del mismo origen.');
    }
    let res: Response;
    try {
      res = await fetch(this.url, { ...this.init, signal });
    } catch (e) {
      if ((e as Error).name === 'AbortError') throw new ImportError('CANCELLED', 'La carga se canceló.');
      throw new ImportError('READ_FAILED', 'No se pudo descargar el modelo.', 'Comprueba la conexión y los permisos del servidor.');
    }
    if (!res.ok) throw new ImportError('READ_FAILED', `El servidor respondió ${res.status}.`);
    const len = Number(res.headers.get('content-length'));
    const total = Number.isFinite(len) && len > 0 ? len : null;
    this.size = total;
    if (!res.body) return res.arrayBuffer();
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      if (loaded > MAX_URL_BYTES) {
        void reader.cancel();
        throw new ImportError('FILE_TOO_LARGE', 'La descarga supera el tamaño máximo permitido.');
      }
      onProgress?.({ loaded, total });
    }
    const out = new Uint8Array(loaded);
    let o = 0;
    for (const c of chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out.buffer;
  }
}

export class MemorySource implements ModelSource {
  constructor(
    readonly name: string,
    private data: ArrayBuffer,
  ) {}
  get size() {
    return this.data.byteLength;
  }
  async read(): Promise<ArrayBuffer> {
    return this.data.slice(0);
  }
}
