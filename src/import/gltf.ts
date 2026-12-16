import { Light, Camera, LoadingManager, Mesh, Object3D, type Material, type Texture } from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { ImportError } from './errors';
import type { ProviderMetadata } from '../core/types';
import { parseProviderMetadata } from '../core/orientation';
import type { ImportLimits } from './limits';

export interface GltfResult {
  root: Object3D;
  metadata: ProviderMetadata | null;
  warnings: string[];
}

interface JsonLike {
  buffers?: Array<{ uri?: string; byteLength?: number }>;
  accessors?: Array<{ count?: number }>;
  images?: Array<{ uri?: string }>;
  extensionsRequired?: string[];
  asset?: { extras?: Record<string, unknown> };
  extras?: Record<string, unknown>;
}

const SUPPORTED_EXT = new Set([
  'KHR_draco_mesh_compression',
  'EXT_meshopt_compression',
  'KHR_materials_unlit',
  'KHR_materials_emissive_strength',
  'KHR_materials_clearcoat',
  'KHR_materials_sheen',
  'KHR_materials_transmission',
  'KHR_materials_volume',
  'KHR_materials_ior',
  'KHR_materials_specular',
  'KHR_materials_iridescence',
  'KHR_materials_anisotropy',
  'KHR_materials_dispersion',
  'KHR_texture_transform',
  'KHR_mesh_quantization',
  'KHR_lights_punctual',
  'EXT_texture_webp',
  'EXT_texture_avif',
  'EXT_mesh_gpu_instancing',
]);

function extractJson(data: ArrayBuffer): JsonLike {
  const dv = new DataView(data);
  const head = new Uint8Array(data, 0, Math.min(4, data.byteLength));
  const isGlb = String.fromCharCode(...head) === 'glTF';
  try {
    if (isGlb) {
      const len = dv.getUint32(12, true);
      const type = dv.getUint32(16, true);
      if (type !== 0x4e4f534a) throw new Error('Primer chunk no es JSON');
      if (20 + len > data.byteLength) throw new Error('Chunk JSON truncado');
      return JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, len)));
    }
    return JSON.parse(new TextDecoder().decode(data));
  } catch (e) {
    throw new ImportError('CORRUPT', `El archivo glTF está dañado (${(e as Error).message}).`);
  }
}

const isInline = (uri: string) => uri.startsWith('data:');

/** Los recursos externos solo se aceptan si el usuario los entregó junto al modelo. */
export function checkExternalUris(json: JsonLike, available: Set<string>): { missing: string[]; remote: string[] } {
  const missing: string[] = [];
  const remote: string[] = [];
  for (const r of [...(json.buffers ?? []), ...(json.images ?? [])]) {
    const u = r.uri;
    if (!u || isInline(u)) continue;
    if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//')) remote.push(u);
    else if (!available.has(decodeURIComponent(u).split('/').pop()!.toLowerCase())) missing.push(u);
  }
  return { missing, remote };
}

let sharedDraco: DRACOLoader | null = null;
function draco(): DRACOLoader {
  if (!sharedDraco) {
    sharedDraco = new DRACOLoader();
    sharedDraco.setDecoderPath(`${import.meta.env.BASE_URL}draco/`);
    sharedDraco.setDecoderConfig({ type: 'js' });
  }
  return sharedDraco;
}

export async function loadGltf(
  data: ArrayBuffer,
  resources: Map<string, File>,
  limits: ImportLimits,
  signal?: AbortSignal,
): Promise<GltfResult> {
  const json = extractJson(data);
  const warnings: string[] = [];

  const unsupported = (json.extensionsRequired ?? []).filter((e) => !SUPPORTED_EXT.has(e));
  if (unsupported.length) {
    throw new ImportError(
      'UNSUPPORTED_FEATURE',
      `Usa extensiones glTF no compatibles: ${unsupported.join(', ')}.`,
      'Reexporta sin esas extensiones (por ejemplo, sin KTX2/Basis).',
    );
  }
  if ((json.extensionsRequired ?? []).includes('KHR_lights_punctual')) warnings.push('Las luces del archivo se ignoran.');

  const declared = (json.buffers ?? []).reduce((s, b) => s + (Number(b.byteLength) || 0), 0);
  if (declared > limits.maxFileBytes) {
    throw new ImportError('FILE_TOO_LARGE', 'Los datos del glTF superan el tamaño máximo permitido.');
  }
  if ((json.accessors ?? []).some((a) => (Number(a.count) || 0) > limits.maxTriangles * 3)) {
    throw new ImportError('TOO_COMPLEX', 'El glTF declara más elementos de los permitidos.', 'Simplifica el modelo antes de importarlo.');
  }
  let extra = 0;
  for (const f of resources.values()) extra += f.size;
  if (extra > limits.maxFileBytes) throw new ImportError('FILE_TOO_LARGE', 'Los archivos asociados superan el tamaño máximo permitido.');

  const available = new Set([...resources.keys()].map((k) => k.toLowerCase()));
  const { missing, remote } = checkExternalUris(json, available);
  if (remote.length) {
    throw new ImportError(
      'EXTERNAL_RESOURCES',
      'El modelo intenta cargar recursos desde direcciones externas, lo que se bloquea por privacidad y seguridad.',
      'Exporta un GLB autocontenido o arrastra también los archivos .bin y de textura.',
    );
  }
  if (missing.length) {
    throw new ImportError(
      'MISSING_RESOURCES',
      `Faltan archivos asociados: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}.`,
      'Arrastra el .gltf junto con sus .bin y texturas, o usa un GLB.',
    );
  }

  const objectUrls: string[] = [];
  const manager = new LoadingManager();
  manager.setURLModifier((url) => {
    if (url.startsWith('data:') || url.startsWith('blob:')) return url;
    const file = resources.get(decodeURIComponent(url).split('/').pop()!.toLowerCase());
    if (!file) throw new ImportError('EXTERNAL_RESOURCES', 'Se intentó cargar un recurso no incluido.');
    const u = URL.createObjectURL(file);
    objectUrls.push(u);
    return u;
  });

  const loader = new GLTFLoader(manager);
  loader.setDRACOLoader(draco());
  loader.setMeshoptDecoder(MeshoptDecoder);

  try {
    const gltf = await new Promise<GLTF>((resolve, reject) => {
      const onAbort = () => reject(new ImportError('CANCELLED', 'La carga se canceló.'));
      if (signal?.aborted) return onAbort();
      signal?.addEventListener('abort', onAbort, { once: true });
      loader.parse(
        data,
        '',
        (g) => {
          signal?.removeEventListener('abort', onAbort);
          resolve(g);
        },
        (e) => {
          signal?.removeEventListener('abort', onAbort);
          reject(e instanceof ImportError ? e : new ImportError('CORRUPT', `No se pudo interpretar el glTF: ${(e as unknown as { message?: string })?.message ?? String(e)}`));
        },
      );
    });

    const root = gltf.scene;
    const strip: Object3D[] = [];
    let skinned = false;
    let texOver = false;
    root.traverse((o) => {
      if ((o as Light).isLight || (o as Camera).isCamera) strip.push(o);
      else if ((o as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh) skinned = true;
      else if ((o as unknown as { isPoints?: boolean }).isPoints || (o as unknown as { isLine?: boolean }).isLine) strip.push(o);
      if ((o as Mesh).isMesh) {
        const m = o as Mesh;
        const g = m.geometry;
        if (!g.getAttribute('normal')) g.computeVertexNormals();
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          for (const v of Object.values(mat as Material)) {
            const t = v as Texture;
            if (t && t.isTexture) {
              const im = t.image as { width?: number; height?: number } | undefined;
              if (im && ((im.width ?? 0) > limits.maxTextureDim || (im.height ?? 0) > limits.maxTextureDim)) texOver = true;
              t.anisotropy = 4;
            }
          }
        }
      }
    });
    for (const o of strip) o.removeFromParent();
    if (strip.length) warnings.push('Se omitieron luces, cámaras, líneas o puntos del archivo.');
    if (skinned) warnings.push('Las animaciones y esqueletos se ignoran (modelo estático).');
    if (texOver) warnings.push(`Hay texturas mayores de ${limits.maxTextureDim}px; pueden consumir mucha memoria de GPU.`);

    const raw = (gltf.userData as Record<string, unknown> | undefined)?.dentivisual ?? (root.userData as Record<string, unknown>)?.dentivisual ?? json.asset?.extras?.dentivisual ?? json.extras?.dentivisual;
    return { root, metadata: parseProviderMetadata(raw), warnings };
  } finally {
    for (const u of objectUrls) URL.revokeObjectURL(u);
  }
}
