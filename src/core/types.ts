/** Tipos compartidos entre motor, importación y UI. Sin dependencias de React ni de Three. */

export type CameraMode = 'perspective' | 'orthographic';
export type DisplayMode = 'original' | 'solid' | 'neutral' | 'wireframe' | 'normals';
export type QualityProfileId = 'performance' | 'balanced' | 'high' | 'auto';
export type LightingMode = 'camera' | 'studio';
export type ShadingMode = 'smooth' | 'faceted';
export type RotationMode = 'free' | 'turntable';
export type ToolId = 'navigate' | 'measure' | 'marker' | 'section';
export type ModelFormat = 'glb' | 'gltf' | 'stl' | 'obj' | 'ply';
export type LengthUnit = 'mm' | 'cm' | 'm' | 'unknown';

export type Axis = '+X' | '-X' | '+Y' | '-Y' | '+Z' | '-Z';

export interface OrientationProfile {
  /** Eje del archivo que apunta hacia superior (cráneo). */
  up: Axis;
  /** Eje del archivo que apunta hacia anterior (hacia donde "mira" el paciente). */
  front: Axis;
  /** Solo true si lo confirmó el proveedor (metadatos) o el usuario explícitamente. */
  verified: boolean;
  source: 'default' | 'metadata' | 'manual';
}

export interface UnitsInfo {
  unit: LengthUnit;
  /** Solo true si el proveedor lo declara o el usuario lo confirma. */
  verified: boolean;
  source: 'default' | 'metadata' | 'manual';
}

import type { TreatmentPlan } from './plan';

/** Metadatos opcionales que puede aportar el proveedor (extras de glTF o sidecar JSON). */
export interface ProviderMetadata {
  schema?: 'dentivisual/1';
  orientation?: { up: Axis; front: Axis };
  units?: Exclude<LengthUnit, 'unknown'>;
  /** Etiquetas de componentes por nombre de nodo. Nunca se infieren. */
  categories?: Record<string, string>;
  /** Número FDI de cada componente, por nombre de nodo. */
  teeth?: Record<string, string>;
  /** Etapas del plan y movimiento de cada diente (ver core/plan.ts). */
  stages?: Array<{ label?: string }>;
  movements?: Record<string, Array<{ t: [number, number, number]; q?: [number, number, number, number] }>>;
}

export interface ComponentNode {
  id: string;
  name: string;
  kind: 'group' | 'mesh';
  children: ComponentNode[];
  triangles: number;
  vertices: number;
  /** Categoría solo si el proveedor la declaró; nunca inferida del nombre. */
  category?: string;
  /** Número FDI solo si el proveedor lo declaró. */
  tooth?: string;
}

export interface ComponentState {
  visible: boolean;
  opacity: number;
  /** Color temporal (#rrggbb) o null para el original. */
  color: string | null;
}

export interface ModelStats {
  triangles: number;
  vertices: number;
  meshes: number;
  materials: number;
  textures: number;
  bytes: number;
  degenerateTriangles: number;
  hasVertexColors: boolean;
  hasTextures: boolean;
  hasNormals: boolean;
  /** Tamaño del cuadro delimitador en unidades del archivo. */
  size: [number, number, number];
}

export interface ModelInfo {
  name: string;
  format: ModelFormat;
  bytes: number;
  stats: ModelStats;
  tree: ComponentNode[];
  orientation: OrientationProfile;
  units: UnitsInfo;
  warnings: string[];
  /** Plan por etapas aportado por el proveedor (metadatos). */
  plan?: TreatmentPlan;
}

export interface ViewState {
  v: 1;
  target: [number, number, number];
  distance: number;
  quaternion: [number, number, number, number];
  mode: CameraMode;
}

export interface SurfaceHit {
  componentId: string;
  /** Punto en coordenadas locales del modelo (marco del archivo). */
  local: [number, number, number];
  distance: number;
}

export interface Marker {
  id: string;
  local: [number, number, number];
  label: string;
}

export interface Measurement {
  id: string;
  a: [number, number, number];
  b: [number, number, number];
}

export interface ClipState {
  enabled: boolean;
  axes: Record<'x' | 'y' | 'z', { on: boolean; /** 0..1 dentro del cuadro delimitador */ t: number; flip: boolean }>;
}

export const DEFAULT_CLIP: ClipState = {
  enabled: false,
  axes: {
    x: { on: false, t: 0.5, flip: false },
    y: { on: true, t: 0.5, flip: false },
    z: { on: false, t: 0.5, flip: false },
  },
};
