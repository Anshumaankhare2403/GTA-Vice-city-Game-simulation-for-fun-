import * as THREE from 'three';

export type PedestrianState = 'walk' | 'idle' | 'flee' | 'knocked';

/**
 * Reusable geometry and 1980s Miami outfit material pool shared across all
 * NPC pedestrians to minimize GPU memory and draw overhead.
 */
export class PedestrianSharedAssets {
  public readonly torsoGeo: THREE.BoxGeometry;
  public readonly headGeo: THREE.BoxGeometry;
  public readonly hairGeo: THREE.BoxGeometry;
  public readonly armGeo: THREE.BoxGeometry;
  public readonly legGeo: THREE.BoxGeometry;

  public readonly shirtMats: THREE.MeshStandardMaterial[];
  public readonly pantsMats: THREE.MeshStandardMaterial[];
  public readonly skinMats: THREE.MeshStandardMaterial[];
  public readonly hairMats: THREE.MeshStandardMaterial[];

  constructor() {
    this.torsoGeo = new THREE.BoxGeometry(0.42, 0.56, 0.24);
    this.headGeo = new THREE.BoxGeometry(0.26, 0.28, 0.26);
    this.hairGeo = new THREE.BoxGeometry(0.28, 0.09, 0.28);
    this.armGeo = new THREE.BoxGeometry(0.13, 0.50, 0.14);
    this.legGeo = new THREE.BoxGeometry(0.16, 0.76, 0.18);

    const shirtColors = [
      0xff4fa3, // Miami neon pink
      0x1ad1e6, // Ocean cyan
      0xfff1d0, // Cream linen suit
      0xff9b54, // Sunset coral
      0x6ee7b7, // Mint pastel
      0xfde047, // 80s yellow
      0xc084fc, // Lavender
      0xf8fafc, // Crisp white
    ];
    const pantsColors = [0x1e293b, 0xd6c7a9, 0x334155, 0x3b82f6, 0xf1f5f9];
    const skinColors = [0xf1c29b, 0xd99b72, 0xb8764c, 0x8d5534];
    const hairColors = [0x1c1719, 0x4a3122, 0xd4a448, 0x6b2d1b];

    this.shirtMats = shirtColors.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.7 })
    );
    this.pantsMats = pantsColors.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.82 })
    );
    this.skinMats = skinColors.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.72 })
    );
    this.hairMats = hairColors.map(
      (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.85 })
    );
  }

  public dispose(): void {
    this.torsoGeo.dispose();
    this.headGeo.dispose();
    this.hairGeo.dispose();
    this.armGeo.dispose();
    this.legGeo.dispose();

    for (const m of this.shirtMats) m.dispose();
    for (const m of this.pantsMats) m.dispose();
    for (const m of this.skinMats) m.dispose();
    for (const m of this.hairMats) m.dispose();
  }
}

/**
 * Single articulated Vice City NPC pedestrian with walking/fleeing animation,
 * obstacle avoidance, ground snapping, and vehicle knockdown recovery.
 */
export class Pedestrian {
  public readonly root = new THREE.Group();
  public readonly visual = new THREE.Group();

  public state: PedestrianState = 'walk';
  public yaw: number;
  public walkSpeed: number;
  public readonly runSpeed: number;
  public stateTimer = 0;

  public readonly velocity = new THREE.Vector3();
  private readonly leftArmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();

  private walkCycle = Math.random() * Math.PI * 2;
  private knockedTimer = 0;

  constructor(assets: PedestrianSharedAssets, seed: number, x: number, y: number, z: number) {
    this.yaw = ((seed * 1.618) % 1) * Math.PI * 2;
    this.walkSpeed = 1.45 + ((seed * 13) % 7) * 0.12;
    this.runSpeed = 5.4 + ((seed * 7) % 4) * 0.3;
    this.stateTimer = 2 + (seed % 5);

    this.root.position.set(x, y, z);
    this.root.add(this.visual);
    this.buildMesh(assets, seed);
  }

  public respawnAt(x: number, y: number, z: number, newYaw: number): void {
    this.root.position.set(x, y, z);
    this.visual.rotation.set(0, 0, 0);
    this.visual.position.set(0, 0, 0);
    this.yaw = newYaw;
    this.state = 'walk';
    this.stateTimer = 3 + Math.random() * 5;
    this.knockedTimer = 0;
    this.velocity.set(0, 0, 0);
  }

  public knockDown(impulseDirX: number, impulseDirZ: number, speedScale: number): void {
    if (this.state === 'knocked') return;
    this.state = 'knocked';
    this.knockedTimer = 2.6;
    const push = Math.min(9.5, Math.max(3.5, speedScale * 0.45));
    this.velocity.set(impulseDirX * push, 3.8, impulseDirZ * push);
  }

  public triggerFlee(awayX: number, awayZ: number): void {
    if (this.state === 'knocked') return;
    this.state = 'flee';
    this.stateTimer = 3.2;
    this.yaw = Math.atan2(awayX, awayZ);
  }

  public updateAnimation(dt: number, currentSpeed: number): void {
    if (this.state === 'knocked') {
      this.knockedTimer -= dt;
      this.velocity.y -= 18 * dt;
      this.root.position.addScaledVector(this.velocity, dt);
      this.visual.rotation.x = Math.min(Math.PI * 0.48, this.visual.rotation.x + dt * 7.5);
      this.velocity.x *= Math.max(0, 1 - 3.5 * dt);
      this.velocity.z *= Math.max(0, 1 - 3.5 * dt);

      if (this.knockedTimer <= 0) {
        this.state = 'walk';
        this.stateTimer = 4.0;
        this.visual.rotation.x = 0;
        this.velocity.set(0, 0, 0);
      }
      return;
    }

    // Smooth facing yaw
    let diff = this.yaw - this.visual.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.visual.rotation.y += diff * Math.min(1, 8 * dt);

    if (currentSpeed > 0.2) {
      this.walkCycle += dt * (2.2 + currentSpeed * 2.1);
      const amp = Math.min(0.85, 0.25 + currentSpeed * 0.1);
      const swing = Math.sin(this.walkCycle) * amp;

      this.leftLegPivot.rotation.x = swing;
      this.rightLegPivot.rotation.x = -swing;
      this.leftArmPivot.rotation.x = -swing * 0.85;
      this.rightArmPivot.rotation.x = swing * 0.85;
      this.visual.position.y = Math.abs(Math.cos(this.walkCycle)) * 0.04;
    } else {
      const relax = Math.min(1, 8 * dt);
      this.leftLegPivot.rotation.x *= 1 - relax;
      this.rightLegPivot.rotation.x *= 1 - relax;
      this.leftArmPivot.rotation.x *= 1 - relax;
      this.rightArmPivot.rotation.x *= 1 - relax;
      this.visual.position.y = 0;
    }
  }

  private buildMesh(assets: PedestrianSharedAssets, seed: number): void {
    const shirtMat = assets.shirtMats[seed % assets.shirtMats.length]!;
    const pantsMat = assets.pantsMats[(seed * 3) % assets.pantsMats.length]!;
    const skinMat = assets.skinMats[(seed * 5) % assets.skinMats.length]!;
    const hairMat = assets.hairMats[(seed * 7) % assets.hairMats.length]!;

    // Legs (hip at y = 0.76)
    this.leftLegPivot.position.set(-0.11, 0.76, 0);
    this.rightLegPivot.position.set(0.11, 0.76, 0);
    const lLeg = new THREE.Mesh(assets.legGeo, pantsMat);
    lLeg.position.y = -0.38;
    const rLeg = new THREE.Mesh(assets.legGeo, pantsMat);
    rLeg.position.y = -0.38;
    this.leftLegPivot.add(lLeg);
    this.rightLegPivot.add(rLeg);
    this.visual.add(this.leftLegPivot, this.rightLegPivot);

    // Torso
    const torso = new THREE.Mesh(assets.torsoGeo, shirtMat);
    torso.position.y = 1.04;
    torso.castShadow = true;
    this.visual.add(torso);

    // Head + hair
    const head = new THREE.Mesh(assets.headGeo, skinMat);
    head.position.y = 1.46;
    const hair = new THREE.Mesh(assets.hairGeo, hairMat);
    hair.position.set(0, 1.59, -0.01);
    this.visual.add(head, hair);

    // Arms (shoulder at y = 1.28)
    this.leftArmPivot.position.set(-0.29, 1.28, 0);
    this.rightArmPivot.position.set(0.29, 1.28, 0);
    const lArm = new THREE.Mesh(assets.armGeo, skinMat);
    lArm.position.y = -0.24;
    const rArm = new THREE.Mesh(assets.armGeo, skinMat);
    rArm.position.y = -0.24;
    this.leftArmPivot.add(lArm);
    this.rightArmPivot.add(rArm);
    this.visual.add(this.leftArmPivot, this.rightArmPivot);
  }
}
