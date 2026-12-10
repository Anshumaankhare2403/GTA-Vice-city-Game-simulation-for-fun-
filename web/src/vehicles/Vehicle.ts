import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { InputManager } from '../engine/InputManager';
import { CollisionGroup, packCollisionGroups } from '../physics/Collision';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { CarCatalogEntry } from './CarCatalog';
import type { CarModel } from './CarModel';

export interface VehicleTelemetry {
  speedKmh: number;
  groundedWheels: number;
  occupied: boolean;
  flying: boolean;
}

/**
 * Simple drivable 3D car powered by Rapier3D's DynamicRayCastVehicleController,
 * with optional DeLorean hover-flight mode (road driving + 3D flight).
 */
export class Vehicle {
  public readonly id: string;
  public readonly displayName: string;
  public readonly flightCapable: boolean;
  public readonly root = new THREE.Group();
  public readonly model: CarModel;
  public readonly chassisBody: RAPIER.RigidBody;
  public readonly chassisCollider: RAPIER.Collider;
  public readonly controller: RAPIER.DynamicRayCastVehicleController;

  private readonly physics: PhysicsWorld;
  private readonly prevPosition = new THREE.Vector3();
  private readonly currPosition = new THREE.Vector3();
  private readonly prevQuaternion = new THREE.Quaternion();
  private readonly currQuaternion = new THREE.Quaternion();
  private readonly interpPos = new THREE.Vector3();
  private readonly interpQuat = new THREE.Quaternion();

  private readonly wheelRadius = 0.32;
  private readonly suspensionRestLength = 0.28;
  private readonly nominalSuspLength = 0.17;
  private readonly nominalRideHeight = 0.46;
  private readonly maxSteerRad = 0.44;
  private readonly engineForceMax: number;
  private readonly topSpeedMs: number;
  private readonly doorExitOffsetX: number;

  // Hover-flight state & reusable scratch objects (only used for flightCapable vehicles).
  private flying = false;
  private flightYaw = 0;
  private flightPitch = 0;
  private flightRoll = 0;
  private groundTouchTimer = 0;
  private readonly thrusterGroup: THREE.Group | null = null;
  private readonly thrusterGeo: THREE.BufferGeometry | null = null;
  private readonly thrusterMat: THREE.MeshStandardMaterial | null = null;
  private readonly thrusterLight: THREE.PointLight | null = null;
  private readonly scratchForward = new THREE.Vector3();
  private readonly scratchEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly scratchTargetQuat = new THREE.Quaternion();
  private readonly scratchCurrQuat = new THREE.Quaternion();
  private readonly scratchInvQuat = new THREE.Quaternion();

  private currentSteer = 0;
  private occupied = false;
  private disposed = false;

  constructor(
    physics: PhysicsWorld,
    model: CarModel,
    spec: CarCatalogEntry,
    spawnPos: { x: number; y: number; z: number },
    headingY = 0
  ) {
    this.physics = physics;
    this.model = model;
    this.id = spec.id;
    this.displayName = spec.name;
    this.flightCapable = spec.flightCapable === true;
    this.engineForceMax = spec.engineForce;
    this.topSpeedMs = spec.topSpeedKmh / 3.6;

    this.root.add(model.root);

    const dims = model.dimensions;
    const halfW = Math.max(0.75, Math.min(1.2, dims.width * 0.44));
    const halfL = Math.max(1.7, Math.min(2.7, dims.length * 0.44));
    const halfH = Math.max(0.24, Math.min(0.32, dims.height * 0.22));
    this.doorExitOffsetX = halfW + 1.15;

    const halfAngle = headingY * 0.5;
    this.flightYaw = headingY;

    const bodyDesc = physics.rapier.RigidBodyDesc.dynamic()
      .setTranslation(spawnPos.x, spawnPos.y, spawnPos.z)
      .setRotation({ x: 0, y: Math.sin(halfAngle), z: 0, w: Math.cos(halfAngle) })
      .setLinearDamping(0.18)
      .setAngularDamping(0.65)
      .setCanSleep(false);

    this.chassisBody = physics.world.createRigidBody(bodyDesc);

    const colliderDesc = physics.rapier.ColliderDesc.cuboid(halfW, halfH, halfL)
      .setTranslation(0, 0.22, 0)
      .setMass(spec.mass)
      .setFriction(0.05)
      .setRestitution(0.05)
      .setCollisionGroups(packCollisionGroups(CollisionGroup.DYNAMIC_PROP, CollisionGroup.ALL));

    this.chassisCollider = physics.world.createCollider(colliderDesc, this.chassisBody);

    this.controller = physics.world.createVehicleController(this.chassisBody);
    this.controller.indexUpAxis = 1;
    this.controller.setIndexForwardAxis = 2;

    const hardPointY = -this.nominalRideHeight + this.nominalSuspLength + this.wheelRadius;
    const trackHalfX = halfW * 0.88;
    const frontWheelZ = halfL * 0.65;
    const rearWheelZ = -halfL * 0.68;

    const wheelConfigs = [
      { x: trackHalfX, y: hardPointY, z: frontWheelZ, isFront: true },
      { x: -trackHalfX, y: hardPointY, z: frontWheelZ, isFront: true },
      { x: trackHalfX, y: hardPointY, z: rearWheelZ, isFront: false },
      { x: -trackHalfX, y: hardPointY, z: rearWheelZ, isFront: false },
    ];

    for (let i = 0; i < wheelConfigs.length; i++) {
      const wc = wheelConfigs[i]!;
      this.controller.addWheel(
        { x: wc.x, y: wc.y, z: wc.z },
        { x: 0, y: -1, z: 0 },
        { x: -1, y: 0, z: 0 },
        this.suspensionRestLength,
        this.wheelRadius
      );
      this.controller.setWheelSuspensionStiffness(i, 52);
      this.controller.setWheelSuspensionCompression(i, 4.8);
      this.controller.setWheelSuspensionRelaxation(i, 5.8);
      this.controller.setWheelMaxSuspensionTravel(i, 0.24);
      this.controller.setWheelMaxSuspensionForce(i, spec.mass * 24);
      this.controller.setWheelFrictionSlip(i, wc.isFront ? 2.6 : 2.35);
      this.controller.setWheelSideFrictionStiffness(i, 1.35);
    }

    if (this.flightCapable) {
      this.thrusterGroup = new THREE.Group();
      this.thrusterGeo = new THREE.CylinderGeometry(0.24, 0.3, 0.08, 12);
      this.thrusterMat = new THREE.MeshStandardMaterial({
        color: 0x00e5ff,
        emissive: 0x00e5ff,
        emissiveIntensity: 3.4,
        roughness: 0.2,
        metalness: 0.1,
      });
      for (const wc of wheelConfigs) {
        const pad = new THREE.Mesh(this.thrusterGeo, this.thrusterMat);
        pad.position.set(wc.x, -0.34, wc.z);
        this.thrusterGroup.add(pad);
      }
      this.thrusterLight = new THREE.PointLight(0x00e5ff, 0, 16, 1.5);
      this.thrusterLight.position.set(0, -0.35, 0);
      this.thrusterGroup.add(this.thrusterLight);
      this.thrusterGroup.visible = false;
      this.root.add(this.thrusterGroup);
    }

    this.prevPosition.set(spawnPos.x, spawnPos.y, spawnPos.z);
    this.currPosition.copy(this.prevPosition);
    this.prevQuaternion.set(0, Math.sin(halfAngle), 0, Math.cos(halfAngle));
    this.currQuaternion.copy(this.prevQuaternion);
    this.root.position.copy(this.currPosition);
    this.root.quaternion.copy(this.currQuaternion);
  }

  public isOccupied(): boolean {
    return this.occupied;
  }

  public isFlying(): boolean {
    return this.flying;
  }

  public setFlightMode(enabled: boolean): void {
    if (!this.flightCapable || this.flying === enabled) {
      return;
    }

    this.flying = enabled;
    this.groundTouchTimer = 0;

    if (enabled) {
      // Align flight yaw to current heading and disable gravity for smooth hovering.
      const r = this.chassisBody.rotation();
      this.scratchCurrQuat.set(r.x, r.y, r.z, r.w);
      this.scratchForward.set(0, 0, 1).applyQuaternion(this.scratchCurrQuat);
      this.flightYaw = Math.atan2(this.scratchForward.x, this.scratchForward.z);
      this.flightPitch = 0;
      this.flightRoll = 0;

      this.chassisBody.setGravityScale(0.0, true);
      this.chassisBody.setLinearDamping(1.35);
      this.chassisBody.setAngularDamping(6.0);

      const vel = this.chassisBody.linvel();
      if (vel.y < 4.5) {
        this.chassisBody.setLinvel({ x: vel.x, y: 4.5, z: vel.z }, true);
      }
      for (let i = 0; i < 4; i++) {
        this.controller.setWheelEngineForce(i, 0);
        this.controller.setWheelBrake(i, 0);
      }
    } else {
      this.chassisBody.setGravityScale(1.0, true);
      this.chassisBody.setLinearDamping(0.18);
      this.chassisBody.setAngularDamping(0.65);
    }

    if (this.thrusterGroup) {
      this.thrusterGroup.visible = enabled;
    }
    if (this.thrusterLight) {
      this.thrusterLight.intensity = enabled ? 6.0 : 0;
    }
  }

  public setOccupied(occupied: boolean): void {
    this.occupied = occupied;
    this.model.setHeadlights(occupied);
    if (!occupied) {
      if (this.flying) {
        this.setFlightMode(false);
      }
      for (let i = 0; i < 4; i++) {
        this.controller.setWheelEngineForce(i, 0);
        this.controller.setWheelBrake(i, 18);
      }
      this.model.setBraking(false);
    }
  }

  public getPosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.currPosition);
  }

  public getSpeedKmh(): number {
    if (this.flying) {
      const v = this.chassisBody.linvel();
      return Math.hypot(v.x, v.y, v.z) * 3.6;
    }
    return Math.abs(this.controller.currentVehicleSpeed()) * 3.6;
  }

  public getExitPosition(out = new THREE.Vector3()): THREE.Vector3 {
    const leftOffset = new THREE.Vector3(this.doorExitOffsetX, 0.45, 0.1).applyQuaternion(
      this.currQuaternion
    );
    return out.copy(this.currPosition).add(leftOffset);
  }

  public prepareStep(): void {
    this.prevPosition.copy(this.currPosition);
    this.prevQuaternion.copy(this.currQuaternion);
  }

  public fixedUpdate(dt: number, input: InputManager): void {
    if (
      this.occupied &&
      this.flightCapable &&
      !this.flying &&
      (input.isKeyDown('ShiftLeft') || input.isKeyDown('ShiftRight') || input.isKeyDown('KeyE'))
    ) {
      this.setFlightMode(true);
    }

    if (this.flying) {
      this.updateFlightPhysics(dt, input);
    } else {
      this.updateRoadPhysics(dt, input);
    }

    this.syncPhysicsState();
  }

  /**
   * Captures latest rigid-body transform after physics stepping so visual
   * interpolation and camera tracking reflect the current physics frame.
   */
  public syncPhysicsState(): void {
    const t = this.chassisBody.translation();
    const r = this.chassisBody.rotation();
    this.currPosition.set(t.x, t.y, t.z);
    this.currQuaternion.set(r.x, r.y, r.z, r.w);
  }

  private updateRoadPhysics(dt: number, input: InputManager): void {
    let throttle = 0;
    let steerInput = 0;
    let handbrake = false;

    if (this.occupied) {
      if (input.isKeyDown('KeyW')) throttle += 1;
      if (input.isKeyDown('KeyS')) throttle -= 1;
      if (input.isKeyDown('KeyA')) steerInput += 1;
      if (input.isKeyDown('KeyD')) steerInput -= 1;
      handbrake = input.isKeyDown('Space');
    }

    const forwardSpeed = this.controller.currentVehicleSpeed();
    const speedFactor = Math.min(1, Math.abs(forwardSpeed) / 36);
    const dynamicMaxSteer = this.maxSteerRad * (1 - speedFactor * 0.55);
    const targetSteer = steerInput * dynamicMaxSteer;
    this.currentSteer += (targetSteer - this.currentSteer) * Math.min(1, 10 * dt);

    this.controller.setWheelSteering(0, this.currentSteer);
    this.controller.setWheelSteering(1, this.currentSteer);

    let engineForce = 0;
    let brakeForce = 0;
    let isBrakingVisual = false;

    if (throttle > 0) {
      if (forwardSpeed < -1.2) {
        brakeForce = 42;
        isBrakingVisual = true;
      } else {
        engineForce = forwardSpeed < this.topSpeedMs ? throttle * this.engineForceMax : 0;
      }
    } else if (throttle < 0) {
      if (forwardSpeed > 1.2) {
        brakeForce = 48;
        isBrakingVisual = true;
      } else {
        engineForce = forwardSpeed > -16 ? throttle * (this.engineForceMax * 0.58) : 0;
        isBrakingVisual = true;
      }
    } else if (!this.occupied) {
      brakeForce = 24;
    } else {
      brakeForce = 1.5;
    }

    if (handbrake) {
      brakeForce = 55;
      isBrakingVisual = true;
      this.controller.setWheelFrictionSlip(2, 1.15);
      this.controller.setWheelFrictionSlip(3, 1.15);
    } else {
      this.controller.setWheelFrictionSlip(2, 2.35);
      this.controller.setWheelFrictionSlip(3, 2.35);
    }

    this.model.setBraking(isBrakingVisual);

    this.controller.setWheelEngineForce(0, 0);
    this.controller.setWheelEngineForce(1, 0);
    this.controller.setWheelEngineForce(2, engineForce);
    this.controller.setWheelEngineForce(3, engineForce);

    this.controller.setWheelBrake(0, handbrake ? 6 : brakeForce * 0.7);
    this.controller.setWheelBrake(1, handbrake ? 6 : brakeForce * 0.7);
    this.controller.setWheelBrake(2, handbrake ? 55 : brakeForce);
    this.controller.setWheelBrake(3, handbrake ? 55 : brakeForce);

    this.controller.updateVehicle(
      dt,
      this.physics.rapier.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      (collider) => collider.handle !== this.chassisCollider.handle
    );
  }

  private updateFlightPhysics(dt: number, input: InputManager): void {
    let throttle = 0;
    let steerInput = 0;
    let climbInput = 0;
    let hoverBrake = false;

    if (this.occupied) {
      if (input.isKeyDown('KeyW')) throttle += 1;
      if (input.isKeyDown('KeyS')) throttle -= 0.55;
      if (input.isKeyDown('KeyA')) steerInput += 1;
      if (input.isKeyDown('KeyD')) steerInput -= 1;
      if (input.isKeyDown('ShiftLeft') || input.isKeyDown('ShiftRight') || input.isKeyDown('KeyE')) {
        climbInput += 1;
      }
      if (input.isKeyDown('ControlLeft') || input.isKeyDown('ControlRight') || input.isKeyDown('KeyQ')) {
        climbInput -= 1;
      }
      hoverBrake = input.isKeyDown('Space');
    }

    this.model.setBraking(throttle < 0 || hoverBrake);

    // Smooth yaw turn & aerodynamic pitch/bank attitude stabilization.
    this.flightYaw += steerInput * 1.75 * dt;
    const desiredPitch = hoverBrake ? 0 : throttle * -0.11 + climbInput * 0.16;
    const desiredRoll = hoverBrake ? 0 : steerInput * -0.28;
    const attAlpha = Math.min(1, 7.0 * dt);
    this.flightPitch += (desiredPitch - this.flightPitch) * attAlpha;
    this.flightRoll += (desiredRoll - this.flightRoll) * attAlpha;

    this.scratchEuler.set(-this.flightPitch, this.flightYaw, this.flightRoll, 'YXZ');
    this.scratchTargetQuat.setFromEuler(this.scratchEuler);

    const r = this.chassisBody.rotation();
    this.scratchCurrQuat.set(r.x, r.y, r.z, r.w);
    this.scratchInvQuat.copy(this.scratchCurrQuat).invert();
    this.scratchTargetQuat.multiply(this.scratchInvQuat);
    if (this.scratchTargetQuat.w < 0) {
      this.scratchTargetQuat.set(
        -this.scratchTargetQuat.x,
        -this.scratchTargetQuat.y,
        -this.scratchTargetQuat.z,
        -this.scratchTargetQuat.w
      );
    }

    this.chassisBody.setAngvel(
      {
        x: this.scratchTargetQuat.x * 18,
        y: this.scratchTargetQuat.y * 18,
        z: this.scratchTargetQuat.z * 18,
      },
      true
    );

    // Thrust & altitude velocity servo (uses impulses so wall/building collisions stay solid).
    const maxAirSpeed = Math.max(this.topSpeedMs, 58); // ~209 km/h flight cruise
    const fwdX = Math.sin(this.flightYaw);
    const fwdZ = Math.cos(this.flightYaw);

    let desiredVx = hoverBrake ? 0 : fwdX * throttle * maxAirSpeed;
    let desiredVz = hoverBrake ? 0 : fwdZ * throttle * maxAirSpeed;
    let desiredVy = hoverBrake ? 0 : climbInput > 0 ? climbInput * 19 : climbInput * 16;

    const t = this.chassisBody.translation();
    if (t.y > 220 && desiredVy > 0) {
      desiredVy = 0;
    }

    const currVel = this.chassisBody.linvel();
    const mass = this.chassisBody.mass() || 1420;
    const servoGain = Math.min(1, (hoverBrake ? 9.5 : 5.2) * dt);

    this.chassisBody.applyImpulse(
      {
        x: (desiredVx - currVel.x) * mass * servoGain,
        y: (desiredVy - currVel.y) * mass * servoGain,
        z: (desiredVz - currVel.z) * mass * servoGain,
      },
      true
    );

    // Touching down while holding descend (Q/CTRL) seamlessly transitions back to Road Mode.
    if (climbInput < 0 && Math.abs(currVel.y) < 1.2) {
      const groundHit = this.physics.castRay(
        { x: t.x, y: t.y, z: t.z },
        { x: 0, y: -1, z: 0 },
        1.1,
        this.chassisCollider.handle
      );
      if (groundHit) {
        this.groundTouchTimer += dt;
        if (this.groundTouchTimer > 0.35) {
          this.setFlightMode(false);
        }
      } else {
        this.groundTouchTimer = 0;
      }
    } else {
      this.groundTouchTimer = 0;
    }
  }

  public syncVisual(alpha: number): void {
    this.interpPos.lerpVectors(this.prevPosition, this.currPosition, alpha);
    this.interpQuat.slerpQuaternions(this.prevQuaternion, this.currQuaternion, alpha);
    this.root.position.copy(this.interpPos);
    this.root.quaternion.copy(this.interpQuat);
  }

  public getTelemetry(): VehicleTelemetry {
    let groundedWheels = 0;
    if (!this.flying) {
      for (let i = 0; i < 4; i++) {
        if (this.controller.wheelIsInContact(i)) groundedWheels += 1;
      }
    }
    return {
      speedKmh: this.getSpeedKmh(),
      groundedWheels,
      occupied: this.occupied,
      flying: this.flying,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.physics.world.removeVehicleController(this.controller);
    this.physics.world.removeRigidBody(this.chassisBody);
    this.thrusterGeo?.dispose();
    this.thrusterMat?.dispose();
    this.thrusterLight?.dispose();
    this.model.dispose();
  }
}
