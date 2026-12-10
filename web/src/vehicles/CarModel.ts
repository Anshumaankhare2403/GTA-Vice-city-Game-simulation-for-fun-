import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface CarDimensions {
  width: number;
  height: number;
  length: number;
}

export interface CarModelOptions {
  url: string;
  targetLength?: number;
  facingRotationY?: number;
  paintColor?: number;
  chassisOffsetY?: number;
  sharedAssets?: boolean;
  castShadow?: boolean;
}

interface CachedCarTemplate {
  orientGroup: THREE.Group;
  dimensions: CarDimensions;
  normalizedScale: number;
  totalTriangles: number;
}

interface CarMergeBucket {
  material: THREE.Material;
  geometries: THREE.BufferGeometry[];
}

const templateCache = new Map<string, Promise<CachedCarTemplate>>();

let sharedDracoLoader: DRACOLoader | null = null;
function getSharedDracoLoader(): DRACOLoader {
  if (!sharedDracoLoader) {
    sharedDracoLoader = new DRACOLoader();
    sharedDracoLoader.setDecoderPath('/draco/');
    sharedDracoLoader.preload();
  }
  return sharedDracoLoader;
}

function bakeAndMergeCarScene(orientGroup: THREE.Group): {
  mergedRoot: THREE.Group;
  totalTriangles: number;
} {
  const mergedRoot = new THREE.Group();
  const buckets = new Map<string, CarMergeBucket>();
  const sourceGeosToDispose = new Set<THREE.BufferGeometry>();
  const keptGeos = new Set<THREE.BufferGeometry>();
  let totalTriangles = 0;

  orientGroup.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const posAttr = mesh.geometry.getAttribute('position');
    if (!posAttr) return;

    const idxAttr = mesh.geometry.getIndex();
    totalTriangles += idxAttr ? idxAttr.count / 3 : posAttr.count / 3;

    const mat = Array.isArray(mesh.material) ? null : mesh.material;
    const hasPos = Boolean(posAttr);
    const hasUV = Boolean(mesh.geometry.getAttribute('uv'));

    if (mat && mesh.geometry.groups.length <= 1 && hasPos) {
      const nonIndexed = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      if (!nonIndexed.getAttribute('normal')) {
        nonIndexed.computeVertexNormals();
      }
      for (const attrName of Object.keys(nonIndexed.attributes)) {
        if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
          nonIndexed.deleteAttribute(attrName);
        }
      }
      nonIndexed.applyMatrix4(mesh.matrixWorld);

      const key = `${mat.uuid}|${hasUV ? 1 : 0}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { material: mat, geometries: [] };
        buckets.set(key, bucket);
      }
      bucket.geometries.push(nonIndexed);
      sourceGeosToDispose.add(mesh.geometry);
    } else {
      const clonedGeo = mesh.geometry.clone();
      clonedGeo.applyMatrix4(mesh.matrixWorld);
      const standalone = new THREE.Mesh(clonedGeo, mesh.material);
      mergedRoot.add(standalone);
      keptGeos.add(clonedGeo);
      sourceGeosToDispose.add(mesh.geometry);
    }
  });

  for (const srcGeo of sourceGeosToDispose) {
    if (!keptGeos.has(srcGeo)) {
      srcGeo.dispose();
    }
  }

  for (const bucket of buckets.values()) {
    const merged =
      bucket.geometries.length === 1
        ? bucket.geometries[0]!
        : mergeGeometries(bucket.geometries, false);

    if (bucket.geometries.length > 1) {
      for (const g of bucket.geometries) g.dispose();
    }
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mergedMesh = new THREE.Mesh(merged, bucket.material);
    mergedRoot.add(mergedMesh);
  }

  return { mergedRoot, totalTriangles };
}

async function getOrLoadTemplate(
  url: string,
  targetLength: number,
  facingRotationY: number
): Promise<CachedCarTemplate> {
  const key = `${url}|${targetLength}|${facingRotationY}`;
  const existing = templateCache.get(key);
  if (existing) {
    return existing;
  }

  const promise = (async () => {
    const gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(getSharedDracoLoader());

    const gltf = await gltfLoader.loadAsync(url);
    const carScene = gltf.scene;

    const orientGroup = new THREE.Group();
    carScene.rotation.y = facingRotationY;
    orientGroup.add(carScene);
    orientGroup.updateMatrixWorld(true);

    const rawBox = new THREE.Box3().setFromObject(orientGroup);
    const rawSize = new THREE.Vector3();
    rawBox.getSize(rawSize);

    const uniformScale = targetLength / Math.max(0.001, rawSize.z);
    orientGroup.scale.setScalar(uniformScale);
    orientGroup.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3().setFromObject(orientGroup);
    const scaledSize = new THREE.Vector3();
    const scaledCenter = new THREE.Vector3();
    scaledBox.getSize(scaledSize);
    scaledBox.getCenter(scaledCenter);

    orientGroup.position.set(-scaledCenter.x, -scaledBox.min.y, -scaledCenter.z);
    orientGroup.updateMatrixWorld(true);

    // Batch sub-meshes by material so a 140-part GLB renders in ~15 draw calls.
    const { mergedRoot, totalTriangles } = bakeAndMergeCarScene(orientGroup);

    return {
      orientGroup: mergedRoot,
      dimensions: {
        width: scaledSize.x,
        height: scaledSize.y,
        length: scaledSize.z,
      },
      normalizedScale: uniformScale,
      totalTriangles,
    };
  })();

  templateCache.set(key, promise);
  return promise;
}

/**
 * Simple 3D GLB car model loader supporting Draco compression, automatic scale
 * normalization to `targetLength`, XZ centering, Y = 0 tire grounding, per-material
 * geometry batching, and cached template cloning for ambient traffic cars.
 */
export class CarModel {
  public readonly root = new THREE.Group();
  public readonly dimensions: CarDimensions;
  public readonly normalizedScale: number;

  private readonly sharedAssets: boolean;
  private readonly bodyMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly brakeLightMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly headlightMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly geometries = new Set<THREE.BufferGeometry>();
  private readonly materials = new Set<THREE.Material>();
  private readonly textures = new Set<THREE.Texture>();

  private constructor(
    chassisOffsetY: number,
    dimensions: CarDimensions,
    normalizedScale: number,
    sharedAssets: boolean
  ) {
    this.dimensions = dimensions;
    this.normalizedScale = normalizedScale;
    this.sharedAssets = sharedAssets;
    this.root.name = 'car_model_root';
    this.root.position.y = chassisOffsetY;
  }

  public static async load(options: CarModelOptions): Promise<CarModel> {
    const targetLength = options.targetLength ?? 4.5;
    const facingRotationY = options.facingRotationY ?? 0;
    const chassisOffsetY = options.chassisOffsetY ?? -0.46;
    const sharedAssets = options.sharedAssets ?? false;

    const template = await getOrLoadTemplate(options.url, targetLength, facingRotationY);
    // Avoid double-transforming 350k+ tri showcase cars in the shadow map pass.
    const effectiveCastShadow =
      (options.castShadow ?? !sharedAssets) && template.totalTriangles <= 80_000;

    const orientGroup = template.orientGroup.clone(true);

    const instance = new CarModel(
      chassisOffsetY,
      { ...template.dimensions },
      template.normalizedScale,
      sharedAssets
    );

    instance.setupMaterialsAndShadows(
      orientGroup,
      options.paintColor,
      effectiveCastShadow,
      sharedAssets
    );
    instance.root.add(orientGroup);
    return instance;
  }

  public setPaintColor(colorHex: number): void {
    for (const mat of this.bodyMaterials) {
      mat.color.setHex(colorHex);
    }
  }

  public setBraking(braking: boolean): void {
    for (const mat of this.brakeLightMaterials) {
      mat.emissive.setHex(0xff1122);
      mat.emissiveIntensity = braking ? 3.2 : 0.7;
    }
  }

  public setHeadlights(enabled: boolean): void {
    for (const mat of this.headlightMaterials) {
      mat.emissive.setHex(0xfff4d6);
      mat.emissiveIntensity = enabled ? 2.2 : 0.2;
    }
  }

  public dispose(): void {
    if (!this.sharedAssets) {
      for (const g of this.geometries) g.dispose();
      for (const t of this.textures) t.dispose();
    }
    for (const m of this.materials) m.dispose();

    this.geometries.clear();
    this.materials.clear();
    this.textures.clear();
    this.bodyMaterials.length = 0;
    this.brakeLightMaterials.length = 0;
    this.headlightMaterials.length = 0;
  }

  private setupMaterialsAndShadows(
    carScene: THREE.Object3D,
    paintColor: number | undefined,
    castShadow: boolean,
    sharedAssets: boolean
  ): void {
    const clonedBodyMatCache = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    const clonedLightMatCache = new Map<THREE.Material, THREE.MeshStandardMaterial>();

    const cloneMatForInstance = (
      mat: THREE.MeshStandardMaterial,
      cache: Map<THREE.Material, THREE.MeshStandardMaterial>
    ): THREE.MeshStandardMaterial => {
      let cloned = cache.get(mat);
      if (!cloned) {
        cloned = mat.clone();
        cache.set(mat, cloned);
      }
      return cloned;
    };

    carScene.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      mesh.frustumCulled = true;
      if (!sharedAssets) {
        this.geometries.add(mesh.geometry);
      }

      const rawMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats: THREE.Material[] = [];

      for (let i = 0; i < rawMats.length; i++) {
        const rawMat = rawMats[i];
        if (!rawMat) continue;

        let activeMat: THREE.Material = rawMat;

        if (rawMat instanceof THREE.MeshStandardMaterial) {
          const matName = rawMat.name || '';
          if (paintColor !== undefined && matName === 'Body_Color') {
            const mat = cloneMatForInstance(rawMat, clonedBodyMatCache);
            mat.color.setHex(paintColor);
            mat.metalness = 0.55;
            mat.roughness = 0.18;
            mat.needsUpdate = true;
            this.bodyMaterials.push(mat);
            this.materials.add(mat);
            activeMat = mat;
          } else if (matName === 'Taillight_Glass') {
            const mat = cloneMatForInstance(rawMat, clonedLightMatCache);
            mat.emissive.setHex(0xff1122);
            mat.emissiveIntensity = 0.7;
            mat.needsUpdate = true;
            this.brakeLightMaterials.push(mat);
            this.materials.add(mat);
            activeMat = mat;
          } else if (matName === 'Projector_Glass') {
            const mat = cloneMatForInstance(rawMat, clonedLightMatCache);
            mat.emissive.setHex(0xfff4d6);
            mat.emissiveIntensity = 1.6;
            mat.needsUpdate = true;
            this.headlightMaterials.push(mat);
            this.materials.add(mat);
            activeMat = mat;
          } else if (!sharedAssets) {
            const mat = rawMat.clone();
            if (matName === 'Glass_Gray') {
              mat.transparent = true;
              mat.opacity = 0.45;
              mat.metalness = 0.25;
              mat.roughness = 0.08;
            } else if (/tire|rubber/i.test(matName)) {
              mat.metalness = 0.05;
              mat.roughness = 0.85;
            } else if (mat.metalness > 0.9 && !/chrome|metal|rim/i.test(matName)) {
              mat.metalness = 0.22;
            }
            if (mat.map) {
              mat.map.colorSpace = THREE.SRGBColorSpace;
              this.textures.add(mat.map);
            }
            mat.needsUpdate = true;
            this.materials.add(mat);
            activeMat = mat;
          } else {
            if (matName === 'Glass_Gray') {
              rawMat.transparent = true;
              rawMat.opacity = 0.45;
              rawMat.metalness = 0.25;
              rawMat.roughness = 0.08;
            } else if (/tire|rubber/i.test(matName)) {
              rawMat.metalness = 0.05;
              rawMat.roughness = 0.85;
            } else if (rawMat.metalness > 0.9 && !/chrome|metal|rim/i.test(matName)) {
              rawMat.metalness = 0.22;
            }
            if (rawMat.map) {
              rawMat.map.colorSpace = THREE.SRGBColorSpace;
            }
          }
        }

        nextMats.push(activeMat);
      }

      if (Array.isArray(mesh.material)) {
        mesh.material = nextMats;
      } else if (nextMats[0]) {
        mesh.material = nextMats[0];
      }
    });
  }
}
