import * as THREE from 'three';
import type { InputManager } from './InputManager';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

export interface CameraConfig {
  fov?: number;
  near?: number;
  far?: number;
  distance?: number;
  minDistance?: number;
  maxDistance?: number;
  sensitivity?: number;
  followStiffness?: number;
  pivotHeight?: number;
}

/**
 * Third-person follow camera with Pointer Lock mouse-look, smooth exponential
 * interpolation, scroll-wheel distance control, and Rapier raycast collision avoidance.
 */
export class ThirdPersonCamera {
  public readonly camera: THREE.PerspectiveCamera;

  private yaw = Math.PI; // Face toward Ocean Beach strip (-Z / +Z configurable)
  private pitch = 0.22;
  private targetDistance: number;
  private currentDistance: number;
  private readonly minDistance: number;
  private readonly maxDistance: number;
  private sensitivity: number;
  private readonly followStiffness: number;
  private readonly pivotHeight: number;

  // Reusable scratch vectors to eliminate per-frame allocations.
  private readonly desiredPivot = new THREE.Vector3();
  private readonly smoothedPivot = new THREE.Vector3();
  private readonly desiredCameraPos = new THREE.Vector3();
  private readonly rayDirection = new THREE.Vector3();
  private readonly lookAtTarget = new THREE.Vector3();
  private initializedPosition = false;

  constructor(aspect: number, config: CameraConfig = {}) {
    this.camera = new THREE.PerspectiveCamera(
      config.fov ?? 62,
      aspect,
      config.near ?? 0.15,
      config.far ?? 650
    );

    this.targetDistance = config.distance ?? 5.4;
    this.currentDistance = this.targetDistance;
    this.minDistance = config.minDistance ?? 2.6;
    this.maxDistance = config.maxDistance ?? 10.0;
    this.sensitivity = config.sensitivity ?? 0.0022;
    this.followStiffness = config.followStiffness ?? 14;
    this.pivotHeight = config.pivotHeight ?? 1.45;
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = Math.max(0.01, aspect);
    this.camera.updateProjectionMatrix();
  }

  public setSensitivity(sensitivity: number): void {
    this.sensitivity = Math.max(0.0005, Math.min(0.01, sensitivity));
  }

  public getSensitivity(): number {
    return this.sensitivity;
  }

  public setDistance(distance: number): void {
    this.targetDistance = Math.max(this.minDistance, Math.min(this.maxDistance, distance));
  }

  public getDistance(): number {
    return this.currentDistance;
  }

  public getYaw(): number {
    return this.yaw;
  }

  /**
   * Writes the flattened forward vector (on the XZ plane) into `out`.
   */
  public getForwardFlat(out: THREE.Vector3): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
  }

  /**
   * Writes the flattened right vector (on the XZ plane) into `out`.
   */
  public getRightFlat(out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).normalize();
  }

  /**
   * Updates camera orientation from mouse/wheel input and smoothly follows the
   * target position while avoiding clipping against world geometry.
   */
  public update(
    dt: number,
    targetPosition: THREE.Vector3,
    input: InputManager,
    physics: PhysicsWorld,
    excludeColliderHandle?: number
  ): void {
    const mouse = input.consumeMouseDelta();
    if (mouse.x !== 0 || mouse.y !== 0) {
      this.yaw -= mouse.x * this.sensitivity;
      this.pitch += mouse.y * this.sensitivity;
      // Clamp pitch so the camera never flips overhead or underground.
      this.pitch = Math.max(-0.35, Math.min(1.15, this.pitch));
    }

    const wheel = input.consumeWheelDelta();
    if (wheel !== 0) {
      this.setDistance(this.targetDistance + wheel * 0.004);
    }

    this.desiredPivot.set(
      targetPosition.x,
      targetPosition.y + this.pivotHeight,
      targetPosition.z
    );

    if (!this.initializedPosition) {
      this.smoothedPivot.copy(this.desiredPivot);
      this.initializedPosition = true;
    } else {
      const followAlpha = 1 - Math.exp(-this.followStiffness * dt);
      this.smoothedPivot.lerp(this.desiredPivot, followAlpha);
    }

    const cosPitch = Math.cos(this.pitch);
    const sinPitch = Math.sin(this.pitch);
    const sinYaw = Math.sin(this.yaw);
    const cosYaw = Math.cos(this.yaw);

    // Direction from pivot toward camera.
    this.rayDirection.set(sinYaw * cosPitch, sinPitch, cosYaw * cosPitch).normalize();

    // Raycast against static world geometry for camera collision avoidance.
    const hit = physics.castRay(
      {
        x: this.smoothedPivot.x,
        y: this.smoothedPivot.y,
        z: this.smoothedPivot.z,
      },
      {
        x: this.rayDirection.x,
        y: this.rayDirection.y,
        z: this.rayDirection.z,
      },
      this.targetDistance + 0.35,
      excludeColliderHandle
    );

    const safeDistance = hit
      ? Math.max(0.9, Math.min(this.targetDistance, hit.distance - 0.35))
      : this.targetDistance;

    // Pull in fast on collision, relax smoothly when unobstructed.
    const distRate = safeDistance < this.currentDistance ? 28 : 10;
    const distAlpha = 1 - Math.exp(-distRate * dt);
    this.currentDistance += (safeDistance - this.currentDistance) * distAlpha;

    this.desiredCameraPos
      .copy(this.smoothedPivot)
      .addScaledVector(this.rayDirection, this.currentDistance);

    // Prevent dipping below ground level.
    if (this.desiredCameraPos.y < 0.45) {
      this.desiredCameraPos.y = 0.45;
    }

    this.camera.position.copy(this.desiredCameraPos);

    this.lookAtTarget.copy(this.smoothedPivot);
    this.lookAtTarget.y += 0.15;
    this.camera.lookAt(this.lookAtTarget);
  }
}
