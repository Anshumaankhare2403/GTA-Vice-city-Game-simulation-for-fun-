import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CollisionGroup } from '../physics/Collision';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

/**
 * Calibrated from Vice City hotel doorways (HOT_DOORS = 0.04 -> 2.88m),
 * storefront heights (0.045 -> 3.24m), and 2-lane road widths (~11m)
 * so 1.75m characters and 3.98m sports cars match the city proportions.
 */
export const VC_MAP_SCALE = 72.0;

export const VC_MAP_CHUNKS = [
  'bolum1.glb',
  'bolum2.glb',
  'bolum3.glb',
  'bolum5.glb',
  'bolum6.glb',
  'bolum4.glb',
] as const;

// Ocean Drive road center (1ROAD_SUB8 27) scaled by VC_MAP_SCALE.
export const VC_MAP_SPAWN_XZ = { x: -422.8, z: 857.3 };

/**
 * Classifies Vice City map surfaces that represent sidewalks, footpaths, boardwalks,
 * and pedestrian walkways so NPC pedestrians can stick strictly to footpaths.
 */
export function isVcMapFootpathSurface(matName: string, nodeName: string): boolean {
  const upperMat = matName.toUpperCase();
  if (
    !upperMat ||
    upperMat.includes('GRASS') ||
    upperMat.includes('WATER') ||
    upperMat.includes('WALL') ||
    upperMat.includes('ROOF')
  ) {
    return false;
  }
  if (/PAVE|SIDEWALK|WALKWAY|KBPATH|CONCPATH|ARUFPATH|BOARDWALK/.test(upperMat)) {
    return true;
  }
  const upperNode = nodeName.toUpperCase();
  return (
    (upperNode.startsWith('1ROAD') || upperNode.startsWith('1GRASS')) &&
    /TILESTONE|SLAB/.test(upperMat)
  );
}

/**
 * Classifies Vice City map surfaces that represent drivable asphalt streets,
 * intersections, and bridges so automatic traffic stays strictly on roadways.
 */
export function isVcMapRoadSurface(matName: string, nodeName: string): boolean {
  const upperMat = matName.toUpperCase();
  if (
    !upperMat ||
    isVcMapFootpathSurface(matName, nodeName) ||
    /GRASS|SAND|WATER|WALL|ROOF|CARPARK/.test(upperMat)
  ) {
    return false;
  }
  return /ROAD2|ROAD1256|_ROAD|TAR_|BRIDGETOP|JUNCT|CROSS|WHITEROADLINE|CARDIVIDE/.test(
    upperMat
  );
}

const TILE_SIZE = 300;

export interface VcMapStatus {
  loadedChunks: number;
  totalChunks: number;
  currentChunkName: string;
  totalTriangles: number;
  isComplete: boolean;
}

interface MergeBucket {
  material: THREE.Material;
  geometries: THREE.BufferGeometry[];
  castShadow: boolean;
  receiveShadow: boolean;
}

/**
 * Progressively loads and optimizes the 6-part GTA Vice City GLB map (/VcMap/bolum1..6.glb),
 * batches static meshes per 220m spatial tile & material to slash draw calls,
 * normalizes glTF PBR factors, and builds merged Rapier static Trimesh colliders.
 */
export class VcMapLoader {
  public readonly group = new THREE.Group();

  private readonly loader = new GLTFLoader();
  private readonly loadedRoots: THREE.Object3D[] = [];
  private readonly loadedGeometries = new Set<THREE.BufferGeometry>();
  private readonly loadedMaterials = new Set<THREE.Material>();
  private readonly loadedTextures = new Set<THREE.Texture>();
  private readonly canonicalMats = new Map<string, THREE.Material>();

  private loadedCount = 0;
  private totalTriangles = 0;
  private currentChunkName = 'bolum1.glb';
  private disposed = false;

  public async loadInitial(
    physics: PhysicsWorld,
    onProgress?: (percent: number, label: string) => void
  ): Promise<void> {
    // World-wide safety seabed floor so the player never falls into void.
    physics.createStaticBox({
      position: { x: -800, y: -5.0, z: 0 },
      halfExtents: { x: 5500, y: 0.5, z: 5500 },
      friction: 0.9,
      restitution: 0,
    });

    const firstChunk = VC_MAP_CHUNKS[0];
    this.currentChunkName = firstChunk;

    const gltf = await this.loadGlbWithProgress(`/VcMap/${firstChunk}`, (ratio) => {
      onProgress?.(ratio, `Loading Vice City Map (${firstChunk})...`);
    });

    if (this.disposed) return;
    await this.mountChunk(gltf, physics, firstChunk, false);
  }

  public async streamRemaining(
    physics: PhysicsWorld,
    onChunkLoaded?: (status: VcMapStatus) => void
  ): Promise<void> {
    for (let i = 1; i < VC_MAP_CHUNKS.length; i++) {
      if (this.disposed) return;
      const chunkName = VC_MAP_CHUNKS[i]!;
      this.currentChunkName = chunkName;

      try {
        const gltf = await this.loadGlbWithProgress(`/VcMap/${chunkName}`);
        if (this.disposed) return;

        await this.yieldFrame(45);
        if (this.disposed) return;

        await this.mountChunk(gltf, physics, chunkName, true);
        onChunkLoaded?.(this.getStatus());
      } catch (err) {
        console.warn(`[VcMapLoader] Failed to stream ${chunkName}:`, err);
      }

      await this.yieldFrame(60);
    }
  }

  public getStatus(): VcMapStatus {
    return {
      loadedChunks: this.loadedCount,
      totalChunks: VC_MAP_CHUNKS.length,
      currentChunkName: this.currentChunkName,
      totalTriangles: this.totalTriangles,
      isComplete: this.loadedCount >= VC_MAP_CHUNKS.length,
    };
  }

  public dispose(): void {
    this.disposed = true;
    for (const root of this.loadedRoots) {
      this.group.remove(root);
    }
    this.loadedRoots.length = 0;

    for (const geo of this.loadedGeometries) geo.dispose();
    for (const mat of this.loadedMaterials) mat.dispose();
    for (const tex of this.loadedTextures) tex.dispose();

    this.loadedGeometries.clear();
    this.loadedMaterials.clear();
    this.loadedTextures.clear();
    this.canonicalMats.clear();
  }

  private loadGlbWithProgress(url: string, onRatio?: (ratio: number) => void): Promise<GLTF> {
    return new Promise<GLTF>((resolve, reject) => {
      this.loader.load(
        url,
        (gltf) => resolve(gltf),
        (event) => {
          if (event.lengthComputable && event.total > 0) {
            onRatio?.(Math.min(1, event.loaded / event.total));
          }
        },
        (error) => reject(error)
      );
    });
  }

  private async mountChunk(
    gltf: GLTF,
    physics: PhysicsWorld,
    chunkName: string,
    yieldBetweenSteps: boolean
  ): Promise<void> {
    const rawRoot = gltf.scene;
    rawRoot.scale.setScalar(VC_MAP_SCALE);
    rawRoot.updateMatrixWorld(true);

    const chunkGroup = new THREE.Group();
    chunkGroup.name = `vcmap_${chunkName}`;

    const vertexChunks: number[] = [];
    const indexChunks: number[] = [];
    let vertexOffset = 0;

    const footVertexChunks: number[] = [];
    const footIndexChunks: number[] = [];
    let footVertexOffset = 0;

    const roadVertexChunks: number[] = [];
    const roadIndexChunks: number[] = [];
    let roadVertexOffset = 0;

    const vScratch = new THREE.Vector3();
    const boxScratch = new THREE.Box3();
    const centerScratch = new THREE.Vector3();
    const mergeBuckets = new Map<string, MergeBucket>();
    const unmergedMeshes: THREE.Mesh[] = [];
    const mergedSourceGeos = new Set<THREE.BufferGeometry>();
    const keptUnmergedGeos = new Set<THREE.BufferGeometry>();

    rawRoot.traverse((obj) => {
      const name = obj.name || '';

      if (
        name.startsWith('AC_PIT') ||
        name === 'GameObject' ||
        name.startsWith('Spawnable') ||
        name.startsWith('Directional') ||
        (obj as THREE.Light).isLight
      ) {
        return;
      }

      if (!(obj as THREE.Mesh).isMesh) {
        return;
      }

      const mesh = obj as THREE.Mesh;
      const isGroundOrRoad = name.startsWith('1ROAD') || name.startsWith('1GRASS');
      const isVegetation =
        name.includes('veg_') ||
        name.includes('palm') ||
        name.includes('tree') ||
        name.includes('bush') ||
        name.includes('plants');

      const mat = this.normalizeAndDedupeMaterial(mesh, isVegetation);
      const matName = this.getPrimaryMaterialName(mesh);
      const isWater = matName.includes('WATER');

      // Accumulate collidable world-space triangles for Rapier Trimesh,
      // separating footpaths and drivable roads so NPCs and traffic stay on their lanes.
      if (!isVegetation && !isWater) {
        if (isVcMapFootpathSurface(matName, name)) {
          footVertexOffset = this.appendMeshTriangles(
            mesh,
            footVertexChunks,
            footIndexChunks,
            footVertexOffset,
            vScratch
          );
        } else if (isVcMapRoadSurface(matName, name)) {
          roadVertexOffset = this.appendMeshTriangles(
            mesh,
            roadVertexChunks,
            roadIndexChunks,
            roadVertexOffset,
            vScratch
          );
        } else {
          vertexOffset = this.appendMeshTriangles(
            mesh,
            vertexChunks,
            indexChunks,
            vertexOffset,
            vScratch
          );
        }
      }

      const posAttr = mesh.geometry.getAttribute('position');
      if (posAttr) {
        const idxAttr = mesh.geometry.getIndex();
        this.totalTriangles += idxAttr ? idxAttr.count / 3 : posAttr.count / 3;
      }

      // Compute world-space tile for spatial merging + frustum culling.
      mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox) {
        boxScratch.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
        boxScratch.getCenter(centerScratch);
      } else {
        centerScratch.setFromMatrixPosition(mesh.matrixWorld);
      }

      const cellX = Math.floor(centerScratch.x / TILE_SIZE);
      const cellZ = Math.floor(centerScratch.z / TILE_SIZE);
      const height = boxScratch.max.y - boxScratch.min.y;
      const castShadow = !isGroundOrRoad && !isVegetation && height > 14.0;
      const receiveShadow = isGroundOrRoad || name.startsWith('1WALL');

      const canMerge =
        mat !== null &&
        mesh.geometry.groups.length <= 1 &&
        Boolean(mesh.geometry.getAttribute('position')) &&
        Boolean(mesh.geometry.getAttribute('normal')) &&
        Boolean(mesh.geometry.getAttribute('uv'));

      if (canMerge && mat) {
        const baked = this.bakeWorldGeometry(mesh.geometry, mesh.matrixWorld);
        const key = `${cellX}_${cellZ}_${mat.uuid}`;
        let bucket = mergeBuckets.get(key);
        if (!bucket) {
          bucket = { material: mat, geometries: [], castShadow, receiveShadow };
          mergeBuckets.set(key, bucket);
        } else {
          bucket.castShadow = bucket.castShadow || castShadow;
          bucket.receiveShadow = bucket.receiveShadow || receiveShadow;
        }
        bucket.geometries.push(baked);
        mergedSourceGeos.add(mesh.geometry);
      } else {
        mesh.applyMatrix4(mesh.matrixWorld);
        mesh.position.setFromMatrixPosition(mesh.matrix);
        mesh.quaternion.setFromRotationMatrix(mesh.matrix);
        mesh.scale.setFromMatrixScale(mesh.matrix);
        mesh.updateMatrix();
        mesh.matrixAutoUpdate = false;
        mesh.frustumCulled = true;
        mesh.castShadow = castShadow;
        mesh.receiveShadow = receiveShadow;
        this.loadedGeometries.add(mesh.geometry);
        keptUnmergedGeos.add(mesh.geometry);
        unmergedMeshes.push(mesh);
      }
    });

    for (const srcGeo of mergedSourceGeos) {
      if (!keptUnmergedGeos.has(srcGeo)) {
        srcGeo.dispose();
      }
    }

    // Build merged spatial-tile meshes to cut draw calls dramatically.
    for (const bucket of mergeBuckets.values()) {
      const merged =
        bucket.geometries.length === 1
          ? bucket.geometries[0]!
          : mergeGeometries(bucket.geometries, false);

      if (bucket.geometries.length > 1) {
        for (const g of bucket.geometries) g.dispose();
      }

      if (!merged) continue;
      merged.computeBoundingSphere();
      this.loadedGeometries.add(merged);

      const mergedMesh = new THREE.Mesh(merged, bucket.material);
      mergedMesh.frustumCulled = true;
      mergedMesh.matrixAutoUpdate = false;
      mergedMesh.castShadow = bucket.castShadow;
      mergedMesh.receiveShadow = bucket.receiveShadow;
      chunkGroup.add(mergedMesh);
    }

    for (const m of unmergedMeshes) {
      chunkGroup.add(m);
    }

    if (yieldBetweenSteps) {
      await this.yieldFrame(24);
      if (this.disposed) return;
    }

    if (vertexChunks.length > 0 && indexChunks.length > 0) {
      physics.createStaticTrimesh(
        new Float32Array(vertexChunks),
        new Uint32Array(indexChunks),
        CollisionGroup.WORLD
      );
    }

    if (yieldBetweenSteps) {
      await this.yieldFrame(24);
      if (this.disposed) return;
    }

    if (footVertexChunks.length > 0 && footIndexChunks.length > 0) {
      physics.createStaticTrimesh(
        new Float32Array(footVertexChunks),
        new Uint32Array(footIndexChunks),
        CollisionGroup.WORLD | CollisionGroup.FOOTPATH
      );
    }

    if (roadVertexChunks.length > 0 && roadIndexChunks.length > 0) {
      physics.createStaticTrimesh(
        new Float32Array(roadVertexChunks),
        new Uint32Array(roadIndexChunks),
        CollisionGroup.WORLD | CollisionGroup.ROAD
      );
    }

    this.group.add(chunkGroup);
    this.loadedRoots.push(chunkGroup);
    this.loadedCount += 1;
  }

  private bakeWorldGeometry(
    source: THREE.BufferGeometry,
    worldMatrix: THREE.Matrix4
  ): THREE.BufferGeometry {
    const nonIndexed = source.index ? source.toNonIndexed() : source.clone();
    // Strip extra attributes (tangent, color, uv1) so mergeGeometries never mismatches.
    for (const attrName of Object.keys(nonIndexed.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
        nonIndexed.deleteAttribute(attrName);
      }
    }
    nonIndexed.applyMatrix4(worldMatrix);
    return nonIndexed;
  }

  private normalizeAndDedupeMaterial(
    mesh: THREE.Mesh,
    isVegetation: boolean
  ): THREE.Material | null {
    if (Array.isArray(mesh.material)) {
      for (const m of mesh.material) {
        if (m) this.loadedMaterials.add(m);
      }
      return null;
    }

    const rawMat = mesh.material;
    if (!rawMat) return null;

    const rawName = rawMat.name || '';
    const matKey = rawName ? `${rawName}_${isVegetation ? 1 : 0}` : '';
    if (matKey) {
      const existing = this.canonicalMats.get(matKey);
      if (existing) {
        if (rawMat instanceof THREE.MeshStandardMaterial && rawMat.map && !this.loadedTextures.has(rawMat.map)) {
          rawMat.map.dispose();
        }
        rawMat.dispose();
        mesh.material = existing;
        return existing;
      }
    }

    let finalMat: THREE.Material = rawMat;

    if (rawMat instanceof THREE.MeshStandardMaterial) {
      const upper = rawName.toUpperCase();
      const isWater = upper.includes('WATER');
      const isMetalOrGlass =
        upper.includes('GLASS') || upper.includes('CHROME') || upper.includes('WINDOW');
      const isAlphaFoliage =
        isVegetation || upper.includes('ALFA') || upper.includes('FENCE');

      if (rawMat.map) {
        rawMat.map.colorSpace = THREE.SRGBColorSpace;
        rawMat.map.anisotropy = 2;
        this.loadedTextures.add(rawMat.map);
      }

      if (isMetalOrGlass || isWater) {
        if (isMetalOrGlass) {
          rawMat.metalness = 0.45;
          rawMat.roughness = 0.22;
        } else {
          rawMat.metalness = 0.25;
          rawMat.roughness = 0.14;
          rawMat.transparent = true;
          rawMat.opacity = 0.82;
        }
        if (isAlphaFoliage) {
          rawMat.alphaTest = 0.38;
          rawMat.side = THREE.DoubleSide;
          rawMat.transparent = false;
        }
        rawMat.needsUpdate = true;
      } else {
        // Matte city surfaces render identically with 5x lighter MeshLambertMaterial.
        const lambert = new THREE.MeshLambertMaterial({
          name: rawName,
          color: rawMat.color,
          map: rawMat.map,
          emissive: rawMat.emissive,
          emissiveIntensity: rawMat.emissiveIntensity,
          emissiveMap: rawMat.emissiveMap,
          transparent: isAlphaFoliage ? false : rawMat.transparent,
          opacity: rawMat.opacity,
          alphaTest: isAlphaFoliage ? 0.38 : rawMat.alphaTest,
          side: isAlphaFoliage ? THREE.DoubleSide : rawMat.side,
        });
        rawMat.dispose();
        finalMat = lambert;
      }
    }

    mesh.material = finalMat;
    this.loadedMaterials.add(finalMat);
    if (matKey) {
      this.canonicalMats.set(matKey, finalMat);
    }
    return finalMat;
  }

  private getPrimaryMaterialName(mesh: THREE.Mesh): string {
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    return (mat?.name || '').toUpperCase();
  }

  private appendMeshTriangles(
    mesh: THREE.Mesh,
    outVerts: number[],
    outIndices: number[],
    vertexOffset: number,
    vScratch: THREE.Vector3
  ): number {
    const posAttr = mesh.geometry.getAttribute('position');
    if (!posAttr) return vertexOffset;

    const matrix = mesh.matrixWorld;
    const count = posAttr.count;

    for (let i = 0; i < count; i++) {
      vScratch.fromBufferAttribute(posAttr, i).applyMatrix4(matrix);
      outVerts.push(vScratch.x, vScratch.y, vScratch.z);
    }

    const indexAttr = mesh.geometry.getIndex();
    if (indexAttr) {
      const idxCount = indexAttr.count;
      for (let i = 0; i < idxCount; i++) {
        outIndices.push(vertexOffset + indexAttr.getX(i));
      }
    } else {
      for (let i = 0; i + 2 < count; i += 3) {
        outIndices.push(vertexOffset + i, vertexOffset + i + 1, vertexOffset + i + 2);
      }
    }

    return vertexOffset + count;
  }

  private yieldFrame(ms = 40): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
