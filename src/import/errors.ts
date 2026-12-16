export type ImportErrorCode =
  | 'UNSUPPORTED_FORMAT'
  | 'EMPTY_FILE'
  | 'FILE_TOO_LARGE'
  | 'TOO_COMPLEX'
  | 'CORRUPT'
  | 'INVALID_GEOMETRY'
  | 'NO_GEOMETRY'
  | 'EXTERNAL_RESOURCES'
  | 'MISSING_RESOURCES'
  | 'UNSUPPORTED_FEATURE'
  | 'READ_FAILED'
  | 'CANCELLED'
  | 'INTERNAL';

const TITLES: Record<ImportErrorCode, string> = {
  UNSUPPORTED_FORMAT: 'Formato no compatible',
  EMPTY_FILE: 'Archivo vacío',
  FILE_TOO_LARGE: 'Archivo demasiado grande',
  TOO_COMPLEX: 'Modelo demasiado complejo',
  CORRUPT: 'Archivo dañado',
  INVALID_GEOMETRY: 'Geometría no válida',
  NO_GEOMETRY: 'Sin geometría',
  EXTERNAL_RESOURCES: 'Recursos externos bloqueados',
  MISSING_RESOURCES: 'Faltan archivos asociados',
  UNSUPPORTED_FEATURE: 'Contenido no compatible',
  READ_FAILED: 'No se pudo leer el archivo',
  CANCELLED: 'Carga cancelada',
  INTERNAL: 'Error inesperado',
};

export class ImportError extends Error {
  readonly code: ImportErrorCode;
  /** Qué puede hacer el usuario. */
  readonly hint?: string;
  constructor(code: ImportErrorCode, message: string, hint?: string) {
    super(message);
    this.name = 'ImportError';
    this.code = code;
    this.hint = hint;
  }
  get title(): string {
    return TITLES[this.code];
  }
}

export function toImportError(e: unknown): ImportError {
  if (e instanceof ImportError) return e;
  if (e && typeof e === 'object' && (e as { name?: string }).name === 'AbortError') {
    return new ImportError('CANCELLED', 'La carga se canceló.');
  }
  const msg = e instanceof Error ? e.message : String(e);
  return new ImportError('INTERNAL', msg.slice(0, 300), 'Si el problema continúa, prueba con otro archivo.');
}

/** Serializable para postMessage desde el worker. */
export interface SerializedImportError {
  code: ImportErrorCode;
  message: string;
  hint?: string;
}

export function serializeError(e: unknown): SerializedImportError {
  const err = toImportError(e);
  return { code: err.code, message: err.message, hint: err.hint };
}
