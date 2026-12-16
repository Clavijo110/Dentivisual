import type { ModelFormat } from '../core/types';
import { ImportError } from './errors';

const EXT_TO_FORMAT: Record<string, ModelFormat> = { glb: 'glb', gltf: 'gltf', stl: 'stl', obj: 'obj', ply: 'ply' };

export function extensionOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

export function isModelFileName(name: string): boolean {
  return extensionOf(name) in EXT_TO_FORMAT;
}

function ascii(bytes: Uint8Array, from: number, len: number): string {
  let s = '';
  const end = Math.min(bytes.length, from + len);
  for (let i = from; i < end; i++) s += String.fromCharCode(bytes[i]);
  return s;
}

/**
 * Determina el formato por contenido (no solo por extensión) y comprueba coherencia.
 * Recibe al menos los primeros 1 KiB del archivo y su tamaño total.
 */
export function detectFormat(name: string, head: Uint8Array, totalBytes: number): ModelFormat {
  if (totalBytes === 0) throw new ImportError('EMPTY_FILE', `“${name}” está vacío.`, 'Comprueba que el archivo se exportó correctamente.');
  const ext = extensionOf(name);
  const byExt = EXT_TO_FORMAT[ext];
  if (!byExt) {
    throw new ImportError(
      'UNSUPPORTED_FORMAT',
      `La extensión “.${ext || '?'}” no es compatible.`,
      'Formatos admitidos: GLB, GLTF, STL, OBJ y PLY.',
    );
  }
  const magic4 = ascii(head, 0, 4);
  const text = ascii(head, 0, 1024);
  const trimmed = text.trimStart();

  switch (byExt) {
    case 'glb':
      if (magic4 !== 'glTF') throw new ImportError('CORRUPT', `“${name}” no es un GLB válido (cabecera incorrecta).`);
      return 'glb';
    case 'gltf':
      if (magic4 === 'glTF') return 'glb'; // GLB con extensión equivocada
      if (!trimmed.startsWith('{')) throw new ImportError('CORRUPT', `“${name}” no es un glTF JSON válido.`);
      return 'gltf';
    case 'ply':
      if (!trimmed.startsWith('ply')) throw new ImportError('CORRUPT', `“${name}” no es un PLY válido (falta la cabecera «ply»).`);
      return 'ply';
    case 'stl': {
      if (magic4 === 'glTF') return 'glb';
      return 'stl';
    }
    case 'obj':
      if (magic4 === 'glTF') return 'glb';
      if (head.length > 4 && head.slice(0, 1024).some((b) => b === 0)) {
        throw new ImportError('CORRUPT', `“${name}” parece binario; un OBJ es texto.`);
      }
      return 'obj';
  }
}

/** Distingue STL binario de ASCII. */
export function isBinaryStl(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 84) return false;
  const n = new DataView(buf).getUint32(80, true);
  if (84 + n * 50 === buf.byteLength) return true;
  // Algunos exportadores añaden relleno: acepta si empieza por "solid" y contiene "facet" → ASCII.
  const head = ascii(new Uint8Array(buf, 0, Math.min(buf.byteLength, 1024)), 0, 1024).toLowerCase();
  const looksAscii = head.trimStart().startsWith('solid') && head.includes('facet');
  if (looksAscii) return false;
  // Sin aspecto de texto: se trata como binario (y se informará de truncamiento si el tamaño no cuadra).
  return true;
}
