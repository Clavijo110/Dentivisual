/** Numeración dental FDI/ISO 3950. Un «diente» es un componente del modelo al que se asignó un número FDI. */

export type ToothId = string;
export type Arch = 'upper' | 'lower';
export type ToothKind = 'incisor' | 'canine' | 'premolar' | 'molar';

const range = (a: number, b: number) => (a <= b ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : Array.from({ length: a - b + 1 }, (_, i) => a - i));

/** En el orden en que se ven de frente (derecha del paciente a la izquierda de la pantalla). */
export const PERMANENT_UPPER: ToothId[] = [...range(18, 11), ...range(21, 28)].map(String);
export const PERMANENT_LOWER: ToothId[] = [...range(48, 41), ...range(31, 38)].map(String);
export const DECIDUOUS_UPPER: ToothId[] = [...range(55, 51), ...range(61, 65)].map(String);
export const DECIDUOUS_LOWER: ToothId[] = [...range(85, 81), ...range(71, 75)].map(String);

const ALL = new Set([...PERMANENT_UPPER, ...PERMANENT_LOWER, ...DECIDUOUS_UPPER, ...DECIDUOUS_LOWER]);

export function isValidFdi(s: unknown): s is ToothId {
  return typeof s === 'string' && ALL.has(s);
}

export function toothArch(id: ToothId): Arch {
  return '1256'.includes(id[0]) ? 'upper' : 'lower';
}

export function toothKind(id: ToothId): ToothKind {
  const n = Number(id[1]);
  const deciduous = Number(id[0]) >= 5;
  if (n <= 2) return 'incisor';
  if (n === 3) return 'canine';
  if (deciduous) return 'molar';
  return n <= 5 ? 'premolar' : 'molar';
}

export function toothLabel(id: ToothId): string {
  const q = Number(id[0]);
  const side = q === 1 || q === 4 || q === 5 || q === 8 ? 'derecho' : 'izquierdo';
  const kind = { incisor: 'Incisivo', canine: 'Canino', premolar: 'Premolar', molar: 'Molar' }[toothKind(id)];
  return `${kind} ${side} ${toothArch(id) === 'upper' ? 'superior' : 'inferior'}`;
}

const FDI_NAME = /^(?:tooth|teeth|diente|pieza|t|d|#)?[\s_\-.]*(\d{2})(?:[\s_\-.].*)?$/i;
const SHORT_NAME = /^([UL])([RL])([1-8])$/i;

/**
 * Sugiere números FDI a partir de nombres de componente («11», «Tooth_21», «UR1»…).
 * Es solo una sugerencia: el usuario debe confirmarla; nunca se aplica en silencio.
 */
export function suggestTeethFromNames(nodes: Array<{ id: string; name: string }>): Record<string, ToothId> {
  const out: Record<string, ToothId> = {};
  const used = new Set<ToothId>();
  for (const n of nodes) {
    const name = n.name.trim();
    let tooth: string | null = null;
    const m = FDI_NAME.exec(name);
    if (m && isValidFdi(m[1])) tooth = m[1];
    else {
      const s = SHORT_NAME.exec(name);
      if (s) {
        const upper = s[1].toUpperCase() === 'U';
        const right = s[2].toUpperCase() === 'R';
        const quadrant = upper ? (right ? 1 : 2) : right ? 4 : 3;
        tooth = `${quadrant}${s[3]}`;
      }
    }
    if (tooth && isValidFdi(tooth) && !used.has(tooth)) {
      used.add(tooth);
      out[n.id] = tooth;
    }
  }
  // Una coincidencia aislada suele ser casualidad (p. ej. un grupo llamado «12»): se exigen al menos 4.
  return Object.keys(out).length >= 4 ? out : {};
}
