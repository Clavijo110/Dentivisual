import type { QualityProfileId } from '../core/types';

export type ConcreteProfile = Exclude<QualityProfileId, 'auto'>;
export type ShadowQuality = 'off' | 'soft' | 'high';

export interface QualitySettings {
  /** Tope del device pixel ratio. */
  dprMax: number;
  /** Escala de resolución mientras el usuario interactúa (1 = sin reducción). */
  interactionScale: number;
  antialias: boolean;
  shadows: ShadowQuality;
  ambientOcclusion: boolean;
  /** 0 = sin tope. Limita la frecuencia de animaciones continuas (inercia, giro de presentación). */
  maxFps: number;
}

export const PROFILES: Record<ConcreteProfile, QualitySettings> = {
  performance: { dprMax: 1, interactionScale: 0.7, antialias: false, shadows: 'off', ambientOcclusion: false, maxFps: 30 },
  balanced: { dprMax: 1.5, interactionScale: 0.85, antialias: true, shadows: 'soft', ambientOcclusion: false, maxFps: 0 },
  high: { dprMax: 2.5, interactionScale: 1, antialias: true, shadows: 'high', ambientOcclusion: true, maxFps: 0 },
};

export const LEVELS: ConcreteProfile[] = ['performance', 'balanced', 'high'];

export interface DeviceHints {
  cores?: number;
  memoryGb?: number;
  coarsePointer?: boolean;
  /** Cadena del renderizador WebGL (p. ej. "SwiftShader", "Mali-G52"). */
  gpu?: string;
  dpr?: number;
  maxTextureSize?: number;
}

/** Heurística inicial para "Automático". Es solo un punto de partida; el AutoTuner corrige con mediciones. */
export function estimateStartLevel(h: DeviceHints): ConcreteProfile {
  const gpu = (h.gpu ?? '').toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render/.test(gpu)) return 'performance';
  let score = 1;
  if ((h.cores ?? 4) <= 4) score -= 0.5;
  if ((h.memoryGb ?? 4) <= 2) score -= 1;
  if (h.coarsePointer) score -= 0.5;
  if (/mali-[gt]?[1-5]\d|adreno \(?[1-5]\d\d|powervr|intel.*(hd|uhd) graphics/.test(gpu)) score -= 0.5;
  if (/rtx|radeon rx|apple m\d|geforce (gtx )?1[0-9]{3}|rx \d{4}/.test(gpu)) score += 1;
  if ((h.cores ?? 4) >= 8) score += 0.25;
  if (score >= 1.75) return 'high';
  if (score >= 0.75) return 'balanced';
  return 'performance';
}

/**
 * Ajuste automático con histéresis: baja rápido si hay saturación sostenida, sube despacio y con prueba,
 * y se bloquea si detecta oscilación (subió → tuvo que bajar).
 */
export class AutoTuner {
  level: number;
  private samples: number[] = [];
  private lastChange = 0;
  private slowSince = 0;
  private fastSince = 0;
  private upBlockedUntil = 0;
  private upFailures = 0;
  private lastWasUp = false;
  readonly maxLevel: number;

  constructor(start: ConcreteProfile, maxLevel: ConcreteProfile = 'high', now = 0) {
    this.level = LEVELS.indexOf(start);
    this.maxLevel = LEVELS.indexOf(maxLevel);
    this.lastChange = now;
  }

  get profile(): ConcreteProfile {
    return LEVELS[this.level];
  }

  /** Registra el tiempo de un fotograma continuo (ms). Devuelve el nuevo perfil si cambia. */
  sample(frameMs: number, now: number): ConcreteProfile | null {
    if (!(frameMs > 0) || frameMs > 1000) return null; // pausa/pestaña oculta: no cuenta
    this.samples.push(frameMs);
    if (this.samples.length > 90) this.samples.shift();
    if (this.samples.length < 30) return null;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];

    if (median > 24) {
      this.fastSince = 0;
      this.slowSince ||= now;
      if (now - this.slowSince >= 1200 && now - this.lastChange >= 5000 && this.level > 0) {
        if (this.lastWasUp) {
          this.upFailures++;
          this.upBlockedUntil = now + (this.upFailures >= 2 ? Infinity : 60_000);
        }
        return this.move(-1, now);
      }
    } else if (median < 13) {
      this.slowSince = 0;
      this.fastSince ||= now;
      if (
        now - this.fastSince >= 8000 &&
        now - this.lastChange >= 15_000 &&
        now >= this.upBlockedUntil &&
        this.level < this.maxLevel
      ) {
        return this.move(+1, now);
      }
    } else {
      this.slowSince = 0;
      this.fastSince = 0;
      if (this.lastWasUp && now - this.lastChange > 30_000) this.lastWasUp = false;
    }
    return null;
  }

  private move(dir: 1 | -1, now: number): ConcreteProfile {
    this.level += dir;
    this.lastChange = now;
    this.lastWasUp = dir > 0;
    this.slowSince = 0;
    this.fastSince = 0;
    this.samples = [];
    return this.profile;
  }
}

/** Píxeles a renderizar: respeta el tope de DPR del perfil y un máximo absoluto de píxeles. */
export function computePixelRatio(args: {
  devicePixelRatio: number;
  dprMax: number;
  scale: number;
  cssWidth: number;
  cssHeight: number;
  maxPixels?: number;
}): number {
  const { devicePixelRatio, dprMax, scale, cssWidth, cssHeight } = args;
  const maxPixels = args.maxPixels ?? 8_300_000; // ~4K
  let pr = Math.min(devicePixelRatio, dprMax) * scale;
  const px = cssWidth * cssHeight * pr * pr;
  if (px > maxPixels) pr *= Math.sqrt(maxPixels / px);
  return Math.max(0.5, pr);
}
