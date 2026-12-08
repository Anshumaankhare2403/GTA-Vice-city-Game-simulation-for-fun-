import * as THREE from 'three';

/**
 * Articulated 3D placeholder character styled in classic 1980s Vice City attire
 * (cyan Hawaiian shirt, dark slacks, sunglasses) with procedural walk/sprint/jump motion.
 */
export class Player {
  public readonly root = new THREE.Group();
  public readonly visualRoot = new THREE.Group();

  public readonly capsuleHalfHeight = 0.48;
  public readonly capsuleRadius = 0.34;
  // Feet sit at local Y = -(halfHeight + radius) = -0.82 relative to capsule center.
  private readonly feetOffsetY = -(0.48 + 0.34);

  private readonly bodyGroup = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly leftArmPivot = new THREE.Group();
  private readonly rightArmPivot = new THREE.Group();
  private readonly leftLegPivot = new THREE.Group();
  private readonly rightLegPivot = new THREE.Group();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private walkCycle = 0;
  private targetYaw = Math.PI;

  constructor() {
    this.visualRoot.position.y = this.feetOffsetY;
    this.root.add(this.visualRoot);
    this.buildCharacterMesh();
  }

  public setFacingYaw(yaw: number, dt: number): void {
    this.targetYaw = yaw;
    let diff = this.targetYaw - this.visualRoot.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const turnAlpha = 1 - Math.exp(-14 * dt);
    this.visualRoot.rotation.y += diff * turnAlpha;
  }

  /**
   * Updates procedural arm/leg swing and torso bob based on movement speed and ground state.
   */
  public updateAnimation(dt: number, horizontalSpeed: number, grounded: boolean): void {
    if (!grounded) {
      // Airborne pose: slight knee bend and raised arms for balance.
      const airAlpha = 1 - Math.exp(-12 * dt);
      this.leftLegPivot.rotation.x += (0.35 - this.leftLegPivot.rotation.x) * airAlpha;
      this.rightLegPivot.rotation.x += (-0.25 - this.rightLegPivot.rotation.x) * airAlpha;
      this.leftArmPivot.rotation.x += (-0.45 - this.leftArmPivot.rotation.x) * airAlpha;
      this.rightArmPivot.rotation.x += (0.35 - this.rightArmPivot.rotation.x) * airAlpha;
      this.bodyGroup.position.y += (0 - this.bodyGroup.position.y) * airAlpha;
      return;
    }

    if (horizontalSpeed > 0.25) {
      const cycleRate = 1.6 + horizontalSpeed * 1.15;
      this.walkCycle += dt * cycleRate;
      const swingAmplitude = Math.min(0.85, 0.22 + horizontalSpeed * 0.065);
      const swing = Math.sin(this.walkCycle) * swingAmplitude;

      this.leftLegPivot.rotation.x = swing;
      this.rightLegPivot.rotation.x = -swing;
      this.leftArmPivot.rotation.x = -swing * 0.85;
      this.rightArmPivot.rotation.x = swing * 0.85;

      // Subtle vertical stride bob.
      this.bodyGroup.position.y = Math.abs(Math.cos(this.walkCycle)) * 0.055;
      this.headGroup.rotation.y = Math.sin(this.walkCycle * 0.5) * 0.04;
    } else {
      // Idle breathing settle.
      this.walkCycle += dt * 2.0;
      const idleAlpha = 1 - Math.exp(-10 * dt);
      this.leftLegPivot.rotation.x += (0 - this.leftLegPivot.rotation.x) * idleAlpha;
      this.rightLegPivot.rotation.x += (0 - this.rightLegPivot.rotation.x) * idleAlpha;
      this.leftArmPivot.rotation.x += (0 - this.leftArmPivot.rotation.x) * idleAlpha;
      this.rightArmPivot.rotation.x += (0 - this.rightArmPivot.rotation.x) * idleAlpha;
      this.bodyGroup.position.y = Math.sin(this.walkCycle) * 0.015;
      this.headGroup.rotation.y += (0 - this.headGroup.rotation.y) * idleAlpha;
    }
  }

  public dispose(): void {
    for (const geo of this.geometries) {
      geo.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose();
    }
    this.geometries.length = 0;
    this.materials.length = 0;
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private buildCharacterMesh(): void {
    const skinMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xe6ad83, roughness: 0.7 }));
    const shirtMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x16c5d8, roughness: 0.65 }));
    const pantsMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x243047, roughness: 0.8 }));
    const hairMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x1c1719, roughness: 0.85 }));
    const shoeMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf4f4f6, roughness: 0.5 }));
    const shadesMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x111118, metalness: 0.7, roughness: 0.2 })
    );

    // Legs (hip pivot at Y = 0.78 above feet)
    const upperLegGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.42, 0.2));
    const lowerLegGeo = this.trackGeo(new THREE.BoxGeometry(0.16, 0.34, 0.18));
    const shoeGeo = this.trackGeo(new THREE.BoxGeometry(0.17, 0.1, 0.28));

    const buildLeg = (pivot: THREE.Group, xOffset: number): void => {
      pivot.position.set(xOffset, 0.78, 0);

      const thigh = new THREE.Mesh(upperLegGeo, pantsMat);
      thigh.position.y = -0.21;
      thigh.castShadow = true;
      pivot.add(thigh);

      const shin = new THREE.Mesh(lowerLegGeo, pantsMat);
      shin.position.y = -0.56;
      shin.castShadow = true;
      pivot.add(shin);

      const shoe = new THREE.Mesh(shoeGeo, shoeMat);
      shoe.position.set(0, -0.73, 0.04);
      shoe.castShadow = true;
      pivot.add(shoe);

      this.visualRoot.add(pivot);
    };

    buildLeg(this.leftLegPivot, -0.13);
    buildLeg(this.rightLegPivot, 0.13);

    // Upper body group (torso + head + arms)
    this.visualRoot.add(this.bodyGroup);

    const torsoGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.56, 0.26));
    const torso = new THREE.Mesh(torsoGeo, shirtMat);
    torso.position.y = 1.08;
    torso.castShadow = true;
    torso.receiveShadow = true;
    this.bodyGroup.add(torso);

    // Collar accent
    const collarGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.08, 0.27));
    const collar = new THREE.Mesh(collarGeo, skinMat);
    collar.position.y = 1.36;
    this.bodyGroup.add(collar);

    // Head
    this.headGroup.position.set(0, 1.52, 0);
    const headGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.3, 0.28));
    const headMesh = new THREE.Mesh(headGeo, skinMat);
    headMesh.castShadow = true;
    this.headGroup.add(headMesh);

    const hairGeo = this.trackGeo(new THREE.BoxGeometry(0.3, 0.1, 0.3));
    const hair = new THREE.Mesh(hairGeo, hairMat);
    hair.position.set(0, 0.14, -0.01);
    hair.castShadow = true;
    this.headGroup.add(hair);

    const shadesGeo = this.trackGeo(new THREE.BoxGeometry(0.26, 0.07, 0.05));
    const shades = new THREE.Mesh(shadesGeo, shadesMat);
    shades.position.set(0, 0.03, 0.14);
    this.headGroup.add(shades);

    this.bodyGroup.add(this.headGroup);

    // Arms (shoulder pivot at Y = 1.3)
    const sleeveGeo = this.trackGeo(new THREE.BoxGeometry(0.15, 0.24, 0.16));
    const forearmGeo = this.trackGeo(new THREE.BoxGeometry(0.13, 0.3, 0.14));

    const buildArm = (pivot: THREE.Group, xOffset: number): void => {
      pivot.position.set(xOffset, 1.3, 0);

      const upper = new THREE.Mesh(sleeveGeo, shirtMat);
      upper.position.y = -0.12;
      upper.castShadow = true;
      pivot.add(upper);

      const lower = new THREE.Mesh(forearmGeo, skinMat);
      lower.position.y = -0.38;
      lower.castShadow = true;
      pivot.add(lower);

      this.bodyGroup.add(pivot);
    };

    buildArm(this.leftArmPivot, -0.32);
    buildArm(this.rightArmPivot, 0.32);
  }
}
