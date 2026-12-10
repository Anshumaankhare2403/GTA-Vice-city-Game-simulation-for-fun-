import type RAPIER from '@dimforge/rapier3d-compat';

/**
 * Collision bitmasks for Rapier interaction groups.
 */
export const CollisionGroup = {
  WORLD: 0x0001,
  PLAYER: 0x0002,
  DYNAMIC_PROP: 0x0004,
  CAMERA_IGNORE: 0x0008,
  FOOTPATH: 0x0010,
  ROAD: 0x0020,
  ALL: 0xffff,
} as const;

/**
 * Packs 16-bit membership and filter bitmasks into Rapier's 32-bit
 * InteractionGroups integer `(membership << 16) | filter`.
 */
export function packCollisionGroups(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

export interface RaycastHit {
  distance: number;
  point: { x: number; y: number; z: number };
  normal: { x: number; y: number; z: number };
  colliderHandle: number;
}

/**
 * Performs a raycast against the Rapier world while optionally filtering out
 * specific collider handles (such as the player capsule).
 */
export function castWorldRay(
  rapier: typeof RAPIER,
  world: RAPIER.World,
  origin: { x: number; y: number; z: number },
  direction: { x: number; y: number; z: number },
  maxDistance: number,
  excludeColliderHandle?: number,
  filterGroups?: number
): RaycastHit | null {
  const ray = new rapier.Ray(origin, direction);
  const hit = world.castRayAndGetNormal(
    ray,
    maxDistance,
    true,
    rapier.QueryFilterFlags.EXCLUDE_SENSORS,
    filterGroups,
    undefined,
    undefined,
    excludeColliderHandle !== undefined
      ? (collider) => collider.handle !== excludeColliderHandle
      : undefined
  );

  if (!hit) {
    return null;
  }

  const toi = hit.timeOfImpact;
  return {
    distance: toi,
    point: {
      x: origin.x + direction.x * toi,
      y: origin.y + direction.y * toi,
      z: origin.z + direction.z * toi,
    },
    normal: {
      x: hit.normal.x,
      y: hit.normal.y,
      z: hit.normal.z,
    },
    colliderHandle: hit.collider.handle,
  };
}
