import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { WORLD_CONFIG, type Bounds2D } from './WorldConfig';

export interface StuntJumpZone {
  id: string;
  name: string;
  district: string;
  launchBounds: Bounds2D;
  landingTarget: { x: number; y: number; z: number };
  rewardCash: number;
}

export interface StuntRampSpec {
  id: string;
  name: string;
  district: string;
  x: number;
  z: number;
  width: number;
  height: number;
  length: number;
  rotationY: number;
  neonColor: number;
  rewardCash: number;
}

/**
 * Generates elevated inter-district bridges with smooth inclined approaches,
 * concrete piers, guardrails, and stunt ramps with exact inclined Rapier colliders.
 */
export class Bridges {
  public readonly group = new THREE.Group();
  public readonly stuntJumpZones: StuntJumpZone[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  public build(physics: PhysicsWorld): void {
    const cfg = WORLD_CONFIG.bridges;

    // 1. North Bay Causeway Bridge (connects Ocean Beach X=102 <-> Downtown X=-42 at Z=-120).
    this.buildCausewayBridge(physics, {
      z: cfg.northBridgeZ,
      westX: cfg.westAnchorX,
      eastX: cfg.eastAnchorX,
      deckHeight: cfg.deckHeight,
      width: cfg.width,
      neonColor: WORLD_CONFIG.palette.neonPink,
    });

    // 2. South Harbor Causeway Bridge (connects South Ocean Beach X=102 <-> Harbor/Downtown X=-42 at Z=+160).
    this.buildCausewayBridge(physics, {
      z: cfg.southBridgeZ,
      westX: cfg.westAnchorX,
      eastX: cfg.eastAnchorX,
      deckHeight: cfg.deckHeight,
      width: cfg.width,
      neonColor: WORLD_CONFIG.palette.neonCyan,
    });

    // 3. Stunt Ramps & Jump Platforms across all three districts.
    const ramps: StuntRampSpec[] = [
      {
        id: 'stunt_ocean_drive',
        name: 'Ocean Drive Sunset Launch',
        district: 'ocean_beach',
        x: 358,
        z: -56,
        width: 5.5,
        height: 2.4,
        length: 11,
        rotationY: 0,
        neonColor: WORLD_CONFIG.palette.neonPink,
        rewardCash: 500,
      },
      {
        id: 'stunt_boardwalk_beach',
        name: 'Boardwalk Sand Leap',
        district: 'ocean_beach',
        x: 398,
        z: 36,
        width: 5.5,
        height: 2.2,
        length: 10,
        rotationY: Math.PI * 0.5,
        neonColor: WORLD_CONFIG.palette.neonCyan,
        rewardCash: 600,
      },
      {
        id: 'stunt_downtown_plaza',
        name: 'Downtown Financial Flyover',
        district: 'downtown',
        x: -240,
        z: -120,
        width: 6.5,
        height: 2.8,
        length: 12,
        rotationY: Math.PI * 0.5,
        neonColor: WORLD_CONFIG.palette.neonGold,
        rewardCash: 750,
      },
      {
        id: 'stunt_harbor_dock',
        name: 'Harbor Container Jump',
        district: 'industrial_harbor',
        x: -115,
        z: 365,
        width: 6.0,
        height: 2.5,
        length: 11,
        rotationY: 0,
        neonColor: WORLD_CONFIG.palette.neonCyan,
        rewardCash: 800,
      },
    ];

    for (const ramp of ramps) {
      this.buildStuntRamp(physics, ramp);
    }

    // Elevated stunt landing / observation platform near Harbor Yard.
    this.buildJumpPlatform(physics, -115, 344, 14, 1.8, 10, WORLD_CONFIG.palette.neonPink);
  }

  private buildCausewayBridge(
    physics: PhysicsWorld,
    params: {
      z: number;
      westX: number;
      eastX: number;
      deckHeight: number;
      width: number;
      neonColor: number;
    }
  ): void {
    const { z, westX, eastX, deckHeight, width, neonColor } = params;
    const totalSpan = eastX - westX; // 144m
    const rampRun = 42;
    const flatSpan = totalSpan - rampRun * 2; // 60m
    const midX = (westX + eastX) * 0.5;
    const deckThickness = 0.8;

    const asphaltMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2b2e3d, roughness: 0.72 })
    );
    const concreteMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xc8c4cf, roughness: 0.78 })
    );
    const neonMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: neonColor,
        emissive: neonColor,
        emissiveIntensity: 1.8,
        roughness: 0.25,
      })
    );

    // Center elevated flat span.
    const flatGeo = this.trackGeo(new THREE.BoxGeometry(flatSpan, deckThickness, width));
    const flatMesh = new THREE.Mesh(flatGeo, asphaltMat);
    flatMesh.position.set(midX, deckHeight - deckThickness * 0.5, z);
    flatMesh.castShadow = true;
    flatMesh.receiveShadow = true;
    this.group.add(flatMesh);

    physics.createStaticBox({
      position: { x: midX, y: deckHeight - deckThickness * 0.5, z },
      halfExtents: { x: flatSpan * 0.5, y: deckThickness * 0.5, z: width * 0.5 },
    });

    // Centerline stripe along flat span.
    const stripeGeo = this.trackGeo(new THREE.BoxGeometry(flatSpan, 0.03, 0.35));
    const stripeMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf5c542 }));
    const stripeMesh = new THREE.Mesh(stripeGeo, stripeMat);
    stripeMesh.position.set(midX, deckHeight + 0.02, z);
    this.group.add(stripeMesh);

    // Inclined approaches (west rising +X, east descending +X).
    const rampAngle = Math.atan2(deckHeight, rampRun);
    const rampHyp = Math.hypot(rampRun, deckHeight);
    const rampGeo = this.trackGeo(new THREE.BoxGeometry(rampHyp, deckThickness, width));

    const westRampX = westX + rampRun * 0.5;
    const eastRampX = eastX - rampRun * 0.5;
    const rampY = deckHeight * 0.5 - deckThickness * 0.5;

    const westRamp = new THREE.Mesh(rampGeo, asphaltMat);
    westRamp.position.set(westRampX, rampY, z);
    westRamp.rotation.z = rampAngle;
    westRamp.castShadow = true;
    westRamp.receiveShadow = true;
    this.group.add(westRamp);

    physics.createStaticBox({
      position: { x: westRampX, y: rampY, z },
      halfExtents: { x: rampHyp * 0.5, y: deckThickness * 0.5, z: width * 0.5 },
      rotation: { x: 0, y: 0, z: rampAngle },
    });

    const eastRamp = new THREE.Mesh(rampGeo, asphaltMat);
    eastRamp.position.set(eastRampX, rampY, z);
    eastRamp.rotation.z = -rampAngle;
    eastRamp.castShadow = true;
    eastRamp.receiveShadow = true;
    this.group.add(eastRamp);

    physics.createStaticBox({
      position: { x: eastRampX, y: rampY, z },
      halfExtents: { x: rampHyp * 0.5, y: deckThickness * 0.5, z: width * 0.5 },
      rotation: { x: 0, y: 0, z: -rampAngle },
    });

    // Side concrete guardrails along the entire bridge (flat + approaches).
    const railHeight = 0.95;
    const flatRailGeo = this.trackGeo(new THREE.BoxGeometry(flatSpan, railHeight, 0.55));
    const rampRailGeo = this.trackGeo(new THREE.BoxGeometry(rampHyp, railHeight, 0.55));
    const neonRailGeo = this.trackGeo(new THREE.BoxGeometry(flatSpan, 0.22, 0.62));

    for (const sideSign of [-1, 1]) {
      const railZ = z + sideSign * (width * 0.5 - 0.3);

      // Flat section barrier
      const flatRail = new THREE.Mesh(flatRailGeo, concreteMat);
      flatRail.position.set(midX, deckHeight + railHeight * 0.5, railZ);
      flatRail.castShadow = true;
      this.group.add(flatRail);
      physics.createStaticBox({
        position: { x: midX, y: deckHeight + railHeight * 0.5, z: railZ },
        halfExtents: { x: flatSpan * 0.5, y: railHeight * 0.5, z: 0.28 },
      });

      const neonStrip = new THREE.Mesh(neonRailGeo, neonMat);
      neonStrip.position.set(midX, deckHeight + railHeight + 0.12, railZ);
      this.group.add(neonStrip);

      // West approach barrier
      const wRail = new THREE.Mesh(rampRailGeo, concreteMat);
      wRail.position.set(westRampX, deckHeight * 0.5 + railHeight * 0.5, railZ);
      wRail.rotation.z = rampAngle;
      this.group.add(wRail);
      physics.createStaticBox({
        position: { x: westRampX, y: deckHeight * 0.5 + railHeight * 0.5, z: railZ },
        halfExtents: { x: rampHyp * 0.5, y: railHeight * 0.5, z: 0.28 },
        rotation: { x: 0, y: 0, z: rampAngle },
      });

      // East approach barrier
      const eRail = new THREE.Mesh(rampRailGeo, concreteMat);
      eRail.position.set(eastRampX, deckHeight * 0.5 + railHeight * 0.5, railZ);
      eRail.rotation.z = -rampAngle;
      this.group.add(eRail);
      physics.createStaticBox({
        position: { x: eastRampX, y: deckHeight * 0.5 + railHeight * 0.5, z: railZ },
        halfExtents: { x: rampHyp * 0.5, y: railHeight * 0.5, z: 0.28 },
        rotation: { x: 0, y: 0, z: -rampAngle },
      });
    }

    // Bridge support piers down into Vice Bay seabed + Art-Deco neon pylon towers.
    const pierHeight = deckHeight + 3.0;
    const pierGeo = this.trackGeo(new THREE.BoxGeometry(2.6, pierHeight, width - 2));
    const pylonGeo = this.trackGeo(new THREE.BoxGeometry(1.6, 15, 1.6));

    for (const pierX of [midX - 24, midX, midX + 24]) {
      const pier = new THREE.Mesh(pierGeo, concreteMat);
      pier.position.set(pierX, deckHeight * 0.5 - 1.5, z);
      pier.castShadow = true;
      pier.receiveShadow = true;
      this.group.add(pier);

      physics.createStaticBox({
        position: { x: pierX, y: deckHeight * 0.5 - 1.5, z },
        halfExtents: { x: 1.3, y: pierHeight * 0.5, z: (width - 2) * 0.5 },
      });
    }

    // Twin Art-Deco pylons at bridge midpoint.
    for (const sideSign of [-1, 1]) {
      const pylon = new THREE.Mesh(pylonGeo, concreteMat);
      pylon.position.set(midX, deckHeight + 4.5, z + sideSign * (width * 0.5 - 0.5));
      pylon.castShadow = true;
      this.group.add(pylon);

      const cap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.9, 0.8, 1.9)), neonMat);
      cap.position.set(midX, deckHeight + 12.2, z + sideSign * (width * 0.5 - 0.5));
      this.group.add(cap);
    }
  }

  private buildStuntRamp(physics: PhysicsWorld, spec: StuntRampSpec): void {
    const slopeAngle = Math.atan2(spec.height, spec.length);
    const slopeHyp = Math.hypot(spec.length, spec.height);
    const thickness = 0.4;

    const rampGroup = new THREE.Group();
    rampGroup.position.set(spec.x, 0, spec.z);
    rampGroup.rotation.y = spec.rotationY;

    const deckMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x35314d, roughness: 0.65 })
    );
    const neonMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: spec.neonColor,
        emissive: spec.neonColor,
        emissiveIntensity: 1.6,
      })
    );

    const deckGeo = this.trackGeo(new THREE.BoxGeometry(spec.width, thickness, slopeHyp));
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.position.set(0, spec.height * 0.5 - thickness * 0.25, 0);
    deck.rotation.x = slopeAngle;
    deck.castShadow = true;
    deck.receiveShadow = true;
    rampGroup.add(deck);

    // Side neon edge rails for visibility.
    const railGeo = this.trackGeo(new THREE.BoxGeometry(0.25, 0.16, slopeHyp));
    for (const sx of [-spec.width * 0.5 + 0.15, spec.width * 0.5 - 0.15]) {
      const rail = new THREE.Mesh(railGeo, neonMat);
      rail.position.set(sx, spec.height * 0.5 + 0.08, 0);
      rail.rotation.x = slopeAngle;
      rampGroup.add(rail);
    }

    // Supporting wedge base block under the high end.
    const supportGeo = this.trackGeo(
      new THREE.BoxGeometry(spec.width - 0.4, spec.height * 0.75, spec.length * 0.35)
    );
    const support = new THREE.Mesh(supportGeo, deckMat);
    support.position.set(0, spec.height * 0.375, -spec.length * 0.3);
    support.castShadow = true;
    rampGroup.add(support);

    this.group.add(rampGroup);

    // Exact inclined static collider for smooth ramp launches.
    physics.createStaticBox({
      position: {
        x: spec.x,
        y: spec.height * 0.5 - thickness * 0.25,
        z: spec.z,
      },
      halfExtents: {
        x: spec.width * 0.5,
        y: thickness * 0.5,
        z: slopeHyp * 0.5,
      },
      rotation: { x: slopeAngle, y: spec.rotationY, z: 0 },
      friction: 0.75,
    });

    // Register stunt-jump metadata for future stunt detection & rewards.
    const forwardX = -Math.sin(spec.rotationY);
    const forwardZ = -Math.cos(spec.rotationY);
    this.stuntJumpZones.push({
      id: spec.id,
      name: spec.name,
      district: spec.district,
      launchBounds: {
        minX: spec.x - spec.width * 0.6,
        maxX: spec.x + spec.width * 0.6,
        minZ: spec.z - spec.length * 0.6,
        maxZ: spec.z + spec.length * 0.6,
      },
      landingTarget: {
        x: spec.x + forwardX * 20,
        y: 0.5,
        z: spec.z + forwardZ * 20,
      },
      rewardCash: spec.rewardCash,
    });
  }

  private buildJumpPlatform(
    physics: PhysicsWorld,
    x: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    neonColor: number
  ): void {
    const baseMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3b3d54, roughness: 0.75 })
    );
    const trimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: neonColor,
        emissive: neonColor,
        emissiveIntensity: 1.4,
      })
    );

    const mesh = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(width, height, depth)), baseMat);
    mesh.position.set(x, height * 0.5, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    const trim = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(width + 0.2, 0.2, depth + 0.2)),
      trimMat
    );
    trim.position.set(x, height - 0.1, z);
    this.group.add(trim);

    physics.createStaticBox({
      position: { x, y: height * 0.5, z },
      halfExtents: { x: width * 0.5, y: height * 0.5, z: depth * 0.5 },
    });
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }
}
