import { DirectionalLight, Group, HemisphereLight, type Quaternion, type Vector3 } from 'three';
import type { LightingMode } from '../core/types';
import type { ShadowQuality } from './quality';

/**
 * Iluminación de tres puntos. En modo "cámara" las luces siguen a la cámara (el detalle de la superficie se lee
 * igual al girar el modelo); en modo "estudio" son fijas en el mundo y permiten sombras.
 */
export class LightRig {
  readonly group = new Group();
  readonly key = new DirectionalLight('#ffffff', 1.35);
  readonly fill = new DirectionalLight('#dfe7ff', 0.4);
  readonly rim = new DirectionalLight('#fff4e6', 0.4);
  readonly hemi = new HemisphereLight('#e8edf5', '#2a2d33', 0.3);
  private mode: LightingMode = 'camera';
  private radius = 1;

  constructor() {
    this.group.add(this.key, this.key.target, this.fill, this.fill.target, this.rim, this.rim.target, this.hemi);
    this.layout(1);
  }

  layout(radius: number) {
    this.radius = radius;
    const r = radius * 3;
    this.key.position.set(-0.8 * r, 1.1 * r, 1.4 * r);
    this.fill.position.set(1.3 * r, 0.2 * r, 0.9 * r);
    this.rim.position.set(0.2 * r, 0.8 * r, -1.6 * r);
    const s = this.key.shadow;
    const ext = radius * 1.6;
    s.camera.left = -ext;
    s.camera.right = ext;
    s.camera.top = ext;
    s.camera.bottom = -ext;
    s.camera.near = radius * 0.2;
    s.camera.far = radius * 9;
    s.camera.updateProjectionMatrix();
    s.bias = -0.0004;
    s.normalBias = radius * 0.004;
  }

  setMode(mode: LightingMode) {
    this.mode = mode;
  }

  /** Coloca el rig en el centro del modelo y, en modo cámara, lo orienta como la cámara. */
  sync(center: Vector3, cameraQuaternion: Quaternion) {
    this.group.position.copy(center);
    if (this.mode === 'camera') this.group.quaternion.copy(cameraQuaternion);
    else this.group.quaternion.identity();
    this.group.updateMatrixWorld(true);
  }

  setShadows(q: ShadowQuality, enabledByMode: boolean): boolean {
    const on = enabledByMode && q !== 'off' && this.mode === 'studio';
    this.key.castShadow = on;
    const size = q === 'high' ? 2048 : 1024;
    if (on && this.key.shadow.mapSize.x !== size) {
      this.key.shadow.mapSize.set(size, size);
      this.key.shadow.map?.dispose();
      this.key.shadow.map = null;
    }
    this.key.shadow.radius = q === 'high' ? 3 : 2;
    return on;
  }

  get currentRadius() {
    return this.radius;
  }

  dispose() {
    this.key.shadow.map?.dispose();
  }
}
