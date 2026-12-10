import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CollisionGroup, packCollisionGroups } from '../physics/Collision';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { CarCatalogEntry } from './CarCatalog';
import type { CarModel } from './CarModel';

/**
 * Lightweight autonomous traffic vehicle backed by a Rapier kinematic rigid body
 * so collisions with the player, player cars, and pedestrians are solid while
 * keeping CPU/GPU overhead low for 10+ concurrent ambient cars.
 */
export class TrafficCar {
  public readonly id: string;
  public readonly displayName: string;
  public readonly root = new THREE.Group();
  public readonly model: CarModel;
  public readonly body: RAPIER.RigidBody;
  public readonly collider: RAPIER.Collider;
  public readonly halfWidth: number;
  public readonly halfHeight: number;
  public readonly halfLength: number;

  public x: number;
  public groundY: number;
  public z: number;
  public yaw: number;
  public pitch = 0;
  public speed = 0;
  public cruiseSpeed: number;
  public stuckTimer = 0;

  private readonly physics: PhysicsWorld;
  private readonly prevPos = new THREE.Vector3();
  private readonly currPos = new THREE.Vector3();
  private readonly prevQuat = new THREE.Quaternion();
  private readonly currQuat = new THREE.Quaternion();
  private readonly interpPos = new THREE.Vector3();
  private readonly interpQuat = new THREE.Quaternion();
  private readonly eulerScratch = new THREE.Euler(0, 0, 0, 'YXZ');

  private braking = false;
  private disposed = false;

  constructor(
    physics: PhysicsWorld,
    model: CarModel,
    spec: CarCatalogEntry,
    spawnPos: { x: number; y: number; z: number },
    yaw: number,
    cruiseSpeed: number
  ) {
    this.physics = physics;
    this.model = model;
    this.id = spec.id;
    this.displayName = spec.name;

    this.halfWidth = Math.max(0.78, Math.min(1.18, model.dimensions.width * 0.45));
    this.halfHeight = Math.max(0.45, Math.min(0.68, model.dimensions.height * 0.36));
    this.halfLength = Math.max(1.75, Math.min(2.7, model.dimensions.length * 0.46));

    // Align visual model tires directly onto groundY relative to kinematic collider center.
    this.model.root.position.y = -this.halfHeight;
    this.root.add(this.model.root);

    this.x = spawnPos.x;
    this.groundY = spawnPos.y;
    this.z = spawnPos.z;
    this.yaw = yaw;
    this.cruiseSpeed = cruiseSpeed;
    this.speed = cruiseSpeed * 0.75;

    this.computeTransform(this.currPos, this.currQuat);
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
    this.root.position.copy(this.currPos);
    this.root.quaternion.copy(this.currQuat);

    const bodyDesc = physics.rapier.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(this.currPos.x, this.currPos.y, this.currPos.z)
      .setRotation({
        x: this.currQuat.x,
        y: this.currQuat.y,
        z: this.currQuat.z,
        w: this.currQuat.w,
      });

    this.body = physics.world.createRigidBody(bodyDesc);

    const colliderDesc = physics.rapier.ColliderDesc.cuboid(
      this.halfWidth,
      this.halfHeight,
      this.halfLength
    )
      .setFriction(0.6)
      .setRestitution(0.1)
      .setCollisionGroups(packCollisionGroups(CollisionGroup.DYNAMIC_PROP, CollisionGroup.ALL));

    this.collider = physics.world.createCollider(colliderDesc, this.body);
  }

  public getPosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.currPos);
  }

  public getSpeedKmh(): number {
    return Math.abs(this.speed) * 3.6;
  }

  public setBraking(braking: boolean): void {
    if (this.braking !== braking) {
      this.braking = braking;
      this.model.setBraking(braking);
    }
  }

  public prepareStep(): void {
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
  }

  public commitKinematicTransform(): void {
    this.computeTransform(this.currPos, this.currQuat);
    this.body.setNextKinematicTranslation({
      x: this.currPos.x,
      y: this.currPos.y,
      z: this.currPos.z,
    });
    this.body.setNextKinematicRotation({
      x: this.currQuat.x,
      y: this.currQuat.y,
      z: this.currQuat.z,
      w: this.currQuat.w,
    });
  }

  public teleport(x: number, groundY: number, z: number, yaw: number): void {
    this.x = x;
    this.groundY = groundY;
    this.z = z;
    this.yaw = yaw;
    this.pitch = 0;
    this.speed = this.cruiseSpeed * 0.7;
    this.stuckTimer = 0;

    this.computeTransform(this.currPos, this.currQuat);
    this.prevPos.copy(this.currPos);
    this.prevQuat.copy(this.currQuat);
    this.root.position.copy(this.currPos);
    this.root.quaternion.copy(this.currQuat);

    this.body.setTranslation(
      { x: this.currPos.x, y: this.currPos.y, z: this.currPos.z },
      true
    );
    this.body.setRotation(
      { x: this.currQuat.x, y: this.currQuat.y, z: this.currQuat.z, w: this.currQuat.w },
      true
    );
  }

  public syncVisual(alpha: number): void {
    this.interpPos.lerpVectors(this.prevPos, this.currPos, alpha);
    this.interpQuat.slerpQuaternions(this.prevQuat, this.currQuat, alpha);
    this.root.position.copy(this.interpPos);
    this.root.quaternion.copy(this.interpQuat);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.physics.world.removeRigidBody(this.body);
    this.model.dispose();
  }

  private computeTransform(outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
    outPos.set(this.x, this.groundY + this.halfHeight, this.z);
    // Note: in Three.js YXZ order, negative pitch X lifts +Z nose up when climbing uphill.
    this.eulerScratch.set(-this.pitch, this.yaw, 0, 'YXZ');
    outQuat.setFromEuler(this.eulerScratch);
  }
}
