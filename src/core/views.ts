import type { ViewId } from './views.types';

export interface ViewPreset {
  id: ViewId;
  label: string;
  /** Dirección desde el objetivo hacia la cámara, en el marco de escena. */
  dir: [number, number, number];
  /** "Arriba" de la pantalla. */
  up: [number, number, number];
  /** Si su significado anatómico depende de una orientación verificada. */
  anatomical: boolean;
  shortcut?: string;
}

const n = (x: number, y: number, z: number): [number, number, number] => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};

/**
 * Marco de escena: +Y superior, +Z anterior, +X lado izquierdo del paciente.
 * Vista "izquierda" = cámara del lado izquierdo del paciente (+X).
 */
export const VIEW_PRESETS: ViewPreset[] = [
  { id: 'front', label: 'Frontal', dir: [0, 0, 1], up: [0, 1, 0], anatomical: true, shortcut: '1' },
  { id: 'back', label: 'Posterior', dir: [0, 0, -1], up: [0, 1, 0], anatomical: true, shortcut: '2' },
  { id: 'left', label: 'Lateral izquierda', dir: [1, 0, 0], up: [0, 1, 0], anatomical: true, shortcut: '3' },
  { id: 'right', label: 'Lateral derecha', dir: [-1, 0, 0], up: [0, 1, 0], anatomical: true, shortcut: '4' },
  { id: 'top', label: 'Superior', dir: [0, 1, 0], up: [0, 0, -1], anatomical: true, shortcut: '5' },
  { id: 'bottom', label: 'Inferior', dir: [0, -1, 0], up: [0, 0, 1], anatomical: true, shortcut: '6' },
  { id: 'occlusal-upper', label: 'Oclusal superior', dir: [0, -1, 0], up: [0, 0, 1], anatomical: true, shortcut: '7' },
  { id: 'occlusal-lower', label: 'Oclusal inferior', dir: [0, 1, 0], up: [0, 0, -1], anatomical: true, shortcut: '8' },
  { id: 'three-quarter', label: 'Tres cuartos', dir: n(1, 0.35, 1), up: [0, 1, 0], anatomical: true, shortcut: '9' },
  { id: 'isometric', label: 'Isométrica', dir: n(1, 1, 1), up: [0, 1, 0], anatomical: false, shortcut: '0' },
];

export const VIEW_BY_ID: Record<string, ViewPreset> = Object.fromEntries(VIEW_PRESETS.map((v) => [v.id, v]));

export const INITIAL_VIEW: ViewPreset = {
  id: 'three-quarter',
  label: 'Inicial',
  dir: n(0.55, 0.4, 1),
  up: [0, 1, 0],
  anatomical: false,
};
