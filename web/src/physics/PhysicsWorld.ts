import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CollisionGroup, castWorldRay, packCollisionGroups, type RaycastHit } from './Collision';

export interface StaticBoxParams {
  position: { x: number; y: number; z: number };
  halfExtents: { x: number; y: number; z: number };
  rotationY?: number;
  rotation?: { x: number; y: number; z: number };
  friction?: number;
  restitution?: number;
  collisionGroup?: number;
}

export interface DynamicBodyRecord {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  object3D: THREE.Object3D;
  prevPosition: THREE.Vector3;
  currPosition: THREE.Vector3;
  prevQuaternion: THREE.Quaternion;
  currQuaternion: THREE.Quaternion;
}

export interface KinematicCharacterHandle {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  controller: RAPIER.KinematicCharacterController;
  prevPosition: THREE.Vector3;
  currPosition: THREE.Vector3;
}

/**
 * Wraps the Rapier3D WASM world, static/dynamic rigid bodies, character controller,
 * collision queries, and fixed-step transform interpolation.
 */
export class PhysicsWorld {
  public readonly rapier: typeof RAPIER;
  public readonly world: RAPIER.World;

  private readonly dynamicBodies: DynamicBodyRecord[] = [];
  private readonly characterHandles: KinematicCharacterHandle[] = [];
  private readonly interpPosition = new THREE.Vector3();
  private readonly interpQuaternion = new THREE.Quaternion();

  private staticBodyCount = 0;
  private disposed = false;

  private constructor(rapier: typeof RAPIER, world: RAPIER.World) {
    this.rapier = rapier;
    this.world = world;
  }

  public static async create(gravityY = -20): Promise<PhysicsWorld> {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: gravityY, z: 0 });
    return new PhysicsWorld(RAPIER, world);
  }

  /**
   * Creates the main static ground plane collider at the given Y level.
   */
  public createGroundPlane(halfWidth: number, halfDepth: number, y = 0): RAPIER.RigidBody {
    const bodyDesc = this.rapier.RigidBodyDesc.fixed().setTranslation(0, y - 0.5, 0);
    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = this.rapier.ColliderDesc.cuboid(halfWidth, 0.5, halfDepth)
      .setFriction(0.85)
      .setRestitution(0.0)
      .setCollisionGroups(packCollisionGroups(CollisionGroup.WORLD, CollisionGroup.ALL));
    this.world.createCollider(colliderDesc, body);
    this.staticBodyCount += 1;
    return body;
  }

  /**
   * Creates a static box obstacle (building, sidewalk curb, seawall, etc.).
   */
  public createStaticBox(params: StaticBoxParams): {
    body: RAPIER.RigidBody;
    collider: RAPIER.Collider;
  } {
    const bodyDesc = this.rapier.RigidBodyDesc.fixed().setTranslation(
      params.position.x,
      params.position.y,
      params.position.z
    );

    if (params.rotation) {
      const q = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(params.rotation.x, params.rotation.y, params.rotation.z, 'YXZ')
      );
      bodyDesc.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    } else if (params.rotationY) {
      const halfAngle = params.rotationY * 0.5;
      bodyDesc.setRotation({
        x: 0,
        y: Math.sin(halfAngle),
        z: 0,
        w: Math.cos(halfAngle),
      });
    }

    const body = this.world.createRigidBody(bodyDesc);
    const group = params.collisionGroup ?? CollisionGroup.WORLD;
    const colliderDesc = this.rapier.ColliderDesc.cuboid(
      params.halfExtents.x,
      params.halfExtents.y,
      params.halfExtents.z
    )
      .setFriction(params.friction ?? 0.75)
      .setRestitution(params.restitution ?? 0.05)
      .setCollisionGroups(packCollisionGroups(group, CollisionGroup.ALL));

    const collider = this.world.createCollider(colliderDesc, body);
    this.staticBodyCount += 1;
    return { body, collider };
  }

  /**
   * Creates a static vertical cylinder collider (useful for palm tree trunks & poles).
   */
  public createStaticCylinder(
    x: number,
    y: number,
    z: number,
    halfHeight: number,
    radius: number
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const bodyDesc = this.rapier.RigidBodyDesc.fixed().setTranslation(x, y, z);
    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = this.rapier.ColliderDesc.cylinder(halfHeight, radius)
      .setFriction(0.6)
      .setCollisionGroups(packCollisionGroups(CollisionGroup.WORLD, CollisionGroup.ALL));
    const collider = this.world.createCollider(colliderDesc, body);
    this.staticBodyCount += 1;
    return { body, collider };
  }

  /**
   * Creates a static triangle mesh collider for imported GLB world geometry.
   */
  public createStaticTrimesh(
    vertices: Float32Array,
    indices: Uint32Array,
    collisionGroup: number = CollisionGroup.WORLD
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const bodyDesc = this.rapier.RigidBodyDesc.fixed();
    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = this.rapier.ColliderDesc.trimesh(vertices, indices)
      .setFriction(0.8)
      .setRestitution(0.0)
      .setCollisionGroups(packCollisionGroups(collisionGroup, CollisionGroup.ALL));
    const collider = this.world.createCollider(colliderDesc, body);
    this.staticBodyCount += 1;
    return { body, collider };
  }

  /**
   * Creates a dynamic rigid body synchronized to a Three.js Object3D.
   */
  public createDynamicBox(
    object3D: THREE.Object3D,
    halfExtents: { x: number; y: number; z: number },
    mass = 15,
    restitution = 0.25
  ): DynamicBodyRecord {
    const bodyDesc = this.rapier.RigidBodyDesc.dynamic()
      .setTranslation(object3D.position.x, object3D.position.y, object3D.position.z)
      .setLinearDamping(0.35)
      .setAngularDamping(0.5);
    const body = this.world.createRigidBody(bodyDesc);

    const colliderDesc = this.rapier.ColliderDesc.cuboid(
      halfExtents.x,
      halfExtents.y,
      halfExtents.z
    )
      .setMass(mass)
      .setFriction(0.7)
      .setRestitution(restitution)
      .setCollisionGroups(packCollisionGroups(CollisionGroup.DYNAMIC_PROP, CollisionGroup.ALL));
    const collider = this.world.createCollider(colliderDesc, body);

    const record: DynamicBodyRecord = {
      body,
      collider,
      object3D,
      prevPosition: object3D.position.clone(),
      currPosition: object3D.position.clone(),
      prevQuaternion: object3D.quaternion.clone(),
      currQuaternion: object3D.quaternion.clone(),
    };
    this.dynamicBodies.push(record);
    return record;
  }

  /**
   * Creates a dynamic sphere rigid body synchronized to a Three.js Object3D.
   */
  public createDynamicSphere(
    object3D: THREE.Object3D,
    radius: number,
    mass = 4,
    restitution = 0.65
  ): DynamicBodyRecord {
    const bodyDesc = this.rapier.RigidBodyDesc.dynamic()
      .setTranslation(object3D.position.x, object3D.position.y, object3D.position.z)
      .setLinearDamping(0.25)
      .setAngularDamping(0.35);
    const body = this.world.createRigidBody(bodyDesc);

    const colliderDesc = this.rapier.ColliderDesc.ball(radius)
      .setMass(mass)
      .setFriction(0.5)
      .setRestitution(restitution)
      .setCollisionGroups(packCollisionGroups(CollisionGroup.DYNAMIC_PROP, CollisionGroup.ALL));
    const collider = this.world.createCollider(colliderDesc, body);

    const record: DynamicBodyRecord = {
      body,
      collider,
      object3D,
      prevPosition: object3D.position.clone(),
      currPosition: object3D.position.clone(),
      prevQuaternion: object3D.quaternion.clone(),
      currQuaternion: object3D.quaternion.clone(),
    };
    this.dynamicBodies.push(record);
    return record;
  }

  /**
   * Creates a kinematic position-based capsule body paired with Rapier's
   * KinematicCharacterController for smooth sliding, slope handling, and autostep.
   */
  public createKinematicCharacter(
    position: { x: number; y: number; z: number },
    halfHeight: number,
    radius: number
  ): KinematicCharacterHandle {
    const bodyDesc = this.rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(
      position.x,
      position.y,
      position.z
    );
    const body = this.world.createRigidBody(bodyDesc);

    const colliderDesc = this.rapier.ColliderDesc.capsule(halfHeight, radius)
      .setFriction(0.0)
      .setRestitution(0.0)
      .setCollisionGroups(
        packCollisionGroups(
          CollisionGroup.PLAYER,
          CollisionGroup.WORLD | CollisionGroup.DYNAMIC_PROP
        )
      );
    const collider = this.world.createCollider(colliderDesc, body);

    const controller = this.world.createCharacterController(0.02);
    controller.setUp({ x: 0, y: 1, z: 0 });
    controller.setSlideEnabled(true);
    controller.setMaxSlopeClimbAngle((48 * Math.PI) / 180);
    controller.setMinSlopeSlideAngle((52 * Math.PI) / 180);
    controller.enableAutostep(0.35, 0.25, true);
    controller.enableSnapToGround(0.22);
    controller.setApplyImpulsesToDynamicBodies(true);
    controller.setCharacterMass(75);

    const handle: KinematicCharacterHandle = {
      body,
      collider,
      controller,
      prevPosition: new THREE.Vector3(position.x, position.y, position.z),
      currPosition: new THREE.Vector3(position.x, position.y, position.z),
    };
    this.characterHandles.push(handle);
    return handle;
  }

  /**
   * Snapshots previous transforms before stepping the simulation so rendering
   * can interpolate smoothly between fixed physics frames.
   */
  public prepareStep(): void {
    for (let i = 0; i < this.dynamicBodies.length; i++) {
      const rec = this.dynamicBodies[i]!;
      rec.prevPosition.copy(rec.currPosition);
      rec.prevQuaternion.copy(rec.currQuaternion);
    }

    for (let i = 0; i < this.characterHandles.length; i++) {
      const ch = this.characterHandles[i]!;
      ch.prevPosition.copy(ch.currPosition);
    }
  }

  /**
   * Advances Rapier simulation by one fixed timestep and records latest transforms.
   */
  public step(fixedDt: number): void {
    this.world.timestep = fixedDt;
    this.world.step();

    for (let i = 0; i < this.dynamicBodies.length; i++) {
      const rec = this.dynamicBodies[i]!;
      const t = rec.body.translation();
      const r = rec.body.rotation();
      rec.currPosition.set(t.x, t.y, t.z);
      rec.currQuaternion.set(r.x, r.y, r.z, r.w);
    }

    for (let i = 0; i < this.characterHandles.length; i++) {
      const ch = this.characterHandles[i]!;
      const t = ch.body.translation();
      ch.currPosition.set(t.x, t.y, t.z);
    }
  }

  /**
   * Synchronizes dynamic Three.js meshes using interpolation factor alpha in [0, 1].
   */
  public syncDynamicTransforms(alpha: number): void {
    for (let i = 0; i < this.dynamicBodies.length; i++) {
      const rec = this.dynamicBodies[i]!;
      this.interpPosition.lerpVectors(rec.prevPosition, rec.currPosition, alpha);
      this.interpQuaternion.slerpQuaternions(rec.prevQuaternion, rec.currQuaternion, alpha);
      rec.object3D.position.copy(this.interpPosition);
      rec.object3D.quaternion.copy(this.interpQuaternion);
    }
  }

  /**
   * Casts a ray into the physics world (used by camera collision avoidance, etc.).
   */
  public castRay(
    origin: { x: number; y: number; z: number },
    direction: { x: number; y: number; z: number },
    maxDistance: number,
    excludeColliderHandle?: number
  ): RaycastHit | null {
    return castWorldRay(
      this.rapier,
      this.world,
      origin,
      direction,
      maxDistance,
      excludeColliderHandle,
      packCollisionGroups(CollisionGroup.ALL, CollisionGroup.WORLD)
    );
  }

  /**
   * Casts a ray strictly against sidewalk/footpath colliders tagged with CollisionGroup.FOOTPATH.
   */
  public castFootpathRay(
    origin: { x: number; y: number; z: number },
    direction: { x: number; y: number; z: number },
    maxDistance: number,
    excludeColliderHandle?: number
  ): RaycastHit | null {
    return castWorldRay(
      this.rapier,
      this.world,
      origin,
      direction,
      maxDistance,
      excludeColliderHandle,
      packCollisionGroups(CollisionGroup.ALL, CollisionGroup.FOOTPATH)
    );
  }

  /**
   * Casts a ray strictly against drivable road/bridge colliders tagged with CollisionGroup.ROAD.
   */
  public castRoadRay(
    origin: { x: number; y: number; z: number },
    direction: { x: number; y: number; z: number },
    maxDistance: number,
    excludeColliderHandle?: number
  ): RaycastHit | null {
    return castWorldRay(
      this.rapier,
      this.world,
      origin,
      direction,
      maxDistance,
      excludeColliderHandle,
      packCollisionGroups(CollisionGroup.ALL, CollisionGroup.ROAD)
    );
  }

  public getStats(): {
    rigidBodies: number;
    colliders: number;
    staticBodies: number;
    dynamicBodies: number;
  } {
    return {
      rigidBodies: this.world.bodies.len(),
      colliders: this.world.colliders.len(),
      staticBodies: this.staticBodyCount,
      dynamicBodies: this.dynamicBodies.length,
    };
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const ch of this.characterHandles) {
      this.world.removeCharacterController(ch.controller);
    }
    this.characterHandles.length = 0;
    this.dynamicBodies.length = 0;
    this.world.free();
  }
}
