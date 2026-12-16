import type { Camera, Scene, WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

/**
 * Oclusión ambiental opcional (GTAO). Se carga bajo demanda (chunk aparte) y solo se usa en calidad alta.
 * Es un efecto de presentación: no cambia la geometría ni sirve para medir.
 */
export class PostFX {
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private gtao: GTAOPass;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: Camera, w: number, h: number, radius: number) {
    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.gtao = new GTAOPass(scene, camera, w, h);
    this.gtao.output = GTAOPass.OUTPUT.Default;
    this.gtao.updateGtaoMaterial({ radius: radius * 0.06, distanceExponent: 1, thickness: 1, scale: 1, samples: 12, distanceFallOff: 1 });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1, rings: 2, samples: 12 });
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.gtao);
    this.composer.addPass(new OutputPass());
  }

  setCamera(camera: Camera) {
    this.renderPass.camera = camera;
    this.gtao.camera = camera;
  }

  setSize(w: number, h: number, pixelRatio: number) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    this.gtao.setSize(w * pixelRatio, h * pixelRatio);
  }

  setRadius(r: number) {
    this.gtao.updateGtaoMaterial({ radius: r * 0.06 });
  }

  render() {
    this.composer.render();
  }

  dispose() {
    this.gtao.dispose();
    this.composer.dispose();
  }
}
