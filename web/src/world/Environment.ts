import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

interface BuildingSpec {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  color: number;
  accentColor: number;
  neonText?: string;
  neonColor?: string;
  facingEast?: boolean;
}

/**
 * Generates procedural 1980s Miami / Vice City architecture, Ocean Beach shoreline,
 * asphalt roads, raised sidewalks, palm trees, streetlights, and dynamic test props.
 */
export class Environment {
  public readonly group = new THREE.Group();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private oceanMesh!: THREE.Mesh;
  private oceanMaterial!: THREE.MeshStandardMaterial;
  private readonly neonLights: THREE.PointLight[] = [];

  public build(physics: PhysicsWorld): void {
    // 1. Main city ground collider (-180..180 in X and Z).
    physics.createGroundPlane(180, 180, 0);

    // 2. Ground terrain: inland city turf, sandy beach, boardwalk, and ocean.
    this.buildTerrainAndOcean(physics);

    // 3. Roads, intersections, markings, and raised sidewalks.
    this.buildRoadNetwork(physics);

    // 4. Pastel Art-Deco Miami buildings + neon signs.
    this.buildCityBlocks(physics);

    // 5. Palm trees along Ocean Drive and the beach.
    this.buildPalmTrees(physics);

    // 6. Art-Deco streetlights with neon glow.
    this.buildStreetlights(physics);

    // 7. Dynamic physics props (beach balls & crates) to test collisions and impulses.
    this.buildDynamicTestProps(physics);
  }

  public update(elapsedTime: number): void {
    // Subtle wave shimmer on the ocean surface.
    if (this.oceanMesh && this.oceanMaterial) {
      this.oceanMesh.position.y = -0.35 + Math.sin(elapsedTime * 1.4) * 0.06;
      if (this.oceanMaterial.map) {
        this.oceanMaterial.map.offset.x = elapsedTime * 0.015;
        this.oceanMaterial.map.offset.y = elapsedTime * 0.008;
      }
    }
  }

  public dispose(): void {
    for (const geo of this.geometries) {
      geo.dispose();
    }
    for (const mat of this.materials) {
      mat.dispose();
    }
    for (const tex of this.textures) {
      tex.dispose();
    }
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.neonLights.length = 0;
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.textures.push(tex);
    return tex;
  }

  private buildTerrainAndOcean(physics: PhysicsWorld): void {
    // Inland base ground (X from -180 to +42).
    const cityBaseGeo = this.trackGeo(new THREE.PlaneGeometry(230, 360));
    cityBaseGeo.rotateX(-Math.PI / 2);
    const cityBaseMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2f6848,
        roughness: 0.92,
        metalness: 0.02,
      })
    );
    const cityBase = new THREE.Mesh(cityBaseGeo, cityBaseMat);
    cityBase.position.set(-65, -0.02, 0);
    cityBase.receiveShadow = true;
    this.group.add(cityBase);

    // Ocean Beach sandy strip (X from +42 to +96).
    const sandGeo = this.trackGeo(new THREE.PlaneGeometry(58, 360));
    sandGeo.rotateX(-Math.PI / 2);
    const sandMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xe6c896,
        roughness: 0.95,
        metalness: 0.0,
      })
    );
    const sand = new THREE.Mesh(sandGeo, sandMat);
    sand.position.set(69, -0.01, 0);
    sand.receiveShadow = true;
    this.group.add(sand);

    // Low pastel pink-cream seawall separating sidewalk from sand.
    const seawallGeo = this.trackGeo(new THREE.BoxGeometry(0.8, 0.55, 300));
    const seawallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf4b6c2,
        roughness: 0.7,
      })
    );
    const seawall = new THREE.Mesh(seawallGeo, seawallMat);
    seawall.position.set(42.5, 0.275, 0);
    seawall.castShadow = true;
    seawall.receiveShadow = true;
    this.group.add(seawall);
    physics.createStaticBox({
      position: { x: 42.5, y: 0.275, z: 0 },
      halfExtents: { x: 0.4, y: 0.275, z: 150 },
    });

    // Turquoise Miami ocean surface (X from +96 to +280).
    const oceanTex = this.createWaterTexture();
    const oceanGeo = this.trackGeo(new THREE.PlaneGeometry(220, 400));
    oceanGeo.rotateX(-Math.PI / 2);
    this.oceanMaterial = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x00d9e8,
        map: oceanTex,
        roughness: 0.18,
        metalness: 0.35,
        emissive: 0x043547,
        emissiveIntensity: 0.45,
      })
    );
    this.oceanMesh = new THREE.Mesh(oceanGeo, this.oceanMaterial);
    this.oceanMesh.position.set(198, -0.35, 0);
    this.oceanMesh.receiveShadow = true;
    this.group.add(this.oceanMesh);
  }

  private buildRoadNetwork(physics: PhysicsWorld): void {
    const roadTex = this.createAsphaltTexture();
    const roadMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: roadTex,
        roughness: 0.72,
        metalness: 0.08,
      })
    );

    const sidewalkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd9cfc1,
        roughness: 0.85,
      })
    );

    // North-South main boulevards: Ocean Drive (x=28) and Washington Ave (x=-22).
    const nsRoadGeo = this.trackGeo(new THREE.PlaneGeometry(14, 280));
    nsRoadGeo.rotateX(-Math.PI / 2);

    for (const roadX of [28, -22]) {
      const road = new THREE.Mesh(nsRoadGeo, roadMat);
      road.position.set(roadX, 0.01, 0);
      road.receiveShadow = true;
      this.group.add(road);
    }

    // East-West cross streets (z = -65, 0, +65).
    const ewRoadGeo = this.trackGeo(new THREE.PlaneGeometry(14, 150));
    ewRoadGeo.rotateX(-Math.PI / 2);
    ewRoadGeo.rotateY(Math.PI / 2);

    for (const roadZ of [-65, 0, 65]) {
      const road = new THREE.Mesh(ewRoadGeo, roadMat);
      road.position.set(-25, 0.015, roadZ);
      road.receiveShadow = true;
      this.group.add(road);
    }

    // Raised sidewalks flanking the roads (height 0.16m -> steppable via autostep!).
    const sidewalkConfigs: Array<{ x: number; z: number; w: number; d: number }> = [
      // Ocean Drive east promenade
      { x: 38.5, z: 0, w: 7, d: 280 },
      // Central block sidewalks between x=-15 and x=+21
      { x: 3, z: -32.5, w: 36, d: 51 },
      { x: 3, z: 32.5, w: 36, d: 51 },
      { x: 3, z: -98, w: 36, d: 52 },
      { x: 3, z: 98, w: 36, d: 52 },
      // West block sidewalks (x=-65..-29)
      { x: -49, z: -32.5, w: 40, d: 51 },
      { x: -49, z: 32.5, w: 40, d: 51 },
    ];

    for (const sw of sidewalkConfigs) {
      const geo = this.trackGeo(new THREE.BoxGeometry(sw.w, 0.16, sw.d));
      const mesh = new THREE.Mesh(geo, sidewalkMat);
      mesh.position.set(sw.x, 0.08, sw.z);
      mesh.receiveShadow = true;
      this.group.add(mesh);

      physics.createStaticBox({
        position: { x: sw.x, y: 0.08, z: sw.z },
        halfExtents: { x: sw.w * 0.5, y: 0.08, z: sw.d * 0.5 },
      });
    }

    // Add a couple of stunt / test ramps on Ocean Drive & beachside to test vertical physics.
    this.buildRamp(physics, 28, -28, 4.5, 1.5, 8.0, 0x00e5ff);
    this.buildRamp(physics, 56, 22, 5.0, 1.6, 8.5, 0xff4fa3);
  }

  private buildRamp(
    physics: PhysicsWorld,
    x: number,
    z: number,
    width: number,
    height: number,
    length: number,
    stripeColor: number
  ): void {
    const slopeAngle = Math.atan2(height, length);
    const slopeLength = Math.hypot(length, height);

    const geo = this.trackGeo(new THREE.BoxGeometry(width, 0.3, slopeLength));
    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b3556,
        emissive: stripeColor,
        emissiveIntensity: 0.2,
        roughness: 0.65,
      })
    );
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, height * 0.5, z);
    mesh.rotation.x = slopeAngle;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    // Approximate sloped ramp via stepped static physics segments for reliable capsule walking.
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const stepH = Math.max(0.15, t * height);
      const stepZ = z + (0.5 - t) * length;
      physics.createStaticBox({
        position: { x, y: stepH * 0.5, z: stepZ },
        halfExtents: { x: width * 0.5, y: stepH * 0.5, z: (length / steps) * 0.55 },
      });
    }
  }

  private buildCityBlocks(physics: PhysicsWorld): void {
    const buildings: BuildingSpec[] = [
      // Ocean Drive front row (facing east toward the ocean)
      {
        x: 11,
        z: -42,
        width: 16,
        depth: 22,
        height: 15,
        color: 0xffb3c6,
        accentColor: 0x00f0ff,
        neonText: 'OCEAN VIEW',
        neonColor: '#ff3fa4',
        facingEast: true,
      },
      {
        x: 11,
        z: -17,
        width: 15,
        depth: 18,
        height: 12,
        color: 0xa8f0e8,
        accentColor: 0xff4fa3,
        neonText: 'COLONY',
        neonColor: '#00f5ff',
        facingEast: true,
      },
      {
        x: 11,
        z: 18,
        width: 16,
        depth: 20,
        height: 18,
        color: 0xffe0a8,
        accentColor: 0xff5ec4,
        neonText: 'MALIBU',
        neonColor: '#ff7ae5',
        facingEast: true,
      },
      {
        x: 11,
        z: 44,
        width: 15,
        depth: 18,
        height: 14,
        color: 0xd9c2ff,
        accentColor: 0x3bf5ff,
        neonText: 'STARFISH',
        neonColor: '#3bf5ff',
        facingEast: true,
      },
      {
        x: 11,
        z: -88,
        width: 16,
        depth: 26,
        height: 21,
        color: 0xffc8dd,
        accentColor: 0x00f5d4,
        neonText: 'VICE HOTEL',
        neonColor: '#ff499e',
        facingEast: true,
      },
      {
        x: 11,
        z: 90,
        width: 16,
        depth: 24,
        height: 16,
        color: 0xbde0fe,
        accentColor: 0xff54b0,
        neonText: 'PALM BAY',
        neonColor: '#00e5ff',
        facingEast: true,
      },
      // Second row (back of Ocean Drive block)
      {
        x: -7,
        z: -42,
        width: 14,
        depth: 22,
        height: 24,
        color: 0xfde2e4,
        accentColor: 0x00e5ff,
      },
      {
        x: -7,
        z: -16,
        width: 14,
        depth: 18,
        height: 19,
        color: 0xcdf0ea,
        accentColor: 0xff69b4,
      },
      {
        x: -7,
        z: 22,
        width: 14,
        depth: 24,
        height: 28,
        color: 0xfff1c9,
        accentColor: 0x00f5ff,
      },
      {
        x: -7,
        z: 48,
        width: 14,
        depth: 14,
        height: 15,
        color: 0xe2d4ff,
        accentColor: 0xff5ec4,
      },
      // Downtown West skyline towers
      {
        x: -44,
        z: -36,
        width: 24,
        depth: 28,
        height: 44,
        color: 0x3b2d5e,
        accentColor: 0xff4fa3,
        neonText: 'VICE TOWER',
        neonColor: '#ff4fa3',
        facingEast: true,
      },
      {
        x: -46,
        z: 28,
        width: 22,
        depth: 26,
        height: 36,
        color: 0x2b4162,
        accentColor: 0x00f5ff,
        neonText: 'SUNSET PLAZA',
        neonColor: '#00f5ff',
        facingEast: true,
      },
      {
        x: -54,
        z: -94,
        width: 26,
        depth: 28,
        height: 50,
        color: 0x4b3869,
        accentColor: 0xffbe55,
      },
      {
        x: -54,
        z: 96,
        width: 26,
        depth: 26,
        height: 40,
        color: 0x344966,
        accentColor: 0xff66c4,
      },
    ];

    const windowTex = this.createWindowFacadeTexture();

    for (const b of buildings) {
      const buildingGroup = new THREE.Group();
      buildingGroup.position.set(b.x, 0.16, b.z);

      const bodyGeo = this.trackGeo(new THREE.BoxGeometry(b.width, b.height, b.depth));
      const bodyMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: b.color,
          map: windowTex,
          roughness: 0.72,
          metalness: 0.12,
        })
      );
      const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
      bodyMesh.position.y = b.height * 0.5;
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      buildingGroup.add(bodyMesh);

      // Art-Deco neon trim band near roof.
      const trimGeo = this.trackGeo(new THREE.BoxGeometry(b.width + 0.4, 0.55, b.depth + 0.4));
      const trimMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: b.accentColor,
          emissive: b.accentColor,
          emissiveIntensity: 1.5,
          roughness: 0.3,
        })
      );
      const trimMesh = new THREE.Mesh(trimGeo, trimMat);
      trimMesh.position.y = b.height - 0.8;
      buildingGroup.add(trimMesh);

      // Stepped Art-Deco rooftop crown.
      const crownGeo = this.trackGeo(new THREE.BoxGeometry(b.width * 0.55, 2.0, b.depth * 0.55));
      const crownMesh = new THREE.Mesh(crownGeo, bodyMat);
      crownMesh.position.y = b.height + 1.0;
      crownMesh.castShadow = true;
      buildingGroup.add(crownMesh);

      if (b.neonText && b.neonColor) {
        const signTex = this.createNeonSignTexture(b.neonText, b.neonColor);
        const signGeo = this.trackGeo(new THREE.PlaneGeometry(Math.min(b.depth * 0.72, 11), 2.5));
        const signMat = this.trackMat(
          new THREE.MeshBasicMaterial({
            map: signTex,
            transparent: false,
          })
        );
        const signMesh = new THREE.Mesh(signGeo, signMat);
        if (b.facingEast) {
          signMesh.position.set(b.width * 0.5 + 0.15, Math.min(b.height * 0.55, 7.5), 0);
          signMesh.rotation.y = Math.PI / 2;
        } else {
          signMesh.position.set(0, Math.min(b.height * 0.55, 7.5), b.depth * 0.5 + 0.15);
        }
        buildingGroup.add(signMesh);
      }

      this.group.add(buildingGroup);

      physics.createStaticBox({
        position: { x: b.x, y: 0.16 + b.height * 0.5, z: b.z },
        halfExtents: { x: b.width * 0.5, y: b.height * 0.5, z: b.depth * 0.5 },
      });
    }
  }

  private buildPalmTrees(physics: PhysicsWorld): void {
    const trunkMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x7a5438,
        roughness: 0.9,
      })
    );
    const frondMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x22a85b,
        roughness: 0.65,
        side: THREE.DoubleSide,
      })
    );

    const trunkSegGeo = this.trackGeo(new THREE.CylinderGeometry(0.24, 0.34, 1.8, 7));
    const frondGeo = this.trackGeo(new THREE.ConeGeometry(0.7, 3.6, 4));
    frondGeo.scale(1.0, 1.0, 0.22);

    const palmCoords: Array<[number, number]> = [];
    for (let z = -105; z <= 105; z += 18) {
      if (Math.abs(z) < 7 || Math.abs(z - 65) < 7 || Math.abs(z + 65) < 7) {
        continue;
      }
      palmCoords.push([39.5, z]);
      palmCoords.push([49.0, z + 8]);
      palmCoords.push([-17.5, z + 4]);
    }

    for (let i = 0; i < palmCoords.length; i++) {
      const [x, z] = palmCoords[i]!;
      const palm = new THREE.Group();
      const baseY = x < 42 ? 0.16 : 0;
      palm.position.set(x, baseY, z);

      const lean = ((i % 3) - 1) * 0.08;
      let curX = 0;
      let curY = 0;
      const segments = 5;

      for (let s = 0; s < segments; s++) {
        const seg = new THREE.Mesh(trunkSegGeo, trunkMat);
        curX += lean * (s * 0.45);
        curY += 1.65;
        seg.position.set(curX, curY - 0.85, 0);
        seg.rotation.z = -lean * (s * 0.25);
        seg.castShadow = true;
        palm.add(seg);
      }

      const crown = new THREE.Group();
      crown.position.set(curX, curY, 0);
      const frondCount = 7;
      for (let f = 0; f < frondCount; f++) {
        const angle = (f / frondCount) * Math.PI * 2 + (i % 5) * 0.3;
        const frond = new THREE.Mesh(frondGeo, frondMat);
        frond.position.set(Math.cos(angle) * 1.4, -0.15, Math.sin(angle) * 1.4);
        frond.rotation.y = -angle;
        frond.rotation.z = -Math.PI * 0.38;
        frond.castShadow = true;
        crown.add(frond);
      }
      palm.add(crown);
      this.group.add(palm);

      physics.createStaticCylinder(x, baseY + 2.2, z, 2.2, 0.35);
    }
  }

  private buildStreetlights(physics: PhysicsWorld): void {
    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 6.2, 8));
    const armGeo = this.trackGeo(new THREE.BoxGeometry(1.6, 0.12, 0.12));
    const bulbGeo = this.trackGeo(new THREE.BoxGeometry(0.6, 0.18, 0.26));

    const poleMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x26293d,
        metalness: 0.6,
        roughness: 0.4,
      })
    );
    const cyanBulbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x00f5ff,
        emissive: 0x00f5ff,
        emissiveIntensity: 2.2,
      })
    );
    const pinkBulbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff5ec4,
        emissive: 0xff5ec4,
        emissiveIntensity: 2.2,
      })
    );

    const lampPositions: Array<{ x: number; z: number; armDir: number; pink: boolean; light: boolean }> =
      [
        { x: 35.8, z: -48, armDir: -1, pink: false, light: true },
        { x: 35.8, z: -18, armDir: -1, pink: true, light: true },
        { x: 35.8, z: 18, armDir: -1, pink: false, light: true },
        { x: 35.8, z: 48, armDir: -1, pink: true, light: true },
        { x: 20.2, z: -32, armDir: 1, pink: true, light: false },
        { x: 20.2, z: 32, armDir: 1, pink: false, light: false },
      ];

    for (const lp of lampPositions) {
      const lamp = new THREE.Group();
      lamp.position.set(lp.x, 0.16, lp.z);

      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.y = 3.1;
      pole.castShadow = true;
      lamp.add(pole);

      const arm = new THREE.Mesh(armGeo, poleMat);
      arm.position.set(lp.armDir * 0.75, 6.1, 0);
      lamp.add(arm);

      const bulb = new THREE.Mesh(bulbGeo, lp.pink ? pinkBulbMat : cyanBulbMat);
      bulb.position.set(lp.armDir * 1.35, 5.98, 0);
      lamp.add(bulb);

      if (lp.light) {
        const pt = new THREE.PointLight(lp.pink ? 0xff5ec4 : 0x00f5ff, 18, 28, 1.6);
        pt.position.set(lp.armDir * 1.35, 5.7, 0);
        lamp.add(pt);
        this.neonLights.push(pt);
      }

      this.group.add(lamp);
      physics.createStaticCylinder(lp.x, 3.2, lp.z, 3.1, 0.22);
    }
  }

  private buildDynamicTestProps(physics: PhysicsWorld): void {
    // Pushable neon crates near Ocean Drive sidewalk.
    const crateGeo = this.trackGeo(new THREE.BoxGeometry(1.1, 1.1, 1.1));
    const crateMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff6b9d,
        emissive: 0x3b0d24,
        roughness: 0.45,
        metalness: 0.2,
      })
    );

    const cratePositions: Array<[number, number, number]> = [
      [36.5, 0.8, -8],
      [37.8, 0.8, -8],
      [37.1, 1.95, -8],
      [21.5, 0.8, 8],
    ];

    for (const [x, y, z] of cratePositions) {
      const crate = new THREE.Mesh(crateGeo, crateMat);
      crate.position.set(x, y, z);
      crate.castShadow = true;
      crate.receiveShadow = true;
      this.group.add(crate);
      physics.createDynamicBox(crate, { x: 0.55, y: 0.55, z: 0.55 }, 12, 0.2);
    }

    // Beach balls on the Ocean Beach sand.
    const ballGeo = this.trackGeo(new THREE.SphereGeometry(0.65, 16, 12));
    const ballColors = [0x00f5ff, 0xff4fa3, 0xffe66d];
    for (let i = 0; i < ballColors.length; i++) {
      const ballMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: ballColors[i],
          roughness: 0.35,
          metalness: 0.1,
        })
      );
      const ball = new THREE.Mesh(ballGeo, ballMat);
      ball.position.set(52 + i * 3.5, 0.7, -4 + i * 2.5);
      ball.castShadow = true;
      ball.receiveShadow = true;
      this.group.add(ball);
      physics.createDynamicSphere(ball, 0.65, 2.5, 0.72);
    }
  }

  private createAsphaltTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#252630';
    ctx.fillRect(0, 0, 256, 256);

    // Subtle grain
    ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    for (let i = 0; i < 600; i++) {
      ctx.fillRect((i * 53) % 256, (i * 97) % 256, 2, 2);
    }

    // Double yellow center line
    ctx.fillStyle = '#f5c542';
    ctx.fillRect(122, 0, 4, 256);
    ctx.fillRect(130, 0, 4, 256);

    // Edge shoulder stripes
    ctx.fillStyle = '#d6d6e0';
    ctx.fillRect(8, 0, 4, 256);
    ctx.fillRect(244, 0, 4, 256);

    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 18);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createWindowFacadeTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 256, 256);

    const cols = 4;
    const rows = 4;
    const cellW = 256 / cols;
    const cellH = 256 / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const lit = (r * 3 + c * 5) % 4 === 0;
        ctx.fillStyle = lit ? '#ffdca8' : '#26324d';
        ctx.fillRect(c * cellW + 12, r * cellH + 14, cellW - 24, cellH - 28);
      }
    }

    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 3);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createWaterTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#0bc5d6';
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 3;
    for (let y = 16; y < 256; y += 32) {
      ctx.beginPath();
      for (let x = 0; x <= 256; x += 16) {
        const wave = Math.sin((x / 256) * Math.PI * 4) * 5;
        if (x === 0) ctx.moveTo(x, y + wave);
        else ctx.lineTo(x, y + wave);
      }
      ctx.stroke();
    }

    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 16);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createNeonSignTexture(label: string, color: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#140c24';
    ctx.fillRect(0, 0, 512, 128);

    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.shadowColor = color;
    ctx.shadowBlur = 18;
    ctx.strokeRect(8, 8, 496, 112);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 54px "Trebuchet MS", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 256, 66);

    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
}
