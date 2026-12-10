import * as THREE from 'three';
import type { ThirdPersonCamera } from '../engine/Camera';
import type { InputManager } from '../engine/InputManager';
import type { KinematicCharacterHandle, PhysicsWorld } from '../physics/PhysicsWorld';
import type { Player } from './Player';

export interface PlayerMotionState {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  horizontalSpeed: number;
  grounded: boolean;
  sprinting: boolean;
  collisionsLastStep: number;
}

/**
 * Controls player movement, sprinting, jumping, gravity, and Rapier capsule
 * collision resolution inside the fixed-timestep physics loop.
 */
export class PlayerController {
  public readonly handle: KinematicCharacterHandle;
  public readonly player: Player;

  private readonly walkSpeed = 6.2;
  private readonly sprintSpeed = 10.8;
  private readonly groundAcceleration = 42.0;
  private readonly airAcceleration = 16.0;
  private readonly jumpSpeed = 8.8;
  private readonly gravity = -20.0;
  private readonly coyoteTimeMax = 0.12;
  private readonly jumpBufferMax = 0.12;

  private verticalVelocity = 0;
  private grounded = false;
  private sprinting = false;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private collisionsLastStep = 0;

  private readonly horizontalVelocity = new THREE.Vector3();
  private readonly desiredVelocity = new THREE.Vector3();
  private readonly camForward = new THREE.Vector3();
  private readonly camRight = new THREE.Vector3();
  private readonly moveDirection = new THREE.Vector3();
  private readonly totalVelocity = new THREE.Vector3();
  private readonly interpolatedPos = new THREE.Vector3();

  public readonly state: PlayerMotionState;

  constructor(
    player: Player,
    physics: PhysicsWorld,
    spawnPosition = { x: 28, y: 1.2, z: 18 }
  ) {
    this.player = player;
    this.handle = physics.createKinematicCharacter(
      spawnPosition,
      player.capsuleHalfHeight,
      player.capsuleRadius
    );

    this.player.root.position.set(spawnPosition.x, spawnPosition.y, spawnPosition.z);

    this.state = {
      position: new THREE.Vector3(spawnPosition.x, spawnPosition.y, spawnPosition.z),
      velocity: this.totalVelocity,
      horizontalSpeed: 0,
      grounded: false,
      sprinting: false,
      collisionsLastStep: 0,
    };
  }

  /**
   * Moves the player immediately to a target world coordinate and resets momentum.
   */
  public teleport(x: number, y: number, z: number): void {
    this.handle.body.setTranslation({ x, y, z }, true);
    this.handle.prevPosition.set(x, y, z);
    this.handle.currPosition.set(x, y, z);
    this.player.root.position.set(x, y, z);
    this.state.position.set(x, y, z);
    this.horizontalVelocity.set(0, 0, 0);
    this.verticalVelocity = 0;
  }

  public setActive(active: boolean): void {
    this.player.root.visible = active;
    this.handle.collider.setEnabled(active);
  }

  /**
   * Executes one fixed-timestep physics movement update.
   */
  public fixedUpdate(dt: number, input: InputManager, camera: ThirdPersonCamera): void {
    // Gather WASD input axes.
    let forwardInput = 0;
    let rightInput = 0;
    if (input.isKeyDown('KeyW')) forwardInput += 1;
    if (input.isKeyDown('KeyS')) forwardInput -= 1;
    if (input.isKeyDown('KeyD')) rightInput += 1;
    if (input.isKeyDown('KeyA')) rightInput -= 1;

    this.sprinting =
      (input.isKeyDown('ShiftLeft') || input.isKeyDown('ShiftRight')) &&
      (forwardInput !== 0 || rightInput !== 0);

    if (input.wasKeyPressed('Space')) {
      this.jumpBufferTimer = this.jumpBufferMax;
    } else {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }

    if (this.grounded) {
      this.coyoteTimer = this.coyoteTimeMax;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    // Build camera-relative movement vector on the XZ plane.
    camera.getForwardFlat(this.camForward);
    camera.getRightFlat(this.camRight);
    this.moveDirection
      .set(0, 0, 0)
      .addScaledVector(this.camForward, forwardInput)
      .addScaledVector(this.camRight, rightInput);

    const hasMoveInput = this.moveDirection.lengthSq() > 1e-6;
    if (hasMoveInput) {
      this.moveDirection.normalize();
      const targetSpeed = this.sprinting ? this.sprintSpeed : this.walkSpeed;
      this.desiredVelocity.copy(this.moveDirection).multiplyScalar(targetSpeed);
    } else {
      this.desiredVelocity.set(0, 0, 0);
    }

    const accel = this.grounded ? this.groundAcceleration : this.airAcceleration;
    const blend = Math.min(1, accel * dt);
    this.horizontalVelocity.lerp(this.desiredVelocity, blend);

    // Jump execution (coyote time + input buffer).
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.verticalVelocity = this.jumpSpeed;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
    }

    // Apply gravity.
    if (this.grounded && this.verticalVelocity <= 0) {
      // Gentle downward stickiness so slopes/autostep remain grounded cleanly.
      this.verticalVelocity = -2.0;
    } else {
      this.verticalVelocity = Math.max(-45, this.verticalVelocity + this.gravity * dt);
    }

    const desiredDelta = {
      x: this.horizontalVelocity.x * dt,
      y: this.verticalVelocity * dt,
      z: this.horizontalVelocity.z * dt,
    };

    this.handle.controller.computeColliderMovement(this.handle.collider, desiredDelta);
    const corrected = this.handle.controller.computedMovement();
    this.grounded = this.handle.controller.computedGrounded();
    this.collisionsLastStep = this.handle.controller.numComputedCollisions();

    // Prevent upward velocity buildup if hitting a ceiling.
    if (!this.grounded && this.verticalVelocity > 0 && corrected.y < desiredDelta.y * 0.35) {
      this.verticalVelocity = 0;
    }

    const current = this.handle.body.translation();
    this.handle.body.setNextKinematicTranslation({
      x: current.x + corrected.x,
      y: current.y + corrected.y,
      z: current.z + corrected.z,
    });

    // Update exposed motion telemetry.
    const actualVx = corrected.x / dt;
    const actualVy = corrected.y / dt;
    const actualVz = corrected.z / dt;
    this.totalVelocity.set(actualVx, actualVy, actualVz);
    this.state.horizontalSpeed = Math.hypot(actualVx, actualVz);
    this.state.grounded = this.grounded;
    this.state.sprinting = this.sprinting;
    this.state.collisionsLastStep = this.collisionsLastStep;
  }

  /**
   * Synchronizes the player's Three.js visual transform using physics interpolation
   * and updates procedural character animations.
   */
  public syncVisual(alpha: number, dt: number): void {
    this.interpolatedPos.lerpVectors(this.handle.prevPosition, this.handle.currPosition, alpha);
    this.player.root.position.copy(this.interpolatedPos);
    this.state.position.copy(this.interpolatedPos);

    if (this.state.horizontalSpeed > 0.35) {
      const targetYaw = Math.atan2(this.horizontalVelocity.x, this.horizontalVelocity.z);
      this.player.setFacingYaw(targetYaw, dt);
    }

    this.player.updateAnimation(dt, this.state.horizontalSpeed, this.state.grounded);
  }
}
