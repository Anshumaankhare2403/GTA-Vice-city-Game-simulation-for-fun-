import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { CAR_CATALOG, type CarCatalogEntry } from './CarCatalog';
import { CarModel } from './CarModel';
import { TrafficCar } from './TrafficCar';
import type { Vehicle } from './Vehicle';

const TRAFFIC_PAINTS = [
  0xff2a85, // Vice City Pink
  0x00d9e8, // Miami Cyan
  0xf2f4f8, // Pearl White
  0xff7b29, // Sunset Orange
  0x243b6b, // Midnight Blue
  0x4ae3b5, // Ocean Mint
  0xf2b705, // Cab Yellow
  0x8c1c38, // Burgundy
];

const TURN_SCAN_OFFSETS = [
  0, 0.14, -0.14, 0.28, -0.28, 0.48, -0.48, 0.78, -0.78, 1.15, -1.15, 1.57, -1.57, Math.PI,
];

function wrapAngleDiff(target: number, current: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Manages autonomous ambient traffic cars driving along Vice City roads,
 * aligning smoothly with road tangents, hugging right-hand lanes, braking for
 * players and traffic, and recycling into the active neighborhood bubble.
 */
export class TrafficManager {
  public readonly group = new THREE.Group();
  public readonly cars: TrafficCar[] = [];

  private readonly physics: PhysicsWorld;
  private readonly targetCount: number;
  private readonly minGroundY: number;
  private readonly requireRoadTag: boolean;

  private readonly spawnMinRadius = 20;
  private readonly spawnMaxRadius = 115;
  private readonly recycleRadiusSq = 150 * 150;

  private stepCounter = 0;
  private readonly carDesiredYaw = new WeakMap<TrafficCar, number>();
  private readonly tmpVec = new THREE.Vector3();
  private disposed = false;

  constructor(
    physics: PhysicsWorld,
    targetCount = 10,
    minGroundY = 4.5,
    requireRoadTag = true
  ) {
    this.physics = physics;
    this.targetCount = targetCount;
    this.minGroundY = minGroundY;
    this.requireRoadTag = requireRoadTag;
  }

  public async populateAround(
    center: { x: number; y: number; z: number },
    existingVehicles: readonly Vehicle[] = []
  ): Promise<void> {
    // Use only lightweight 35k-44k tri models for ambient traffic (avoid 358k-tri ferrari.glb).
    const trafficSpecs = CAR_CATALOG.filter(
      (c) => c.tier === 'initial' && c.id !== 'vice_cheetah'
    );
    if (trafficSpecs.length === 0) return;

    const specsToSpawn: Array<{ spec: CarCatalogEntry; paint: number | undefined; speed: number }> = [];
    for (let i = 0; i < this.targetCount; i++) {
      const spec = trafficSpecs[i % trafficSpecs.length]!;
      const paint =
        spec.category === 'Police'
          ? undefined
          : TRAFFIC_PAINTS[(i * 3 + Math.floor(Math.random() * 2)) % TRAFFIC_PAINTS.length]!;
      const cruiseSpeed = spec.category === 'Police' ? 13.0 : 10.5 + Math.random() * 4.0;
      specsToSpawn.push({ spec, paint, speed: cruiseSpeed });
    }

    const settled = await Promise.allSettled(
      specsToSpawn.map((item) =>
        CarModel.load({
          url: item.spec.url,
          targetLength: item.spec.targetLength,
          facingRotationY: item.spec.facingRotationY,
          paintColor: item.paint,
          sharedAssets: true,
          castShadow: false,
        })
      )
    );

    if (this.disposed) {
      for (const r of settled) {
        if (r.status === 'fulfilled') r.value.dispose();
      }
      return;
    }

    for (let i = 0; i < specsToSpawn.length; i++) {
      const result = settled[i]!;
      if (result.status !== 'fulfilled') continue;
      const model = result.value;
      const item = specsToSpawn[i]!;
      const spot = this.findValidRoadSpot(
        center.x,
        center.z,
        this.spawnMinRadius,
        this.spawnMaxRadius,
        existingVehicles
      );

      if (!spot) {
        model.dispose();
        continue;
      }

      const yaw = this.findRoadTangentYaw(spot.x, spot.y, spot.z);
      const laneSpot = this.nudgeToRightLane(spot.x, spot.y, spot.z, yaw);

      const trafficCar = new TrafficCar(
        this.physics,
        model,
        item.spec,
        laneSpot,
        yaw,
        item.speed
      );
      trafficCar.model.setHeadlights(true);
      this.carDesiredYaw.set(trafficCar, yaw);
      this.cars.push(trafficCar);
      this.group.add(trafficCar.root);
    }
  }

  public fixedUpdate(
    dt: number,
    focusPos: THREE.Vector3,
    playerVehicles: readonly Vehicle[]
  ): void {
    this.stepCounter += 1;

    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i]!;
      car.prepareStep();

      const dxFocus = car.x - focusPos.x;
      const dzFocus = car.z - focusPos.z;
      if (dxFocus * dxFocus + dzFocus * dzFocus > this.recycleRadiusSq) {
        this.relocateCar(car, focusPos, playerVehicles);
        continue;
      }

      // 1. Update target road heading smoothly along curves & intersections (staggered).
      if (this.stepCounter % 3 === i % 3) {
        this.updateDesiredRoadHeading(car);
      }

      // Smooth front-wheel steering toward desired heading (never instant 90° snaps).
      const targetYaw = this.carDesiredYaw.get(car) ?? car.yaw;
      const yawDiff = wrapAngleDiff(targetYaw, car.yaw);
      const maxTurnStep = (car.speed > 1.0 ? 1.55 : 0.7) * dt;
      if (Math.abs(yawDiff) <= maxTurnStep) {
        car.yaw = targetYaw;
      } else {
        car.yaw += Math.sign(yawDiff) * maxTurnStep;
      }

      // 2. Forward braking for vehicles, player, and static obstacles.
      const turnSlowFactor = Math.abs(yawDiff) > 0.25 ? 0.65 : 1.0;
      const targetSpeed =
        this.computeSafeTargetSpeed(car, focusPos, playerVehicles) * turnSlowFactor;
      const isBraking = targetSpeed < car.speed - 0.8 || targetSpeed < 0.5;
      car.setBraking(isBraking);

      const accel = targetSpeed > car.speed ? 6.5 : targetSpeed < 0.5 ? 24.0 : 14.0;
      const maxDelta = accel * dt;
      if (Math.abs(targetSpeed - car.speed) <= maxDelta) {
        car.speed = targetSpeed;
      } else {
        car.speed += Math.sign(targetSpeed - car.speed) * maxDelta;
      }

      if (car.speed < 0.4) {
        car.stuckTimer += dt;
        if (car.stuckTimer > 7.5) {
          if (dxFocus * dxFocus + dzFocus * dzFocus > 42 * 42) {
            this.relocateCar(car, focusPos, playerVehicles);
            continue;
          } else {
            const resetYaw = this.findRoadTangentYaw(car.x, car.groundY, car.z, car.yaw);
            this.carDesiredYaw.set(car, resetYaw);
            car.stuckTimer = 0;
          }
        }
      } else {
        car.stuckTimer = 0;
      }

      // 3. Advance along current heading & follow road slope cleanly.
      if (car.speed > 0.05) {
        const dirX = Math.sin(car.yaw);
        const dirZ = Math.cos(car.yaw);
        const nextX = car.x + dirX * car.speed * dt;
        const nextZ = car.z + dirZ * car.speed * dt;

        const frontHit = this.castSurfaceRay(
          nextX + dirX * 1.4,
          car.groundY + 2.5,
          nextZ + dirZ * 1.4,
          6.0
        );
        const rearHit = this.castSurfaceRay(
          nextX - dirX * 1.4,
          car.groundY + 2.5,
          nextZ - dirZ * 1.4,
          6.0
        );

        if (
          frontHit &&
          frontHit.point.y >= this.minGroundY - 0.5 &&
          Math.abs(frontHit.point.y - car.groundY) <= 1.2 &&
          frontHit.normal.y >= 0.85
        ) {
          car.x = nextX;
          car.z = nextZ;
          const frontY = frontHit.point.y;
          const rearY =
            rearHit && Math.abs(rearHit.point.y - frontY) <= 1.2 ? rearHit.point.y : frontY;
          const avgY = (frontY + rearY) * 0.5;
          car.groundY += (avgY - car.groundY) * Math.min(1, 14 * dt);

          const targetPitch = Math.max(-0.32, Math.min(0.32, Math.atan2(frontY - rearY, 2.8)));
          car.pitch += (targetPitch - car.pitch) * Math.min(1, 10 * dt);
        } else {
          // Curb reached: brake gently and re-align smoothly along the road tangent.
          car.speed *= 0.45;
          const recoveryYaw = this.findRoadTangentYaw(car.x, car.groundY, car.z, car.yaw);
          this.carDesiredYaw.set(car, recoveryYaw);
        }
      }

      car.commitKinematicTransform();
    }
  }

  public syncVisual(alpha: number): void {
    for (let i = 0; i < this.cars.length; i++) {
      this.cars[i]!.syncVisual(alpha);
    }
  }

  public dispose(): void {
    this.disposed = true;
    for (const c of this.cars) {
      this.group.remove(c.root);
      c.dispose();
    }
    this.cars.length = 0;
  }

  private relocateCar(
    car: TrafficCar,
    focusPos: THREE.Vector3,
    playerVehicles: readonly Vehicle[]
  ): void {
    const newSpot = this.findValidRoadSpot(
      focusPos.x,
      focusPos.z,
      48,
      128,
      playerVehicles,
      car
    );
    if (!newSpot) return;

    const newYaw = this.findRoadTangentYaw(newSpot.x, newSpot.y, newSpot.z);
    const laneSpot = this.nudgeToRightLane(newSpot.x, newSpot.y, newSpot.z, newYaw);
    this.carDesiredYaw.set(car, newYaw);
    car.teleport(laneSpot.x, laneSpot.y, laneSpot.z, newYaw);
  }

  private updateDesiredRoadHeading(car: TrafficCar): void {
    const straightDist = this.measureContinuousRoadDistance(car.x, car.groundY, car.z, car.yaw, 20);
    const rightYaw = car.yaw - Math.PI * 0.5;
    const leftYaw = car.yaw + Math.PI * 0.5;

    // Check right & left curb proximity.
    const rightMargin = this.measureContinuousRoadDistance(car.x, car.groundY, car.z, rightYaw, 5.5);
    const leftMargin = this.measureContinuousRoadDistance(car.x, car.groundY, car.z, leftYaw, 7.5);

    if (straightDist >= 16) {
      // Road ahead is wide open: apply subtle right-lane centering (keeping ~2.0-3.2m from curb).
      let targetYaw = car.yaw;
      if (rightMargin < 2.0 && leftMargin >= 2.8) {
        targetYaw = car.yaw + 0.08;
      } else if (rightMargin > 4.2 && leftMargin >= 3.2) {
        targetYaw = car.yaw - 0.06;
      }
      this.carDesiredYaw.set(car, targetYaw);
      return;
    }

    // Curve or intersection ahead: scan forward offsets to find the smoothest open roadway branch.
    let bestYaw = car.yaw;
    let bestScore = straightDist;
    for (let i = 1; i < TURN_SCAN_OFFSETS.length; i++) {
      const candidate = car.yaw + TURN_SCAN_OFFSETS[i]!;
      const d = this.measureContinuousRoadDistance(car.x, car.groundY, car.z, candidate, 22);
      // Prefer gentle curves over abrupt reversals when reach is similar.
      const penalty = Math.abs(TURN_SCAN_OFFSETS[i]!) * 2.2;
      const score = d - penalty;
      if (score > bestScore) {
        bestScore = score;
        bestYaw = candidate;
      }
    }
    this.carDesiredYaw.set(car, bestYaw);
  }

  private computeSafeTargetSpeed(
    car: TrafficCar,
    focusPos: THREE.Vector3,
    playerVehicles: readonly Vehicle[]
  ): number {
    const dirX = Math.sin(car.yaw);
    const dirZ = Math.cos(car.yaw);
    let safeSpeed = car.cruiseSpeed;

    // Static building/pole hazard raycast (TrafficCars are on DYNAMIC_PROP, so WORLD ray ignores cars).
    const bumperX = car.x + dirX * (car.halfLength + 0.35);
    const bumperZ = car.z + dirZ * (car.halfLength + 0.35);
    const wallHit = this.physics.castRay(
      { x: bumperX, y: car.groundY + 0.75, z: bumperZ },
      { x: dirX, y: 0, z: dirZ },
      11.0
    );
    if (wallHit && wallHit.normal.y < 0.75) {
      if (wallHit.distance < 3.4) return 0;
      safeSpeed = Math.min(safeSpeed, ((wallHit.distance - 3.4) / 7.6) * car.cruiseSpeed);
    }

    const checkForwardEntity = (
      ex: number,
      ey: number,
      ez: number,
      stopDist: number,
      warnDist: number
    ): void => {
      if (Math.abs(ey - car.groundY) > 3.0) return;
      const dx = ex - car.x;
      const dz = ez - car.z;
      const fwd = dx * dirX + dz * dirZ;
      if (fwd <= 0 || fwd > warnDist) return;

      const lat = Math.abs(-dx * dirZ + dz * dirX);
      if (lat > car.halfWidth + 1.35) return;

      if (fwd < stopDist) {
        safeSpeed = 0;
      } else {
        const factor = (fwd - stopDist) / Math.max(0.5, warnDist - stopDist);
        safeSpeed = Math.min(safeSpeed, factor * car.cruiseSpeed);
      }
    };

    checkForwardEntity(focusPos.x, focusPos.y, focusPos.z, car.halfLength + 3.8, car.halfLength + 10.5);

    for (let i = 0; i < this.cars.length; i++) {
      const other = this.cars[i]!;
      if (other === car) continue;
      checkForwardEntity(
        other.x,
        other.groundY,
        other.z,
        car.halfLength + other.halfLength + 3.2,
        car.halfLength + other.halfLength + 11.5
      );
      if (safeSpeed <= 0) return 0;
    }

    for (let i = 0; i < playerVehicles.length; i++) {
      const pv = playerVehicles[i]!;
      pv.getPosition(this.tmpVec);
      checkForwardEntity(
        this.tmpVec.x,
        this.tmpVec.y,
        this.tmpVec.z,
        car.halfLength + 5.0,
        car.halfLength + 12.5
      );
      if (safeSpeed <= 0) return 0;
    }

    return safeSpeed;
  }

  private castSurfaceRay(x: number, y: number, z: number, maxDistance: number) {
    if (this.requireRoadTag) {
      return this.physics.castRoadRay({ x, y, z }, { x: 0, y: -1, z: 0 }, maxDistance);
    }
    const hit = this.physics.castRay({ x, y, z }, { x: 0, y: -1, z: 0 }, maxDistance);
    if (!hit) return null;
    const footHit = this.physics.castFootpathRay({ x, y, z }, { x: 0, y: -1, z: 0 }, maxDistance);
    if (footHit && Math.abs(footHit.point.y - hit.point.y) < 0.08) return null;
    return hit;
  }

  /**
   * Walks forward in discrete 3.5 m steps and returns how far continuous road
   * geometry extends without leaving pavement or colliding with static walls.
   */
  private measureContinuousRoadDistance(
    x: number,
    y: number,
    z: number,
    yaw: number,
    maxDistance: number
  ): number {
    const dirX = Math.sin(yaw);
    const dirZ = Math.cos(yaw);

    const wallHit = this.physics.castRay(
      { x, y: y + 0.85, z },
      { x: dirX, y: 0, z: dirZ },
      maxDistance
    );
    const limitDist = wallHit && wallHit.normal.y < 0.72 ? wallHit.distance - 1.0 : maxDistance;
    if (limitDist < 2.0) return 0;

    let clearDist = 0;
    let prevY = y;
    const stepSize = 3.5;

    for (let d = stepSize; d <= limitDist; d += stepSize) {
      const tx = x + dirX * d;
      const tz = z + dirZ * d;
      const hit = this.castSurfaceRay(tx, prevY + 2.8, tz, 6.2);
      if (
        !hit ||
        hit.point.y < this.minGroundY - 0.5 ||
        Math.abs(hit.point.y - prevY) > 1.1 ||
        hit.normal.y < 0.86
      ) {
        return clearDist;
      }
      prevY = hit.point.y;
      clearDist = d;
    }

    return clearDist;
  }

  /**
   * Finds the true road centerline tangent across 24 candidate angles (every 15°)
   * by maximizing unobstructed road length up to 35 m so cars always spawn parallel to roads.
   */
  private findRoadTangentYaw(
    x: number,
    y: number,
    z: number,
    preferredYaw?: number
  ): number {
    let bestYaw = preferredYaw ?? 0;
    let bestScore = -Infinity;

    for (let i = 0; i < 24; i++) {
      const yaw = (i * Math.PI * 2) / 24;
      const fwdDist = this.measureContinuousRoadDistance(x, y, z, yaw, 35);
      if (fwdDist < 7.0) continue;

      const backDist = this.measureContinuousRoadDistance(x, y, z, yaw + Math.PI, 21);
      // Prefer headings that stay centered inside the lane (both sides remain valid road at 1.2m).
      const dirX = Math.sin(yaw);
      const dirZ = Math.cos(yaw);
      const aheadX = x + dirX * Math.min(fwdDist, 10);
      const aheadZ = z + dirZ * Math.min(fwdDist, 10);
      const leftOk = this.castSurfaceRay(aheadX + dirZ * 1.2, y + 2.5, aheadZ - dirX * 1.2, 5.5) !== null;
      const rightOk = this.castSurfaceRay(aheadX - dirZ * 1.2, y + 2.5, aheadZ + dirX * 1.2, 5.5) !== null;

      let score = fwdDist + backDist * 0.6 + (leftOk ? 4 : 0) + (rightOk ? 4 : 0);
      if (preferredYaw !== undefined) {
        score -= Math.abs(wrapAngleDiff(yaw, preferredYaw)) * 3.0;
      }

      if (score > bestScore) {
        bestScore = score;
        bestYaw = yaw;
      }
    }

    // Encourage bidirectional traffic when both directions on the street are open.
    if (preferredYaw === undefined && Math.random() < 0.5) {
      const oppYaw = bestYaw + Math.PI;
      if (this.measureContinuousRoadDistance(x, y, z, oppYaw, 28) >= 21) {
        bestYaw = oppYaw;
      }
    }

    return bestYaw;
  }

  private nudgeToRightLane(
    x: number,
    y: number,
    z: number,
    yaw: number
  ): { x: number; y: number; z: number } {
    const rightYaw = yaw - Math.PI * 0.5;
    const rx = Math.sin(rightYaw);
    const rz = Math.cos(rightYaw);

    for (const shift of [2.6, 1.4]) {
      const nx = x + rx * shift;
      const nz = z + rz * shift;
      const hit = this.castSurfaceRay(nx, y + 2.8, nz, 6.0);
      if (hit && hit.point.y >= this.minGroundY - 0.4 && Math.abs(hit.point.y - y) <= 0.7) {
        // Ensure >= 1.8m road margin remains outside shifted position so car stays off the curb.
        const curbMargin = this.castSurfaceRay(nx + rx * 1.8, hit.point.y + 2.8, nz + rz * 1.8, 6.0);
        if (curbMargin && Math.abs(curbMargin.point.y - hit.point.y) <= 0.7) {
          return { x: nx, y: hit.point.y, z: nz };
        }
      }
    }
    return { x, y, z };
  }

  private findValidRoadSpot(
    centerX: number,
    centerZ: number,
    minRadius: number,
    maxRadius: number,
    playerVehicles: readonly Vehicle[],
    ignoreCar?: TrafficCar
  ): { x: number; y: number; z: number } | null {
    for (let attempt = 0; attempt < 30; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = minRadius + Math.random() * (maxRadius - minRadius);
      const x = centerX + Math.cos(angle) * radius;
      const z = centerZ + Math.sin(angle) * radius;

      const hit = this.castSurfaceRay(x, 80, z, 130);
      if (!hit) continue;

      if (hit.point.y < this.minGroundY || hit.point.y > 15.0 || hit.normal.y < 0.92) {
        continue;
      }

      const yCheck = hit.point.y + 0.95;
      if (
        this.physics.castRay({ x, y: yCheck, z }, { x: 1, y: 0, z: 0 }, 2.2) ||
        this.physics.castRay({ x, y: yCheck, z }, { x: -1, y: 0, z: 0 }, 2.2) ||
        this.physics.castRay({ x, y: yCheck, z }, { x: 0, y: 0, z: 1 }, 2.2) ||
        this.physics.castRay({ x, y: yCheck, z }, { x: 0, y: 0, z: -1 }, 2.2)
      ) {
        continue;
      }

      // Reject cramped road corners/slivers where road length is under 14m.
      const testYaw = this.findRoadTangentYaw(x, hit.point.y, z);
      if (this.measureContinuousRoadDistance(x, hit.point.y, z, testYaw, 18) < 14) {
        continue;
      }

      let tooClose = false;
      for (let i = 0; i < this.cars.length; i++) {
        const other = this.cars[i]!;
        if (other === ignoreCar) continue;
        const dx = other.x - x;
        const dz = other.z - z;
        if (dx * dx + dz * dz < 12 * 12) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      for (let i = 0; i < playerVehicles.length; i++) {
        playerVehicles[i]!.getPosition(this.tmpVec);
        const dx = this.tmpVec.x - x;
        const dz = this.tmpVec.z - z;
        if (dx * dx + dz * dz < 10 * 10) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      return { x, y: hit.point.y, z };
    }
    return null;
  }
}
