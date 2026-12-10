import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { Pedestrian, PedestrianSharedAssets } from './Pedestrian';

export interface MovingVehicleLike {
  getPosition(out?: THREE.Vector3): THREE.Vector3;
  getSpeedKmh(): number;
}

const TURN_CANDIDATES = [0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2.0, -2.0, Math.PI];

/**
 * Spawns, updates, and recycles NPC pedestrians strictly on valid footpaths,
 * sidewalks, and boardwalks around the player, steering along footpath corridors
 * while reacting to approaching/colliding vehicles.
 */
export class PedestrianManager {
  public readonly group = new THREE.Group();
  public readonly pedestrians: Pedestrian[] = [];

  private readonly assets = new PedestrianSharedAssets();
  private readonly physics: PhysicsWorld;
  private readonly targetCount: number;
  private readonly minGroundY: number;

  private readonly spawnMinRadius = 10;
  private readonly spawnMaxRadius = 92;
  private readonly recycleRadiusSq = 125 * 125;

  private frameCounter = 0;
  private readonly tmpVec = new THREE.Vector3();

  constructor(physics: PhysicsWorld, targetCount = 30, minGroundY = 4.5) {
    this.physics = physics;
    this.targetCount = targetCount;
    this.minGroundY = minGroundY;
  }

  public populateAround(center: { x: number; y: number; z: number }): void {
    let attempts = 0;
    const maxAttempts = this.targetCount * 24;
    while (this.pedestrians.length < this.targetCount && attempts < maxAttempts) {
      attempts += 1;
      const spot = this.findValidFootpathSpot(center.x, center.z, this.spawnMinRadius, this.spawnMaxRadius);
      if (!spot) continue;

      const ped = new Pedestrian(
        this.assets,
        this.pedestrians.length + attempts,
        spot.x,
        spot.y,
        spot.z
      );
      ped.yaw = this.pickBestFootpathHeading(spot.x, spot.y, spot.z, Math.random() * Math.PI * 2);
      ped.root.rotation.y = ped.yaw;
      this.pedestrians.push(ped);
      this.group.add(ped.root);
    }
  }

  public update(
    dt: number,
    focusPos: THREE.Vector3,
    vehicles: readonly MovingVehicleLike[],
    extraVehicles: readonly MovingVehicleLike[] = []
  ): void {
    this.frameCounter += 1;

    // Top up pedestrian count if streaming chunks add new sidewalks around the player.
    if (this.pedestrians.length < this.targetCount && this.frameCounter % 10 === 0) {
      const spot = this.findValidFootpathSpot(focusPos.x, focusPos.z, 14, 82);
      if (spot) {
        const ped = new Pedestrian(
          this.assets,
          this.pedestrians.length + this.frameCounter,
          spot.x,
          spot.y,
          spot.z
        );
        ped.yaw = this.pickBestFootpathHeading(spot.x, spot.y, spot.z, Math.random() * Math.PI * 2);
        ped.root.rotation.y = ped.yaw;
        this.pedestrians.push(ped);
        this.group.add(ped.root);
      }
    }

    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i]!;
      const pPos = ped.root.position;

      // Recycle far-away pedestrians onto footpaths near the player's active block.
      const dxFocus = pPos.x - focusPos.x;
      const dzFocus = pPos.z - focusPos.z;
      if (dxFocus * dxFocus + dzFocus * dzFocus > this.recycleRadiusSq) {
        const newSpot = this.findValidFootpathSpot(focusPos.x, focusPos.z, 26, 88);
        if (newSpot) {
          const newYaw = this.pickBestFootpathHeading(
            newSpot.x,
            newSpot.y,
            newSpot.z,
            Math.random() * Math.PI * 2
          );
          ped.respawnAt(newSpot.x, newSpot.y, newSpot.z, newYaw);
        }
        continue;
      }

      // Check nearby vehicles (player cars & ambient traffic) for panic flee or knockdown collision.
      this.checkVehicleInteractions(ped, vehicles, 6.5);
      if (ped.state !== 'knocked' && extraVehicles.length > 0) {
        this.checkVehicleInteractions(ped, extraVehicles, 3.0);
      }

      if (ped.state === 'knocked') {
        ped.updateAnimation(dt, 0);
        if (this.frameCounter % 3 === i % 3) {
          const gHit = this.physics.castRay(
            { x: pPos.x, y: pPos.y + 3.0, z: pPos.z },
            { x: 0, y: -1, z: 0 },
            10
          );
          if (gHit && pPos.y < gHit.point.y) {
            pPos.y = gHit.point.y;
            ped.velocity.y = 0;
          }
        }
        continue;
      }

      // State timer transitions (walk <-> idle, flee -> walk back to footpath).
      ped.stateTimer -= dt;
      if (ped.stateTimer <= 0) {
        if (ped.state === 'flee') {
          ped.state = 'walk';
          ped.stateTimer = 5 + Math.random() * 5;
          // If panic drove NPC off the footpath, point back toward the nearest sidewalk.
          if (!this.isPointOnFootpath(pPos.x, pPos.y, pPos.z)) {
            const returnYaw = this.findNearestFootpathDirection(pPos.x, pPos.y, pPos.z);
            if (returnYaw !== null) {
              ped.yaw = returnYaw;
            } else {
              const newSpot = this.findValidFootpathSpot(focusPos.x, focusPos.z, 28, 86);
              if (newSpot) {
                ped.respawnAt(
                  newSpot.x,
                  newSpot.y,
                  newSpot.z,
                  this.pickBestFootpathHeading(newSpot.x, newSpot.y, newSpot.z, ped.yaw)
                );
                continue;
              }
            }
          }
        } else if (ped.state === 'walk') {
          if (Math.random() < 0.16) {
            ped.state = 'idle';
            ped.stateTimer = 1.4 + Math.random() * 2.2;
          } else {
            ped.stateTimer = 4 + Math.random() * 6;
          }
        } else {
          ped.state = 'walk';
          ped.yaw = this.pickBestFootpathHeading(pPos.x, pPos.y, pPos.z, ped.yaw);
          ped.stateTimer = 4 + Math.random() * 6;
        }
      }

      let speed = 0;
      if (ped.state === 'walk') speed = ped.walkSpeed;
      else if (ped.state === 'flee') speed = ped.runSpeed;

      if (speed > 0) {
        if (ped.state === 'walk') {
          this.stepAlongFootpath(ped, i, speed, dt);
        } else {
          this.stepFleeing(ped, i, speed, dt);
        }
      }

      ped.updateAnimation(dt, speed);
    }
  }

  public dispose(): void {
    for (const p of this.pedestrians) {
      this.group.remove(p.root);
    }
    this.pedestrians.length = 0;
    this.assets.dispose();
  }

  private stepAlongFootpath(ped: Pedestrian, index: number, speed: number, dt: number): void {
    const pPos = ped.root.position;
    const onFootpathNow = this.isPointOnFootpath(pPos.x, pPos.y, pPos.z);

    // If NPC started slightly off-footpath (e.g., returning after fleeing), walk straight toward sidewalk.
    if (!onFootpathNow) {
      const returnYaw = this.findNearestFootpathDirection(pPos.x, pPos.y, pPos.z);
      if (returnYaw !== null) {
        ped.yaw = returnYaw;
      }
      const nextX = pPos.x + Math.sin(ped.yaw) * speed * dt;
      const nextZ = pPos.z + Math.cos(ped.yaw) * speed * dt;
      pPos.x = nextX;
      pPos.z = nextZ;
      const gHit =
        this.physics.castFootpathRay({ x: pPos.x, y: pPos.y + 2.5, z: pPos.z }, { x: 0, y: -1, z: 0 }, 6.0) ??
        this.physics.castRay({ x: pPos.x, y: pPos.y + 2.5, z: pPos.z }, { x: 0, y: -1, z: 0 }, 6.0);
      if (gHit && gHit.point.y >= this.minGroundY - 0.5) {
        pPos.y += (gHit.point.y - pPos.y) * Math.min(1, 14 * dt);
      }
      return;
    }

    // Gentle edge-guided corridor steering staggered across frames.
    if (this.frameCounter % 2 === index % 2) {
      const fwdOk = this.isFootpathAheadValid(pPos.x, pPos.y, pPos.z, ped.yaw, 1.45);
      if (!fwdOk) {
        ped.yaw = this.pickTurnAlongFootpath(pPos.x, pPos.y, pPos.z, ped.yaw);
      } else {
        const leftOk = this.isFootpathAheadValid(pPos.x, pPos.y, pPos.z, ped.yaw + 0.52, 1.45);
        const rightOk = this.isFootpathAheadValid(pPos.x, pPos.y, pPos.z, ped.yaw - 0.52, 1.45);
        if (leftOk && !rightOk) {
          ped.yaw += 0.14;
        } else if (rightOk && !leftOk) {
          ped.yaw -= 0.14;
        }
      }
    }

    const dirX = Math.sin(ped.yaw);
    const dirZ = Math.cos(ped.yaw);
    const nextX = pPos.x + dirX * speed * dt;
    const nextZ = pPos.z + dirZ * speed * dt;

    // Strict curb guard: never step off footpath surface onto road or grass while walking.
    const nextFootHit = this.physics.castFootpathRay(
      { x: nextX, y: pPos.y + 2.2, z: nextZ },
      { x: 0, y: -1, z: 0 },
      4.5
    );
    const wallAhead = this.physics.castRay(
      { x: pPos.x, y: pPos.y + 0.9, z: pPos.z },
      { x: dirX, y: 0, z: dirZ },
      0.9
    );

    if (
      wallAhead ||
      !nextFootHit ||
      nextFootHit.point.y < this.minGroundY - 0.4 ||
      Math.abs(nextFootHit.point.y - pPos.y) > 0.7 ||
      nextFootHit.normal.y < 0.85
    ) {
      ped.yaw = this.pickTurnAlongFootpath(pPos.x, pPos.y, pPos.z, ped.yaw);
      return;
    }

    pPos.x = nextX;
    pPos.z = nextZ;
    pPos.y += (nextFootHit.point.y - pPos.y) * Math.min(1, 16 * dt);
  }

  private stepFleeing(ped: Pedestrian, index: number, speed: number, dt: number): void {
    const pPos = ped.root.position;
    const dirX = Math.sin(ped.yaw);
    const dirZ = Math.cos(ped.yaw);

    if (this.frameCounter % 3 === index % 3) {
      const wallHit = this.physics.castRay(
        { x: pPos.x, y: pPos.y + 0.9, z: pPos.z },
        { x: dirX, y: 0, z: dirZ },
        1.8
      );
      if (wallHit) {
        ped.yaw += Math.PI * 0.75;
      }
    }

    pPos.x += Math.sin(ped.yaw) * speed * dt;
    pPos.z += Math.cos(ped.yaw) * speed * dt;

    if (this.frameCounter % 2 === index % 2) {
      const gHit = this.physics.castRay(
        { x: pPos.x, y: pPos.y + 2.5, z: pPos.z },
        { x: 0, y: -1, z: 0 },
        6.5
      );
      if (gHit && gHit.point.y >= this.minGroundY - 0.5) {
        pPos.y += (gHit.point.y - pPos.y) * Math.min(1, 14 * dt);
      }
    }
  }

  private isPointOnFootpath(x: number, y: number, z: number): boolean {
    const hit = this.physics.castFootpathRay({ x, y: y + 2.0, z }, { x: 0, y: -1, z: 0 }, 4.2);
    return (
      hit !== null &&
      hit.point.y >= this.minGroundY - 0.4 &&
      Math.abs(hit.point.y - y) <= 0.8 &&
      hit.normal.y >= 0.85
    );
  }

  private isFootpathAheadValid(
    x: number,
    y: number,
    z: number,
    yaw: number,
    distance: number
  ): boolean {
    const dirX = Math.sin(yaw);
    const dirZ = Math.cos(yaw);

    const wallHit = this.physics.castRay(
      { x, y: y + 0.9, z },
      { x: dirX, y: 0, z: dirZ },
      distance + 0.35
    );
    if (wallHit) return false;

    const tx = x + dirX * distance;
    const tz = z + dirZ * distance;
    const footHit = this.physics.castFootpathRay(
      { x: tx, y: y + 2.4, z: tz },
      { x: 0, y: -1, z: 0 },
      5.0
    );
    return (
      footHit !== null &&
      footHit.point.y >= this.minGroundY - 0.4 &&
      Math.abs(footHit.point.y - y) <= 0.7 &&
      footHit.normal.y >= 0.88
    );
  }

  private pickTurnAlongFootpath(x: number, y: number, z: number, currentYaw: number): number {
    for (let i = 0; i < TURN_CANDIDATES.length; i++) {
      const candidate = currentYaw + TURN_CANDIDATES[i]!;
      if (this.isFootpathAheadValid(x, y, z, candidate, 1.4)) {
        return candidate;
      }
    }
    return currentYaw + Math.PI;
  }

  private pickBestFootpathHeading(x: number, y: number, z: number, preferredYaw: number): number {
    let bestYaw = preferredYaw;
    let bestScore = -1;

    for (let i = 0; i < 8; i++) {
      const yaw = preferredYaw + (i * Math.PI) / 4;
      const farOk = this.isFootpathAheadValid(x, y, z, yaw, 3.2);
      const nearOk = this.isFootpathAheadValid(x, y, z, yaw, 1.4);
      if (!nearOk) continue;

      let score = farOk ? 3 : 1;
      if (this.isFootpathAheadValid(x, y, z, yaw + 0.35, 1.4)) score += 1;
      if (this.isFootpathAheadValid(x, y, z, yaw - 0.35, 1.4)) score += 1;
      if (score > bestScore) {
        bestScore = score;
        bestYaw = yaw;
      }
    }
    return bestYaw;
  }

  private findNearestFootpathDirection(x: number, y: number, z: number): number | null {
    for (const radius of [2.5, 5.0, 8.0]) {
      for (let i = 0; i < 8; i++) {
        const yaw = (i * Math.PI) / 4;
        const tx = x + Math.sin(yaw) * radius;
        const tz = z + Math.cos(yaw) * radius;
        const hit = this.physics.castFootpathRay({ x: tx, y: y + 4.0, z: tz }, { x: 0, y: -1, z: 0 }, 9.0);
        if (hit && hit.point.y >= this.minGroundY - 0.4 && Math.abs(hit.point.y - y) <= 1.2) {
          return yaw;
        }
      }
    }
    return null;
  }

  private checkVehicleInteractions(
    ped: Pedestrian,
    vehicles: readonly MovingVehicleLike[],
    fleeRadius: number
  ): void {
    const pPos = ped.root.position;
    const fleeRadiusSq = fleeRadius * fleeRadius;

    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i]!;
      const speedKmh = v.getSpeedKmh();
      if (speedKmh < 4) continue;

      v.getPosition(this.tmpVec);
      const dx = pPos.x - this.tmpVec.x;
      const dz = pPos.z - this.tmpVec.z;
      const distSq = dx * dx + dz * dz;

      if (distSq < 2.2 * 2.2 && speedKmh > 9) {
        const dist = Math.max(0.1, Math.sqrt(distSq));
        ped.knockDown(dx / dist, dz / dist, speedKmh);
        return;
      }

      if (distSq < fleeRadiusSq && speedKmh > 12 && ped.state !== 'flee') {
        ped.triggerFlee(dx, dz);
      }
    }
  }

  private findValidFootpathSpot(
    centerX: number,
    centerZ: number,
    minRadius: number,
    maxRadius: number
  ): { x: number; y: number; z: number } | null {
    for (let attempt = 0; attempt < 8; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = minRadius + Math.random() * (maxRadius - minRadius);
      const x = centerX + Math.cos(angle) * radius;
      const z = centerZ + Math.sin(angle) * radius;

      const hit = this.physics.castFootpathRay({ x, y: 80, z }, { x: 0, y: -1, z: 0 }, 130);
      if (!hit) continue;

      // Require street-level sidewalk elevation above sea level and flat upward surface.
      if (hit.point.y < this.minGroundY || hit.point.y > 15.0 || hit.normal.y < 0.92) {
        continue;
      }

      // Check 4-way clearance so ped never spawns inside a hotel facade or low wall.
      const yCheck = hit.point.y + 0.95;
      if (
        this.physics.castRay({ x, y: yCheck, z }, { x: 1, y: 0, z: 0 }, 0.85) ||
        this.physics.castRay({ x, y: yCheck, z }, { x: -1, y: 0, z: 0 }, 0.85) ||
        this.physics.castRay({ x, y: yCheck, z }, { x: 0, y: 0, z: 1 }, 0.85) ||
        this.physics.castRay({ x, y: yCheck, z }, { x: 0, y: 0, z: -1 }, 0.85)
      ) {
        continue;
      }

      return { x, y: hit.point.y, z };
    }
    return null;
  }
}
