import type { Object3D } from 'three';
import type { ModelInfo } from './types';

/** Resultado de la capa de importación; es lo único que el motor necesita para mostrar un modelo. */
export interface ImportedModel {
  /** Raíz en el marco de coordenadas del archivo (sin calibrar). */
  root: Object3D;
  info: ModelInfo;
}
