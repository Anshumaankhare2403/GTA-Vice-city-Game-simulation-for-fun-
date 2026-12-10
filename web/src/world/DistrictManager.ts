import * as THREE from 'three';
import { WORLD_CONFIG, type Bounds2D, type DistrictDescriptor, type DistrictId } from './WorldConfig';

export interface DistrictSection {
  descriptor: DistrictDescriptor;
  group: THREE.Group;
  loaded: boolean;
}

/**
 * Organizes the open-world map into independent districts (Ocean Beach,
 * Downtown, Industrial Harbor, and Vice Bay Causeways) with spatial bounds
 * and streaming hooks prepared for future chunk-based world streaming.
 */
export class DistrictManager {
  public readonly rootGroup = new THREE.Group();
  private readonly sections = new Map<DistrictId, DistrictSection>();
  private currentDistrictId: DistrictId = 'ocean_beach';

  constructor() {
    const ids: DistrictId[] = ['ocean_beach', 'downtown', 'industrial_harbor', 'bridges'];
    for (const id of ids) {
      const descriptor = WORLD_CONFIG.districts[id];
      const group = new THREE.Group();
      group.name = `district_${id}`;
      this.rootGroup.add(group);
      this.sections.set(id, {
        descriptor,
        group,
        loaded: true,
      });
    }
  }

  public getDistrictGroup(id: DistrictId): THREE.Group {
    const section = this.sections.get(id);
    if (!section) {
      throw new Error(`Unknown district: ${id}`);
    }
    return section.group;
  }

  public getCurrentDistrictId(): DistrictId {
    return this.currentDistrictId;
  }

  public getCurrentDistrictName(): string {
    return WORLD_CONFIG.districts[this.currentDistrictId].name;
  }

  public getAllSections(): readonly DistrictSection[] {
    return Array.from(this.sections.values());
  }

  /**
   * Determines which district contains world (x, z) and keeps visibility/streaming
   * hooks updated around the player.
   */
  public update(playerPos: THREE.Vector3): DistrictId {
    const x = playerPos.x;
    const z = playerPos.z;

    if (this.containsPoint(WORLD_CONFIG.districts.ocean_beach.bounds, x, z)) {
      this.currentDistrictId = 'ocean_beach';
    } else if (this.containsPoint(WORLD_CONFIG.districts.industrial_harbor.bounds, x, z)) {
      this.currentDistrictId = 'industrial_harbor';
    } else if (this.containsPoint(WORLD_CONFIG.districts.downtown.bounds, x, z)) {
      this.currentDistrictId = 'downtown';
    } else if (this.containsPoint(WORLD_CONFIG.districts.bridges.bounds, x, z)) {
      this.currentDistrictId = 'bridges';
    }

    return this.currentDistrictId;
  }

  private containsPoint(bounds: Bounds2D, x: number, z: number): boolean {
    return x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;
  }
}
