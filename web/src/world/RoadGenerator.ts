import * as THREE from 'three';
import { CollisionGroup } from '../physics/Collision';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { WORLD_CONFIG } from './WorldConfig';

export interface RoadNode {
  id: string;
  x: number;
  z: number;
}

export interface RoadEdge {
  from: string;
  to: string;
  lanes: number;
  speedLimit: number;
  waypoints: Array<{ x: number; z: number }>;
}

export interface RoadGraph {
  nodes: RoadNode[];
  edges: RoadEdge[];
}

export interface StraightRoadSpec {
  id: string;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  width: number;
  lanes: number;
  speedLimit?: number;
}

export interface CurvedRoadSpec {
  id: string;
  centerX: number;
  centerZ: number;
  radius: number;
  startAngle: number;
  endAngle: number;
  width: number;
  lanes: number;
  segments?: number;
}

export interface IntersectionSpec {
  x: number;
  z: number;
  sizeX: number;
  sizeZ: number;
  withTrafficLights?: boolean;
}

export interface SidewalkSpec {
  x: number;
  z: number;
  width: number;
  depth: number;
}

export interface ParkingLotSpec {
  x: number;
  z: number;
  width: number;
  depth: number;
  baysCount?: number;
}

/**
 * Reusable road, curved avenue, sidewalk, intersection, traffic-light, and
 * parking-lot generator. Outputs a RoadGraph for future Milestone traffic AI.
 */
export class RoadGenerator {
  public readonly group = new THREE.Group();
  public readonly roadGraph: RoadGraph = { nodes: [], edges: [] };

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly roadMat4Lane: THREE.MeshStandardMaterial;
  private readonly roadMat2Lane: THREE.MeshStandardMaterial;
  private readonly intersectionMat: THREE.MeshStandardMaterial;
  private readonly sidewalkMat: THREE.MeshStandardMaterial;
  private readonly parkingMat: THREE.MeshStandardMaterial;

  private readonly trafficLightPositions: Array<{ x: number; z: number; rotY: number }> = [];

  constructor() {
    const tex4 = this.createAsphaltTexture(4);
    const tex2 = this.createAsphaltTexture(2);
    const texCross = this.createIntersectionTexture();
    const texParking = this.createParkingLotTexture();

    this.roadMat4Lane = this.trackMat(
      new THREE.MeshStandardMaterial({ map: tex4, roughness: 0.72, metalness: 0.06 })
    );
    this.roadMat2Lane = this.trackMat(
      new THREE.MeshStandardMaterial({ map: tex2, roughness: 0.72, metalness: 0.06 })
    );
    this.intersectionMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: texCross, roughness: 0.72, metalness: 0.06 })
    );
    this.sidewalkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: WORLD_CONFIG.palette.sidewalk, roughness: 0.85 })
    );
    this.parkingMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: texParking, roughness: 0.78 })
    );
  }

  public addStraightRoad(spec: StraightRoadSpec): void {
    const dx = spec.endX - spec.startX;
    const dz = spec.endZ - spec.startZ;
    const length = Math.hypot(dx, dz);
    if (length < 0.1) return;

    const midX = (spec.startX + spec.endX) * 0.5;
    const midZ = (spec.startZ + spec.endZ) * 0.5;
    const angle = Math.atan2(dx, dz);

    const tex = (spec.lanes >= 4 ? this.roadMat4Lane.map : this.roadMat2Lane.map)!.clone();
    tex.needsUpdate = true;
    tex.repeat.set(1, Math.max(1, Math.round(length / 18)));
    this.textures.push(tex);

    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, metalness: 0.06 })
    );

    const geo = this.trackGeo(new THREE.PlaneGeometry(spec.width, length));
    geo.rotateX(-Math.PI / 2);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(midX, 0.015, midZ);
    mesh.rotation.y = angle;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    this.registerGraphSegment(
      spec.id,
      spec.startX,
      spec.startZ,
      spec.endX,
      spec.endZ,
      spec.lanes,
      spec.speedLimit ?? 50
    );
  }

  public addCurvedRoad(spec: CurvedRoadSpec): void {
    const segs = spec.segments ?? 18;
    const halfW = spec.width * 0.5;
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const waypoints: Array<{ x: number; z: number }> = [];

    let arcLen = 0;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const angle = spec.startAngle + (spec.endAngle - spec.startAngle) * t;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);

      const innerR = spec.radius - halfW;
      const outerR = spec.radius + halfW;

      positions.push(
        spec.centerX + cosA * innerR,
        0.022,
        spec.centerZ + sinA * innerR,
        spec.centerX + cosA * outerR,
        0.022,
        spec.centerZ + sinA * outerR
      );
      normals.push(0, 1, 0, 0, 1, 0);

      if (i > 0) {
        const prevAngle = spec.startAngle + (spec.endAngle - spec.startAngle) * ((i - 1) / segs);
        arcLen += Math.abs(angle - prevAngle) * spec.radius;
      }
      const vCoord = arcLen / 18;
      uvs.push(0, vCoord, 1, vCoord);

      waypoints.push({
        x: spec.centerX + cosA * spec.radius,
        z: spec.centerZ + sinA * spec.radius,
      });

      if (i < segs) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }

    const geo = this.trackGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const mat = spec.lanes >= 4 ? this.roadMat4Lane : this.roadMat2Lane;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.group.add(mesh);

    const startPt = waypoints[0]!;
    const endPt = waypoints[waypoints.length - 1]!;
    this.roadGraph.nodes.push(
      { id: `${spec.id}_start`, x: startPt.x, z: startPt.z },
      { id: `${spec.id}_end`, x: endPt.x, z: endPt.z }
    );
    this.roadGraph.edges.push({
      from: `${spec.id}_start`,
      to: `${spec.id}_end`,
      lanes: spec.lanes,
      speedLimit: 45,
      waypoints,
    });
  }

  public addIntersection(spec: IntersectionSpec): void {
    const geo = this.trackGeo(new THREE.PlaneGeometry(spec.sizeX, spec.sizeZ));
    geo.rotateX(-Math.PI / 2);

    const mesh = new THREE.Mesh(geo, this.intersectionMat);
    mesh.position.set(spec.x, 0.025, spec.z);
    mesh.receiveShadow = true;
    this.group.add(mesh);

    if (spec.withTrafficLights) {
      const hw = spec.sizeX * 0.5 + 1.2;
      const hd = spec.sizeZ * 0.5 + 1.2;
      this.trafficLightPositions.push(
        { x: spec.x + hw, z: spec.z + hd, rotY: Math.PI },
        { x: spec.x - hw, z: spec.z - hd, rotY: 0 }
      );
    }
  }

  public addSidewalkBlock(physics: PhysicsWorld, spec: SidewalkSpec): void {
    const h = WORLD_CONFIG.sidewalkHeight;
    const geo = this.trackGeo(new THREE.BoxGeometry(spec.width, h, spec.depth));
    const mesh = new THREE.Mesh(geo, this.sidewalkMat);
    mesh.position.set(spec.x, h * 0.5, spec.z);
    mesh.receiveShadow = true;
    this.group.add(mesh);

    physics.createStaticBox({
      position: { x: spec.x, y: h * 0.5, z: spec.z },
      halfExtents: { x: spec.width * 0.5, y: h * 0.5, z: spec.depth * 0.5 },
      collisionGroup: CollisionGroup.WORLD | CollisionGroup.FOOTPATH,
    });
  }

  public addParkingLot(physics: PhysicsWorld, spec: ParkingLotSpec): void {
    const slabGeo = this.trackGeo(new THREE.BoxGeometry(spec.width, 0.1, spec.depth));
    const slab = new THREE.Mesh(slabGeo, this.parkingMat);
    slab.position.set(spec.x, 0.05, spec.z);
    slab.receiveShadow = true;
    this.group.add(slab);

    physics.createStaticBox({
      position: { x: spec.x, y: 0.05, z: spec.z },
      halfExtents: { x: spec.width * 0.5, y: 0.05, z: spec.depth * 0.5 },
    });
  }

  /**
   * Builds instanced traffic signal poles and glowing signal heads for all
   * registered intersections.
   */
  public buildTrafficLights(physics: PhysicsWorld): void {
    if (this.trafficLightPositions.length === 0) return;

    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(0.12, 0.16, 5.4, 8));
    const armGeo = this.trackGeo(new THREE.BoxGeometry(3.2, 0.14, 0.14));
    const boxGeo = this.trackGeo(new THREE.BoxGeometry(0.38, 1.0, 0.34));
    const greenGeo = this.trackGeo(new THREE.SphereGeometry(0.11, 8, 8));

    const poleMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2a2f42, metalness: 0.65, roughness: 0.35 })
    );
    const housingMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x161822, roughness: 0.5 })
    );
    const greenLightMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0x22ff88 })
    );

    const count = this.trafficLightPositions.length;
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, count);
    const arms = new THREE.InstancedMesh(armGeo, poleMat, count);
    const housings = new THREE.InstancedMesh(boxGeo, housingMat, count);
    const lights = new THREE.InstancedMesh(greenGeo, greenLightMat, count);
    poles.castShadow = true;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const tl = this.trafficLightPositions[i]!;
      const cosR = Math.cos(tl.rotY);
      const sinR = Math.sin(tl.rotY);

      dummy.position.set(tl.x, 2.7, tl.z);
      dummy.rotation.set(0, tl.rotY, 0);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tl.x + cosR * 1.5, 5.25, tl.z - sinR * 1.5);
      dummy.updateMatrix();
      arms.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tl.x + cosR * 2.5, 4.9, tl.z - sinR * 2.5);
      dummy.updateMatrix();
      housings.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tl.x + cosR * 2.5, 4.6, tl.z - sinR * 2.5);
      dummy.updateMatrix();
      lights.setMatrixAt(i, dummy.matrix);

      physics.createStaticCylinder(tl.x, 2.7, tl.z, 2.7, 0.22);
    }

    poles.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    housings.instanceMatrix.needsUpdate = true;
    lights.instanceMatrix.needsUpdate = true;
    this.group.add(poles, arms, housings, lights);
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
  }

  private registerGraphSegment(
    id: string,
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    lanes: number,
    speedLimit: number
  ): void {
    const startId = `${id}_a`;
    const endId = `${id}_b`;
    this.roadGraph.nodes.push({ id: startId, x: x1, z: z1 }, { id: endId, x: x2, z: z2 });
    this.roadGraph.edges.push({
      from: startId,
      to: endId,
      lanes,
      speedLimit,
      waypoints: [
        { x: x1, z: z1 },
        { x: (x1 + x2) * 0.5, z: (z1 + z2) * 0.5 },
        { x: x2, z: z2 },
      ],
    });
  }

  private createAsphaltTexture(lanes: number): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#252632';
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let i = 0; i < 650; i++) {
      ctx.fillRect((i * 47) % 256, (i * 89) % 256, 2, 2);
    }

    // Double yellow centerline.
    ctx.fillStyle = '#f5c542';
    ctx.fillRect(122, 0, 4, 256);
    ctx.fillRect(130, 0, 4, 256);

    // Dashed white lane dividers for 4-lane boulevards.
    if (lanes >= 4) {
      ctx.fillStyle = '#e5e7eb';
      for (let y = 8; y < 256; y += 48) {
        ctx.fillRect(66, y, 4, 24);
        ctx.fillRect(186, y, 4, 24);
      }
    }

    // White shoulder lines.
    ctx.fillStyle = '#d1d5db';
    ctx.fillRect(8, 0, 4, 256);
    ctx.fillRect(244, 0, 4, 256);

    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createIntersectionTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#262834';
    ctx.fillRect(0, 0, 256, 256);

    // Zebra crosswalk stripes on all 4 sides.
    ctx.fillStyle = '#eceef4';
    for (let i = 28; i < 228; i += 24) {
      ctx.fillRect(i, 10, 12, 28);
      ctx.fillRect(i, 218, 12, 28);
      ctx.fillRect(10, i, 28, 12);
      ctx.fillRect(218, i, 28, 12);
    }

    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createParkingLotTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#2c2f3b';
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = '#f8fafc';
    for (let x = 24; x <= 232; x += 36) {
      ctx.fillRect(x, 12, 3, 70);
      ctx.fillRect(x, 174, 3, 70);
    }
    ctx.fillRect(24, 12, 211, 3);
    ctx.fillRect(24, 241, 211, 3);

    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 2);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private trackTex<T extends THREE.Texture>(t: T): T {
    this.textures.push(t);
    return t;
  }
}
