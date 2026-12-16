import type { Axis, OrientationProfile, ProviderMetadata, UnitsInfo, ViewState } from '../core/types';

/**
 * Persistencia local del último modelo (IndexedDB). Los archivos nunca salen del dispositivo.
 * Contiene datos potencialmente clínicos: se borra al quitar el modelo o al desactivar «Recordar modelo».
 */

const DB = 'dentivisual';
const STORE = 'models';
const HINT = (slot: string) => `dentivisual:saved:${slot}:v1`;

export interface SavedExtras {
  camera?: ViewState;
  displayMode?: string;
  globalOpacity?: number;
  orientation?: Pick<OrientationProfile, 'up' | 'front' | 'verified' | 'source'> & { up: Axis; front: Axis };
  units?: UnitsInfo;
  teeth?: Record<string, string>;
  teethSource?: 'metadata' | 'manual' | 'none';
  hidden?: string[];
  stage?: number;
}

export interface SavedModel {
  slot: string;
  name: string;
  savedAt: number;
  primary: string;
  files: Array<{ name: string; type: string; blob: Blob }>;
  /** Alternativa para navegadores que no guardan Blob en IndexedDB (p. ej. Safari en modo privado). */
  buffers?: Array<{ name: string; type: string; data: ArrayBuffer }>;
  metadata: ProviderMetadata | null;
  extras: SavedExtras;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'slot' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const r = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(r.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error ?? new Error('Transacción abortada'));
    });
  } finally {
    db.close();
  }
}

/** Indicio síncrono para no mostrar el estado vacío mientras se restaura. */
export function hasSavedHint(slot: string): boolean {
  try {
    return localStorage.getItem(HINT(slot)) === '1';
  } catch {
    return false;
  }
}
function setHint(slot: string, on: boolean) {
  try {
    if (on) localStorage.setItem(HINT(slot), '1');
    else localStorage.removeItem(HINT(slot));
  } catch {
    /* sin almacenamiento local */
  }
}

export const persistSupported = typeof indexedDB !== 'undefined';

export async function saveModel(rec: SavedModel): Promise<void> {
  try {
    await tx('readwrite', (s) => s.put(rec));
  } catch {
    // Algunos navegadores rechazan Blob en IndexedDB: se reintenta con ArrayBuffer.
    const buffers = await Promise.all(rec.files.map(async (f) => ({ name: f.name, type: f.type, data: await f.blob.arrayBuffer() })));
    await tx('readwrite', (s) => s.put({ ...rec, files: [], buffers }));
  }
  setHint(rec.slot, true);
  // Pide que el navegador no expulse el almacenamiento (silencioso si no se concede).
  void navigator.storage?.persist?.();
}

export async function readModel(slot: string): Promise<SavedModel | null> {
  const r = await tx<SavedModel | undefined>('readonly', (s) => s.get(slot));
  if (!r) return null;
  if (r.buffers?.length) r.files = r.buffers.map((b) => ({ name: b.name, type: b.type, blob: new Blob([b.data], { type: b.type }) }));
  return r;
}

export async function updateExtras(slot: string, extras: SavedExtras): Promise<void> {
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction(STORE, 'readwrite');
      const s = t.objectStore(STORE);
      const g = s.get(slot);
      g.onsuccess = () => {
        const cur = g.result as SavedModel | undefined;
        if (cur) s.put({ ...cur, extras });
      };
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  } finally {
    db.close();
  }
}

export async function deleteModel(slot: string): Promise<void> {
  setHint(slot, false);
  try {
    await tx('readwrite', (s) => s.delete(slot));
  } catch {
    /* nada que borrar */
  }
}
