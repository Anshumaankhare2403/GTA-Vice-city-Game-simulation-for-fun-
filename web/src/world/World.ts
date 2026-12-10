import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { City } from './City';
import { Lighting } from './Lighting';
import { VC_MAP_SPAWN_XZ, VcMapLoader, type VcMapStatus } from './VcMapLoader';
import { WORLD_CONFIG } from './WorldConfig';

export type WorldMode = 'vcmap' | 'procedural';

/**
 * Coordinates the Three.js scene, atmospheric lighting, and either the real
 * VcMap GLB chunks (/VcMap/bolum1..6.glb) or the procedural 3-district City.
 */
export class World {
  public readonly scene: THREE.Scene;
  public readonly lighting: Lighting;
  public readonly mode: WorldMode;

  private readonly city: City | null = null;
  private readonly vcMap: VcMapLoader | null = null;
  private spawnPosition: { x: number; y: number; z: number } = { ...WORLD_CONFIG.playerSpawn };

  constructor(physics: PhysicsWorld, mode: WorldMode = 'vcmap') {
    this.mode = mode;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x2a143e);
    this.lighting = new Lighting(this.scene);

    if (mode === 'vcmap') {
      this.vcMap = new VcMapLoader();
      this.scene.add(this.vcMap.group);
    } else {
      this.city = new City(physics, this.lighting.getSunDirection());
    }
  }

  public async init(
    physics: PhysicsWorld,
    onProgress?: (ratio: number, label: string) => void
  ): Promise<{ x: number; y: number; z: number }> {
    if (this.mode === 'vcmap' && this.vcMap) {
      await this.vcMap.loadInitial(physics, onProgress);

      // Step world once so the initial Trimesh collider is queryable immediately.
      physics.step(1 / 60);

      // Raycast straight down onto Ocean Drive in bolum1.glb for exact ground height.
      const hit = physics.castRay(
        { x: VC_MAP_SPAWN_XZ.x, y: 80, z: VC_MAP_SPAWN_XZ.z },
        { x: 0, y: -1, z: 0 },
        140
      );
      const spawnY = hit ? hit.point.y + 1.05 : 6.0;
      this.spawnPosition = { x: VC_MAP_SPAWN_XZ.x, y: spawnY, z: VC_MAP_SPAWN_XZ.z };
      return this.spawnPosition;
    }

    if (this.city) {
      this.city.build(physics);
      this.scene.add(this.city.group);
    }
    this.spawnPosition = { ...WORLD_CONFIG.playerSpawn };
    return this.spawnPosition;
  }

  public startBackgroundStreaming(
    physics: PhysicsWorld,
    onChunkLoaded?: (status: VcMapStatus) => void
  ): void {
    if (this.mode === 'vcmap' && this.vcMap) {
      void this.vcMap.streamRemaining(physics, onChunkLoaded);
    }
  }

  public getMapStatusLabel(): string {
    if (this.mode === 'vcmap' && this.vcMap) {
      const s = this.vcMap.getStatus();
      return s.isComplete
        ? `VcMap ${s.loadedChunks}/${s.totalChunks} (ready)`
        : `VcMap ${s.loadedChunks}/${s.totalChunks} (${s.currentChunkName})`;
    }
    return 'Procedural City';
  }

  public getCurrentDistrictName(): string {
    if (this.city) {
      return this.city.districts.getCurrentDistrictName();
    }
    return 'Vice City (VcMap)';
  }

  public update(elapsedTime: number, playerPosition: THREE.Vector3): void {
    this.lighting.update(playerPosition);
    this.city?.update(elapsedTime, playerPosition);
  }

  public dispose(): void {
    if (this.city) {
      this.scene.remove(this.city.group);
      this.city.dispose();
    }
    if (this.vcMap) {
      this.scene.remove(this.vcMap.group);
      this.vcMap.dispose();
    }
    this.lighting.dispose(this.scene);
  }
}
