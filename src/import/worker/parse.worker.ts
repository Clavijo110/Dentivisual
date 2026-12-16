/// <reference lib="webworker" />
import { parseObj } from '../parsers/obj';
import { parsePly } from '../parsers/ply';
import { parseStl } from '../parsers/stl';
import { serializeError } from '../errors';
import type { ImportLimits } from '../limits';
import type { ParseResult } from '../parsers/geometry';
import type { ModelFormat } from '../../core/types';

export interface WorkerRequest {
  format: Extract<ModelFormat, 'stl' | 'obj' | 'ply'>;
  name: string;
  buffer: ArrayBuffer;
  limits: ImportLimits;
}
export type WorkerResponse =
  | { ok: true; result: ParseResult }
  | { ok: false; error: ReturnType<typeof serializeError> };

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const { format, name, buffer, limits } = ev.data;
  try {
    const result =
      format === 'stl' ? parseStl(buffer, name, limits) : format === 'obj' ? parseObj(buffer, name, limits) : parsePly(buffer, name, limits);
    const transfer: Transferable[] = [];
    for (const p of result.parts) {
      transfer.push(p.positions.buffer, p.indices.buffer);
      if (p.normals) transfer.push(p.normals.buffer);
      if (p.colors) transfer.push(p.colors.buffer);
    }
    (self as unknown as Worker).postMessage({ ok: true, result } satisfies WorkerResponse, transfer);
  } catch (e) {
    (self as unknown as Worker).postMessage({ ok: false, error: serializeError(e) } satisfies WorkerResponse);
  }
};
