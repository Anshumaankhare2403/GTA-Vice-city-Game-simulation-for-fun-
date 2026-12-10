import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { Beach } from './Beach';
import { Bridges } from './Bridges';
import { BuildingGenerator, type BuildingSpec } from './BuildingGenerator';
import { DistrictManager } from './DistrictManager';
import { Ocean } from './Ocean';
import { PalmTreeSystem } from './PalmTree';
import { RoadGenerator } from './RoadGenerator';
import { StreetPropsSystem } from './StreetProps';
import { WORLD_CONFIG } from './WorldConfig';

/**
 * Coordinates all three Vice City districts (Ocean Beach, Downtown,
 * Industrial Harbor), connecting bridges, roads, beaches, ocean, buildings,
 * palm trees, and street props.
 */
export class City {
  public readonly group = new THREE.Group();
  public readonly districts: DistrictManager;
  public readonly ocean: Ocean;
  public readonly beach: Beach;
  public readonly roads: RoadGenerator;
  public readonly buildings: BuildingGenerator;
  public readonly bridges: Bridges;
  public readonly palms: PalmTreeSystem;
  public readonly props: StreetPropsSystem;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  constructor(physics: PhysicsWorld, sunDirection: THREE.Vector3) {
    this.districts = new DistrictManager();
    this.ocean = new Ocean(physics, sunDirection);
    this.beach = new Beach();
    this.roads = new RoadGenerator();
    this.buildings = new BuildingGenerator();
    this.bridges = new Bridges();
    this.palms = new PalmTreeSystem();
    this.props = new StreetPropsSystem();

    this.group.add(this.districts.rootGroup);
    this.group.add(this.ocean.group);
    this.group.add(this.roads.group);
    this.group.add(this.buildings.group);
    this.group.add(this.palms.group);
    this.group.add(this.props.group);
  }

  public build(physics: PhysicsWorld): void {
    // 1. Build District Landmasses & Colliders
    this.buildDistrictGrounds(physics);

    // 2. Build Ocean Beach District (500 x 500)
    this.buildOceanBeachDistrict(physics);

    // 3. Build Downtown District (600 x 600)
    this.buildDowntownDistrict(physics);

    // 4. Build Industrial & Harbor District (400 x 400)
    this.buildIndustrialHarborDistrict(physics);

    // 5. Build Bridges & Stunt Ramps connecting districts
    this.bridges.build(physics);
    this.districts.getDistrictGroup('bridges').add(this.bridges.group);

    // 6. Commit batched GPU instanced systems
    this.roads.buildTrafficLights(physics);
    this.buildings.commitWindows(this.buildings.group);
    this.palms.build(physics);
    this.props.build(physics);

    // 7. Dynamic physics test props (beach balls & harbor crates)
    this.buildDynamicProps(physics);
  }

  public update(elapsedTime: number, playerPosition: THREE.Vector3): void {
    this.ocean.update(elapsedTime);
    this.districts.update(playerPosition);
  }

  public dispose(): void {
    this.ocean.dispose();
    this.beach.dispose();
    this.roads.dispose();
    this.buildings.dispose();
    this.bridges.dispose();
    this.palms.dispose();
    this.props.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
  }

  private buildDistrictGrounds(physics: PhysicsWorld): void {
    // District A: Ocean Beach Island land (X: 100..400 inland turf + sand 392..460)
    const obMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x2e6b4a, roughness: 0.92 }));
    const obLand = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(300, 0.4, 500)), obMat);
    obLand.position.set(250, -0.2, 0);
    obLand.receiveShadow = true;
    this.districts.getDistrictGroup('ocean_beach').add(obLand);

    physics.createStaticBox({
      position: { x: 280, y: -0.5, z: 0 },
      halfExtents: { x: 180, y: 0.5, z: 250 },
    });

    // District B: Downtown Mainland (X: -640..-40, Z: -400..200) -> 600 x 600
    const dtMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x3b4252, roughness: 0.9 }));
    const dtLand = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(600, 0.4, 600)), dtMat);
    dtLand.position.set(-340, -0.2, -100);
    dtLand.receiveShadow = true;
    this.districts.getDistrictGroup('downtown').add(dtLand);

    physics.createStaticBox({
      position: { x: -340, y: -0.5, z: -100 },
      halfExtents: { x: 300, y: 0.5, z: 300 },
    });

    // District C: Industrial & Harbor Mainland (X: -440..-40, Z: 200..600) -> 400 x 400
    const indMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: WORLD_CONFIG.palette.industrialConcrete, roughness: 0.92 })
    );
    const indLand = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(400, 0.4, 400)), indMat);
    indLand.position.set(-240, -0.2, 400);
    indLand.receiveShadow = true;
    this.districts.getDistrictGroup('industrial_harbor').add(indLand);

    physics.createStaticBox({
      position: { x: -240, y: -0.5, z: 400 },
      halfExtents: { x: 200, y: 0.5, z: 200 },
    });
  }

  private buildOceanBeachDistrict(physics: PhysicsWorld): void {
    const obGroup = this.districts.getDistrictGroup('ocean_beach');
    this.beach.build(physics);
    obGroup.add(this.beach.group);

    // North-South Avenues: Ocean Drive (X=358), Washington Ave (X=256), Bayfront Ave (X=152)
    for (const [id, x] of [
      ['ob_ocean_drive', 358],
      ['ob_washington_ave', 256],
      ['ob_bayfront_ave', 152],
    ] as const) {
      this.roads.addStraightRoad({
        id,
        startX: x,
        startZ: -240,
        endX: x,
        endZ: 240,
        width: 16,
        lanes: 4,
      });
    }

    // East-West Cross Streets (Z = -120 bridge line, 0 center, +160 south bridge line)
    for (const [id, z] of [
      ['ob_north_cross', -120],
      ['ob_central_cross', 0],
      ['ob_south_cross', 160],
    ] as const) {
      this.roads.addStraightRoad({
        id,
        startX: 102,
        startZ: z,
        endX: 374,
        endZ: z,
        width: 16,
        lanes: 4,
      });
    }

    // Intersections with Traffic Lights
    for (const x of [152, 256, 358]) {
      for (const z of [-120, 0, 160]) {
        this.roads.addIntersection({ x, z, sizeX: 16.4, sizeZ: 16.4, withTrafficLights: true });
      }
    }

    // Sidewalks for Ocean Beach city blocks
    const obSidewalks: Array<{ x: number; z: number; w: number; d: number }> = [
      { x: 372, z: 0, w: 12, d: 480 }, // Ocean Drive east promenade
      { x: 307, z: -60, w: 86, d: 104 },
      { x: 307, z: 80, w: 86, d: 144 },
      { x: 307, z: -184, w: 86, d: 112 },
      { x: 307, z: 204, w: 86, d: 72 },
      { x: 204, z: -60, w: 88, d: 104 },
      { x: 204, z: 80, w: 88, d: 144 },
      { x: 204, z: -184, w: 88, d: 112 },
    ];
    for (const sw of obSidewalks) {
      this.roads.addSidewalkBlock(physics, { x: sw.x, z: sw.z, width: sw.w, depth: sw.d });
    }

    // Ocean Beach Public Parking Area
    this.roads.addParkingLot(physics, { x: 298, z: 128, width: 42, depth: 34 });

    // Art Deco Hotels, Resorts, Restaurants, Shops, Residentials
    const buildings: BuildingSpec[] = [
      {
        type: 'art_deco_hotel',
        x: 326,
        z: -32,
        width: 24,
        depth: 30,
        height: 19,
        baseColor: WORLD_CONFIG.palette.pastelPink,
        accentColor: WORLD_CONFIG.palette.neonCyan,
        facingY: Math.PI * 0.5,
        neonSign: 'OCEAN VIEW',
        neonColor: '#ff3ea5',
      },
      {
        type: 'art_deco_hotel',
        x: 326,
        z: -86,
        width: 22,
        depth: 26,
        height: 15,
        baseColor: WORLD_CONFIG.palette.pastelCyan,
        accentColor: WORLD_CONFIG.palette.neonPink,
        facingY: Math.PI * 0.5,
        neonSign: 'COLONY HOTEL',
        neonColor: '#00f5ff',
      },
      {
        type: 'art_deco_hotel',
        x: 326,
        z: 32,
        width: 24,
        depth: 32,
        height: 22,
        baseColor: WORLD_CONFIG.palette.pastelCream,
        accentColor: WORLD_CONFIG.palette.neonPink,
        facingY: Math.PI * 0.5,
        neonSign: 'MALIBU RESORT',
        neonColor: '#ff66c4',
      },
      {
        type: 'restaurant',
        x: 328,
        z: -158,
        width: 20,
        depth: 22,
        height: 9,
        baseColor: WORLD_CONFIG.palette.pastelOrange,
        accentColor: WORLD_CONFIG.palette.neonCyan,
        facingY: Math.PI * 0.5,
        neonSign: 'CAFE 1986',
        neonColor: '#ffc857',
      },
      {
        type: 'shop',
        x: 328,
        z: 202,
        width: 20,
        depth: 24,
        height: 10,
        baseColor: WORLD_CONFIG.palette.pastelMint,
        accentColor: WORLD_CONFIG.palette.neonPink,
        facingY: Math.PI * 0.5,
        neonSign: 'BEACH GEAR',
        neonColor: '#00f5ff',
      },
      {
        type: 'residential',
        x: 280,
        z: -32,
        width: 22,
        depth: 28,
        height: 18,
        baseColor: WORLD_CONFIG.palette.pastelLavender,
        accentColor: WORLD_CONFIG.palette.pastelCream,
        facingY: -Math.PI * 0.5,
      },
      {
        type: 'residential',
        x: 280,
        z: 34,
        width: 22,
        depth: 28,
        height: 21,
        baseColor: WORLD_CONFIG.palette.pastelPink,
        accentColor: WORLD_CONFIG.palette.pastelCyan,
        facingY: -Math.PI * 0.5,
      },
      {
        type: 'art_deco_hotel',
        x: 218,
        z: -48,
        width: 24,
        depth: 30,
        height: 24,
        baseColor: WORLD_CONFIG.palette.pastelCream,
        accentColor: WORLD_CONFIG.palette.neonCyan,
        facingY: Math.PI * 0.5,
        neonSign: 'STARFISH INN',
        neonColor: '#00f5ff',
      },
      {
        type: 'restaurant',
        x: 218,
        z: 32,
        width: 22,
        depth: 22,
        height: 11,
        baseColor: WORLD_CONFIG.palette.pastelOrange,
        accentColor: WORLD_CONFIG.palette.neonPink,
        facingY: Math.PI * 0.5,
        neonSign: 'PALM DINER',
        neonColor: '#ff3ea5',
      },
      {
        type: 'shop',
        x: 184,
        z: -165,
        width: 24,
        depth: 24,
        height: 12,
        baseColor: WORLD_CONFIG.palette.pastelCyan,
        accentColor: WORLD_CONFIG.palette.neonPink,
        facingY: -Math.PI * 0.5,
      },
      {
        type: 'residential',
        x: 184,
        z: 92,
        width: 24,
        depth: 32,
        height: 20,
        baseColor: WORLD_CONFIG.palette.pastelMint,
        accentColor: WORLD_CONFIG.palette.pastelCream,
        facingY: -Math.PI * 0.5,
      },
    ];
    for (const b of buildings) {
      this.buildings.addBuilding(physics, b, obGroup);
    }

    // Palm tree lines along Ocean Drive & Boardwalk & Washington Ave
    this.palms.addLine(375, -220, 375, 220, 18, 0.18);
    this.palms.addLine(394, -220, 394, 220, 16, 0.0);
    this.palms.addLine(267, -210, 267, 210, 14, 0.18);

    // Streetlights, Benches, Trash Bins, Parking Meters, Bus Stops, Signs
    for (let z = -210; z <= 210; z += 42) {
      if (Math.abs(z + 120) < 16 || Math.abs(z) < 16 || Math.abs(z - 160) < 16) continue;
      this.props.addStreetlight({
        x: 367,
        y: 0.18,
        z,
        rotationY: Math.PI,
        neonColor: z % 84 === 0 ? 'pink' : 'cyan',
        addPointLight: Math.abs(z) <= 100,
      });
      this.props.addBench({ x: 374, y: 0.18, z: z + 8, rotationY: -Math.PI * 0.5 });
      this.props.addTrashBin({ x: 374, y: 0.18, z: z + 11 });
      this.props.addParkingMeter({ x: 366.5, y: 0.18, z: z + 4 });
    }
    this.props.addBusStop({ x: 348, y: 0.18, z: 24, rotationY: -Math.PI * 0.5 });
    this.props.addBusStop({ x: 246, y: 0.18, z: -26, rotationY: -Math.PI * 0.5 });
    this.props.addTrafficSign({ x: 349, y: 0.18, z: -12, rotationY: Math.PI * 0.5, kind: 'vice' });
    this.props.addTrafficSign({ x: 367, y: 0.18, z: 12, rotationY: 0, kind: 'speed' });
  }

  private buildDowntownDistrict(physics: PhysicsWorld): void {
    const dtGroup = this.districts.getDistrictGroup('downtown');

    // North-South Avenues (X = -160, -320, -480) connecting south into Industrial Harbor!
    for (const [id, x] of [
      ['dt_bay_ave', -160],
      ['dt_central_ave', -320],
      ['dt_west_ave', -480],
    ] as const) {
      this.roads.addStraightRoad({
        id,
        startX: x,
        startZ: -380,
        endX: x,
        endZ: 200,
        width: 18,
        lanes: 4,
      });
    }

    // East-West Boulevards (Z = -260, -120 bridge alignment, +20, +160 south bridge alignment)
    for (const [id, z] of [
      ['dt_north_blvd', -260],
      ['dt_causeway_blvd', -120],
      ['dt_financial_blvd', 20],
      ['dt_south_blvd', 160],
    ] as const) {
      this.roads.addStraightRoad({
        id,
        startX: -580,
        startZ: z,
        endX: -42,
        endZ: z,
        width: 18,
        lanes: 4,
      });
    }

    // Curved Bayfront Scenic Road along the Downtown waterfront!
    this.roads.addCurvedRoad({
      id: 'dt_bayfront_curve',
      centerX: -120,
      centerZ: -120,
      radius: 62,
      startAngle: -Math.PI * 0.5,
      endAngle: Math.PI * 0.5,
      width: 14,
      lanes: 2,
      segments: 20,
    });

    // Traffic Intersections with Traffic Lights
    for (const x of [-480, -320, -160]) {
      for (const z of [-260, -120, 20, 160]) {
        this.roads.addIntersection({ x, z, sizeX: 18.4, sizeZ: 18.4, withTrafficLights: true });
      }
    }

    // Downtown Sidewalk Blocks
    const dtSidewalks: Array<{ x: number; z: number; w: number; d: number }> = [
      { x: -240, z: -190, w: 140, d: 120 },
      { x: -240, z: -50, w: 140, d: 120 },
      { x: -240, z: 90, w: 140, d: 120 },
      { x: -400, z: -190, w: 140, d: 120 },
      { x: -400, z: -50, w: 140, d: 120 },
      { x: -400, z: 90, w: 140, d: 120 },
      { x: -550, z: -190, w: 110, d: 120 },
      { x: -550, z: -50, w: 110, d: 120 },
      { x: -550, z: 90, w: 110, d: 120 },
    ];
    for (const sw of dtSidewalks) {
      this.roads.addSidewalkBlock(physics, { x: sw.x, z: sw.z, width: sw.w, depth: sw.d });
    }

    // Skyscrapers, Financial District Towers, Office Buildings, Parking Garage
    const towers: BuildingSpec[] = [
      {
        type: 'skyscraper',
        x: -220,
        z: -190,
        width: 34,
        depth: 34,
        height: 68,
        baseColor: 0x2d3a5c,
        accentColor: WORLD_CONFIG.palette.neonPink,
        facingY: Math.PI * 0.5,
        neonSign: 'VICE FINANCIAL',
        neonColor: '#ff3ea5',
        hasHelipad: true,
      },
      {
        type: 'skyscraper',
        x: -265,
        z: -190,
        width: 30,
        depth: 32,
        height: 54,
        baseColor: 0x244963,
        accentColor: WORLD_CONFIG.palette.neonCyan,
        facingY: Math.PI * 0.5,
      },
      {
        type: 'office',
        x: -220,
        z: -50,
        width: 32,
        depth: 36,
        height: 38,
        baseColor: 0x4b3f72,
        accentColor: WORLD_CONFIG.palette.neonGold,
        facingY: Math.PI * 0.5,
        neonSign: 'SUNSET CORP',
        neonColor: '#00f5ff',
      },
      {
        type: 'parking_garage',
        x: -270,
        z: -50,
        width: 36,
        depth: 32,
        height: 18,
        baseColor: 0x6f7685,
        accentColor: WORLD_CONFIG.palette.neonCyan,
        facingY: 0,
      },
      {
        type: 'skyscraper',
        x: -400,
        z: -190,
        width: 38,
        depth: 36,
        height: 76,
        baseColor: 0x202b47,
        accentColor: WORLD_CONFIG.palette.neonCyan,
        facingY: Math.PI * 0.5,
        neonSign: 'BISCAYNE TOWER',
        neonColor: '#00f5ff',
        hasHelipad: true,
      },
      {
        type: 'office',
        x: -400,
        z: -50,
        width: 34,
        depth: 32,
        height: 44,
        baseColor: 0x5c3c6b,
        accentColor: WORLD_CONFIG.palette.neonPink,
        facingY: 0,
      },
      {
        type: 'skyscraper',
        x: -395,
        z: 90,
        width: 32,
        depth: 34,
        height: 58,
        baseColor: 0x28475e,
        accentColor: WORLD_CONFIG.palette.neonPink,
        facingY: Math.PI * 0.5,
      },
      {
        type: 'shop',
        x: -225,
        z: 90,
        width: 30,
        depth: 28,
        height: 14,
        baseColor: WORLD_CONFIG.palette.pastelCream,
        accentColor: WORLD_CONFIG.palette.neonPink,
        facingY: 0,
        neonSign: 'VICE MALL',
        neonColor: '#ff3ea5',
      },
      {
        type: 'office',
        x: -550,
        z: -50,
        width: 32,
        depth: 34,
        height: 42,
        baseColor: 0x39445e,
        accentColor: WORLD_CONFIG.palette.neonCyan,
        facingY: Math.PI * 0.5,
      },
    ];
    for (const t of towers) {
      this.buildings.addBuilding(physics, t, dtGroup);
    }

    // Downtown Neon Billboards, Streetlights, Bus Stops, Barriers
    this.props.addNeonSign({
      x: -170,
      y: 12,
      z: -120,
      text: 'DOWNTOWN VICE',
      color: '#ff3ea5',
      width: 14,
      height: 3.4,
      rotationY: Math.PI * 0.5,
    });
    this.props.addNeonSign({
      x: -320,
      y: 13,
      z: 32,
      text: '88.3 WAVE FM',
      color: '#00f5ff',
      width: 14,
      height: 3.4,
    });

    for (let z = -340; z <= 140; z += 65) {
      this.props.addStreetlight({
        x: -149,
        y: 0.18,
        z,
        rotationY: Math.PI,
        neonColor: 'cyan',
        addPointLight: Math.abs(z + 120) < 70,
      });
      this.props.addStreetlight({
        x: -309,
        y: 0.18,
        z,
        rotationY: Math.PI,
        neonColor: 'pink',
      });
    }
    this.palms.addLine(-148, -320, -148, 130, 12, 0.18);
    this.props.addBusStop({ x: -172, y: 0.18, z: -60, rotationY: Math.PI * 0.5 });
    this.props.addTrafficSign({ x: -148, y: 0.18, z: -105, rotationY: 0, kind: 'stop' });
  }

  private buildIndustrialHarborDistrict(physics: PhysicsWorld): void {
    const indGroup = this.districts.getDistrictGroup('industrial_harbor');

    // Continue Downtown Avenues (X = -160, -320) seamlessly down to Z=560!
    for (const [id, x] of [
      ['harbor_east_rd', -160],
      ['harbor_west_rd', -320],
    ] as const) {
      this.roads.addStraightRoad({
        id,
        startX: x,
        startZ: 200,
        endX: x,
        endZ: 560,
        width: 18,
        lanes: 4,
      });
    }

    // East-West Industrial Roads (Z = 280, Z = 440)
    for (const [id, z] of [
      ['harbor_north_rd', 280],
      ['harbor_south_rd', 440],
    ] as const) {
      this.roads.addStraightRoad({
        id,
        startX: -410,
        startZ: z,
        endX: -50,
        endZ: z,
        width: 16,
        lanes: 2,
      });
    }

    for (const x of [-320, -160]) {
      for (const z of [280, 440]) {
        this.roads.addIntersection({ x, z, sizeX: 18, sizeZ: 18, withTrafficLights: false });
      }
    }

    // Harbor Docks & Concrete Piers extending east over the water (X: -40..+24)!
    const dockMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x6f7582, roughness: 0.88 }));
    for (const dockZ of [290, 410, 520]) {
      const dock = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(68, 1.4, 34)), dockMat);
      dock.position.set(-10, 0.3, dockZ);
      dock.castShadow = true;
      dock.receiveShadow = true;
      indGroup.add(dock);

      physics.createStaticBox({
        position: { x: -10, y: 0.3, z: dockZ },
        halfExtents: { x: 34, y: 0.7, z: 17 },
      });

      // Dockside cranes on first two piers
      if (dockZ !== 520) {
        this.buildings.addHarborCrane(physics, { x: 6, z: dockZ, rotationY: Math.PI * 0.5 }, indGroup);
      }
    }

    // Industrial Parking Lot
    this.roads.addParkingLot(physics, { x: -240, z: 235, width: 64, depth: 36 });

    // Warehouses & Harbor Buildings
    const industrialBuildings: BuildingSpec[] = [
      {
        type: 'warehouse',
        x: -240,
        z: 345,
        width: 48,
        depth: 34,
        height: 13,
        baseColor: 0x707885,
        accentColor: WORLD_CONFIG.palette.pastelOrange,
        facingY: 0,
      },
      {
        type: 'warehouse',
        x: -240,
        z: 515,
        width: 52,
        depth: 36,
        height: 14,
        baseColor: 0x5c6675,
        accentColor: WORLD_CONFIG.palette.neonCyan,
        facingY: Math.PI,
      },
      {
        type: 'harbor_building',
        x: -105,
        z: 235,
        width: 28,
        depth: 22,
        height: 11,
        baseColor: 0xd9cfc1,
        accentColor: WORLD_CONFIG.palette.harborRust,
        facingY: Math.PI * 0.5,
        neonSign: 'VICE PORT',
        neonColor: '#ffc857',
      },
      {
        type: 'warehouse',
        x: -375,
        z: 360,
        width: 38,
        depth: 44,
        height: 15,
        baseColor: 0x7a5c54,
        accentColor: WORLD_CONFIG.palette.pastelOrange,
        facingY: Math.PI * 0.5,
      },
    ];
    for (const b of industrialBuildings) {
      this.buildings.addBuilding(physics, b, indGroup);
    }

    // Stacked Shipping Containers across the container yard
    const containerColors = [0xc93b3b, 0x1d70b8, 0xd9822b, 0x1e8f7a];
    const yardSlots: Array<[number, number, number]> = [
      [-92, 0, 315],
      [-92, 2.6, 315],
      [-100, 0, 315],
      [-92, 0, 415],
      [-100, 0, 415],
      [-100, 2.6, 415],
      [-108, 0, 480],
      [-116, 0, 480],
    ];
    for (let i = 0; i < yardSlots.length; i++) {
      const [cx, cy, cz] = yardSlots[i]!;
      this.buildings.addShippingContainer(
        physics,
        {
          x: cx,
          y: cy,
          z: cz,
          color: containerColors[i % containerColors.length]!,
          rotationY: i % 3 === 0 ? Math.PI * 0.5 : 0,
        },
        indGroup
      );
    }

    // Perimeter Harbor Fences, Road Barriers & Industrial Streetlights
    this.props.addFence({ x: -42, y: 0, z: 350, length: 64, rotationY: Math.PI * 0.5 });
    this.props.addFence({ x: -42, y: 0, z: 465, length: 64, rotationY: Math.PI * 0.5 });
    this.props.addBarrier({ x: -135, y: 0, z: 270, length: 6, striped: true });
    this.props.addBarrier({ x: -135, y: 0, z: 430, length: 6, striped: true });

    for (let z = 240; z <= 520; z += 70) {
      this.props.addStreetlight({
        x: -148,
        y: 0.1,
        z,
        rotationY: Math.PI,
        neonColor: 'gold',
      });
    }
  }

  private buildDynamicProps(physics: PhysicsWorld): void {
    // Pushable beach balls on Ocean Beach sand
    const ballGeo = this.trackGeo(new THREE.SphereGeometry(0.68, 16, 12));
    const ballColors = [WORLD_CONFIG.palette.neonCyan, WORLD_CONFIG.palette.neonPink, WORLD_CONFIG.palette.neonGold];
    for (let i = 0; i < ballColors.length; i++) {
      const mat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: ballColors[i], roughness: 0.32, metalness: 0.1 })
      );
      const ball = new THREE.Mesh(ballGeo, mat);
      ball.position.set(418 + i * 4, 0.7, 14 + i * 3);
      ball.castShadow = true;
      this.group.add(ball);
      physics.createDynamicSphere(ball, 0.68, 2.5, 0.74);
    }

    // Pushable neon crates near Ocean Drive & Harbor dock
    const crateGeo = this.trackGeo(new THREE.BoxGeometry(1.15, 1.15, 1.15));
    const crateMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xff6b9d, roughness: 0.45 })
    );
    for (const [x, y, z] of [
      [368, 0.85, 8],
      [369.5, 0.85, 8],
      [-98, 0.8, 290],
    ] as const) {
      const crate = new THREE.Mesh(crateGeo, crateMat);
      crate.position.set(x, y, z);
      crate.castShadow = true;
      crate.receiveShadow = true;
      this.group.add(crate);
      physics.createDynamicBox(crate, { x: 0.575, y: 0.575, z: 0.575 }, 14, 0.2);
    }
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
