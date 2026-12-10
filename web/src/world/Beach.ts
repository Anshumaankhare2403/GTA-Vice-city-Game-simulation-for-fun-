import * as THREE from 'three';
import { CollisionGroup } from '../physics/Collision';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { WORLD_CONFIG } from './WorldConfig';

/**
 * Generates Ocean Beach's golden sand coastline, sloped shoreline ramp into the
 * water, boardwalk promenade, beach umbrellas, lounge chairs, lifeguard towers,
 * and beachfront swimming pool deck.
 */
export class Beach {
  public readonly group = new THREE.Group();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  public build(physics: PhysicsWorld): void {
    const cfg = WORLD_CONFIG.oceanBeach;

    // 1. Main flat beach sand from X=392 to X=456, Z=-250..250.
    const sandWidth = 66;
    const sandDepth = 500;
    const sandGeo = this.trackGeo(new THREE.BoxGeometry(sandWidth, 0.3, sandDepth));
    const sandMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: WORLD_CONFIG.palette.sand,
        roughness: 0.95,
        metalness: 0.0,
      })
    );
    const sandMesh = new THREE.Mesh(sandGeo, sandMat);
    sandMesh.position.set(425, -0.13, 0);
    sandMesh.receiveShadow = true;
    this.group.add(sandMesh);

    // 2. Gentle sloped sand ramp down into the ocean floor (X=456..478) so player can walk in & out!
    const slopeLength = 24;
    const slopeDrop = Math.abs(WORLD_CONFIG.seabedLevel);
    const slopeAngle = Math.atan2(slopeDrop, slopeLength);
    const slopeHyp = Math.hypot(slopeLength, slopeDrop);
    const slopeGeo = this.trackGeo(new THREE.BoxGeometry(slopeHyp, 0.6, sandDepth));
    const slopeMesh = new THREE.Mesh(slopeGeo, sandMat);
    slopeMesh.position.set(468, -slopeDrop * 0.5 - 0.15, 0);
    slopeMesh.rotation.z = -slopeAngle;
    slopeMesh.receiveShadow = true;
    this.group.add(slopeMesh);

    physics.createStaticBox({
      position: { x: 468, y: -slopeDrop * 0.5 - 0.15, z: 0 },
      halfExtents: { x: slopeHyp * 0.5, y: 0.3, z: sandDepth * 0.5 },
      rotation: { x: 0, y: 0, z: -slopeAngle },
      friction: 0.9,
    });

    // 3. Elevated Boardwalk along X=384 (width 12m, height 0.36m).
    const bwGeo = this.trackGeo(new THREE.BoxGeometry(12, 0.36, 480));
    const bwMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: WORLD_CONFIG.palette.boardwalkWood,
        roughness: 0.85,
      })
    );
    const boardwalk = new THREE.Mesh(bwGeo, bwMat);
    boardwalk.position.set(cfg.boardwalkX, 0.18, 0);
    boardwalk.receiveShadow = true;
    boardwalk.castShadow = true;
    this.group.add(boardwalk);

    physics.createStaticBox({
      position: { x: cfg.boardwalkX, y: 0.18, z: 0 },
      halfExtents: { x: 6, y: 0.18, z: 240 },
      collisionGroup: CollisionGroup.WORLD | CollisionGroup.FOOTPATH,
    });

    // Pastel seawall railing edge between boardwalk & sand (broken every 45m for beach stairways).
    const railMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: WORLD_CONFIG.palette.pastelCream, roughness: 0.65 })
    );
    const railSegGeo = this.trackGeo(new THREE.BoxGeometry(0.6, 0.65, 34));
    for (let z = -215; z <= 215; z += 46) {
      const rail = new THREE.Mesh(railSegGeo, railMat);
      rail.position.set(390.1, 0.5, z);
      rail.castShadow = true;
      rail.receiveShadow = true;
      this.group.add(rail);
      physics.createStaticBox({
        position: { x: 390.1, y: 0.5, z },
        halfExtents: { x: 0.3, y: 0.325, z: 17 },
      });
    }

    // 4. Instanced Beach Umbrellas & Lounge Chairs along the sand.
    this.buildInstancedBeachFurniture(physics);

    // 5. Lifeguard Towers (pastel cyan & white).
    this.buildLifeguardTower(physics, 434, -85);
    this.buildLifeguardTower(physics, 434, 65);

    // 6. Ocean Beach Resort Swimming Pool Area (west of boardwalk at X=325, Z=78).
    this.buildSwimmingPoolDeck(physics, 326, 78);
  }

  private buildInstancedBeachFurniture(physics: PhysicsWorld): void {
    const spots: Array<{ x: number; z: number; colorIdx: number }> = [];
    for (let z = -200; z <= 200; z += 22) {
      if (Math.abs(z + 85) < 12 || Math.abs(z - 65) < 12) continue;
      spots.push({ x: 410 + ((Math.abs(z) * 7) % 10), z, colorIdx: Math.abs(z) % 3 });
      spots.push({ x: 426 + ((Math.abs(z) * 3) % 8), z: z + 7, colorIdx: (Math.abs(z) + 1) % 3 });
    }

    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(0.05, 0.06, 2.5, 6));
    const canopyGeo = this.trackGeo(new THREE.ConeGeometry(1.75, 0.75, 8));
    const chairGeo = this.trackGeo(new THREE.BoxGeometry(0.85, 0.25, 1.9));

    const poleMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.4 }));
    const canopyMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }));
    const chairMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xfff5e4, roughness: 0.7 }));

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, spots.length);
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, spots.length);
    const chairs = new THREE.InstancedMesh(chairGeo, chairMat, spots.length * 2);

    poles.castShadow = true;
    canopies.castShadow = true;
    chairs.castShadow = true;

    const palette = [
      new THREE.Color(WORLD_CONFIG.palette.neonPink),
      new THREE.Color(WORLD_CONFIG.palette.neonCyan),
      new THREE.Color(WORLD_CONFIG.palette.pastelOrange),
    ];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < spots.length; i++) {
      const s = spots[i]!;
      dummy.position.set(s.x, 1.25, s.z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x, 2.55, s.z);
      dummy.updateMatrix();
      canopies.setMatrixAt(i, dummy.matrix);
      canopies.setColorAt(i, palette[s.colorIdx]!);

      // Pair of beach loungers flanking each umbrella.
      dummy.position.set(s.x - 0.9, 0.2, s.z + 1.1);
      dummy.rotation.set(0, Math.PI * 0.5, 0);
      dummy.updateMatrix();
      chairs.setMatrixAt(i * 2, dummy.matrix);

      dummy.position.set(s.x + 0.9, 0.2, s.z + 1.1);
      dummy.updateMatrix();
      chairs.setMatrixAt(i * 2 + 1, dummy.matrix);
    }

    poles.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
    chairs.instanceMatrix.needsUpdate = true;

    this.group.add(poles, canopies, chairs);

    // Lightweight pole colliders only for umbrellas.
    for (let i = 0; i < spots.length; i += 2) {
      const s = spots[i]!;
      physics.createStaticCylinder(s.x, 1.2, s.z, 1.2, 0.22);
    }
  }

  private buildLifeguardTower(physics: PhysicsWorld, x: number, z: number): void {
    const tower = new THREE.Group();
    tower.position.set(x, 0, z);

    const woodMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xf7f2e7, roughness: 0.7 }));
    const cyanMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: WORLD_CONFIG.palette.pastelCyan, roughness: 0.5 })
    );
    const pinkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: WORLD_CONFIG.palette.pastelPink, roughness: 0.5 })
    );

    const legGeo = this.trackGeo(new THREE.BoxGeometry(0.25, 2.6, 0.25));
    for (const [lx, lz] of [
      [-1.3, -1.3],
      [1.3, -1.3],
      [-1.3, 1.3],
      [1.3, 1.3],
    ] as const) {
      const leg = new THREE.Mesh(legGeo, woodMat);
      leg.position.set(lx, 1.3, lz);
      leg.castShadow = true;
      tower.add(leg);
    }

    const deck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.6, 0.25, 3.6)), woodMat);
    deck.position.y = 2.6;
    deck.castShadow = true;
    deck.receiveShadow = true;
    tower.add(deck);

    const cabin = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.6, 1.9, 2.6)), cyanMat);
    cabin.position.y = 3.65;
    cabin.castShadow = true;
    tower.add(cabin);

    const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(2.4, 1.1, 4)), pinkMat);
    roof.position.y = 5.1;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    tower.add(roof);

    this.group.add(tower);
    physics.createStaticBox({
      position: { x, y: 2.2, z },
      halfExtents: { x: 1.6, y: 2.2, z: 1.6 },
    });
  }

  private buildSwimmingPoolDeck(physics: PhysicsWorld, x: number, z: number): void {
    const deckGroup = new THREE.Group();
    deckGroup.position.set(x, 0.18, z);

    const tileMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: WORLD_CONFIG.palette.pastelCream, roughness: 0.55 })
    );
    const borderMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: WORLD_CONFIG.palette.pastelPink, roughness: 0.5 })
    );
    const poolWaterMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x00f0ff,
        emissive: 0x064f63,
        emissiveIntensity: 0.55,
        roughness: 0.12,
        metalness: 0.25,
      })
    );

    // Raised resort patio slab (26m x 34m).
    const patio = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(26, 0.24, 34)), tileMat);
    patio.position.y = 0.12;
    patio.receiveShadow = true;
    deckGroup.add(patio);

    // Pool rim & shimmering turquoise pool surface.
    const rim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(15, 0.28, 22)), borderMat);
    rim.position.y = 0.22;
    deckGroup.add(rim);

    const water = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(13.2, 20.2)), poolWaterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.37;
    deckGroup.add(water);

    // Diving platform at south end of pool.
    const board = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.1, 0.15, 3.0)), borderMat);
    board.position.set(0, 0.85, 10.5);
    board.castShadow = true;
    deckGroup.add(board);

    this.group.add(deckGroup);
    physics.createStaticBox({
      position: { x, y: 0.3, z },
      halfExtents: { x: 13, y: 0.15, z: 17 },
    });
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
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
}
