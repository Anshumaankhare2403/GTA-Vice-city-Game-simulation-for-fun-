import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { WORLD_CONFIG } from './WorldConfig';

export interface PropTransform {
  x: number;
  y: number;
  z: number;
  rotationY?: number;
}

export interface StreetlightPlacement extends PropTransform {
  neonColor?: 'pink' | 'cyan' | 'gold';
  addPointLight?: boolean;
}

export interface BarrierPlacement extends PropTransform {
  length?: number;
  striped?: boolean;
}

export interface FencePlacement extends PropTransform {
  length: number;
  height?: number;
}

export interface NeonSignPlacement extends PropTransform {
  text: string;
  color: string;
  width?: number;
  height?: number;
}

/**
 * Reusable procedural city props system (streetlights, benches, trash bins,
 * traffic signs, road barriers, neon signs, bus stops, fences, parking meters).
 * Uses InstancedMesh for high-count props to minimize draw calls.
 */
export class StreetPropsSystem {
  public readonly group = new THREE.Group();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly streetlights: StreetlightPlacement[] = [];
  private readonly benches: PropTransform[] = [];
  private readonly trashBins: PropTransform[] = [];
  private readonly parkingMeters: PropTransform[] = [];
  private readonly trafficSigns: Array<PropTransform & { kind: 'stop' | 'speed' | 'vice' }> = [];
  private readonly barriers: BarrierPlacement[] = [];
  private readonly fences: FencePlacement[] = [];
  private readonly busStops: PropTransform[] = [];
  private readonly neonSigns: NeonSignPlacement[] = [];

  public addStreetlight(item: StreetlightPlacement): void {
    this.streetlights.push(item);
  }

  public addBench(item: PropTransform): void {
    this.benches.push(item);
  }

  public addTrashBin(item: PropTransform): void {
    this.trashBins.push(item);
  }

  public addParkingMeter(item: PropTransform): void {
    this.parkingMeters.push(item);
  }

  public addTrafficSign(item: PropTransform & { kind: 'stop' | 'speed' | 'vice' }): void {
    this.trafficSigns.push(item);
  }

  public addBarrier(item: BarrierPlacement): void {
    this.barriers.push(item);
  }

  public addFence(item: FencePlacement): void {
    this.fences.push(item);
  }

  public addBusStop(item: PropTransform): void {
    this.busStops.push(item);
  }

  public addNeonSign(item: NeonSignPlacement): void {
    this.neonSigns.push(item);
  }

  public build(physics: PhysicsWorld): void {
    this.buildStreetlights(physics);
    this.buildBenches(physics);
    this.buildTrashBins();
    this.buildParkingMeters();
    this.buildTrafficSigns();
    this.buildBarriers(physics);
    this.buildFences(physics);
    this.buildBusStops(physics);
    this.buildNeonSigns();
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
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

  private buildStreetlights(physics: PhysicsWorld): void {
    if (this.streetlights.length === 0) return;

    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 6.2, 8));
    const armGeo = this.trackGeo(new THREE.BoxGeometry(1.6, 0.12, 0.12));
    const bulbGeo = this.trackGeo(new THREE.BoxGeometry(0.65, 0.16, 0.28));

    const poleMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x25283d, metalness: 0.65, roughness: 0.35 })
    );
    const bulbMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, this.streetlights.length);
    const arms = new THREE.InstancedMesh(armGeo, poleMat, this.streetlights.length);
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, this.streetlights.length);
    poles.castShadow = true;

    const dummy = new THREE.Object3D();
    const colorMap: Record<'pink' | 'cyan' | 'gold', THREE.Color> = {
      pink: new THREE.Color(WORLD_CONFIG.palette.neonPink),
      cyan: new THREE.Color(WORLD_CONFIG.palette.neonCyan),
      gold: new THREE.Color(WORLD_CONFIG.palette.neonGold),
    };

    for (let i = 0; i < this.streetlights.length; i++) {
      const s = this.streetlights[i]!;
      const rot = s.rotationY ?? 0;
      const cosR = Math.cos(rot);
      const sinR = Math.sin(rot);

      dummy.position.set(s.x, s.y + 3.1, s.z);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x + cosR * 0.75, s.y + 6.1, s.z - sinR * 0.75);
      dummy.updateMatrix();
      arms.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x + cosR * 1.35, s.y + 5.96, s.z - sinR * 1.35);
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
      const tint = colorMap[s.neonColor ?? (i % 2 === 0 ? 'cyan' : 'pink')];
      bulbs.setColorAt(i, tint);

      if (s.addPointLight) {
        const pt = new THREE.PointLight(tint.getHex(), 20, 30, 1.5);
        pt.position.set(s.x + cosR * 1.35, s.y + 5.7, s.z - sinR * 1.35);
        this.group.add(pt);
      }

      physics.createStaticCylinder(s.x, s.y + 3.1, s.z, 3.1, 0.22);
    }

    poles.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;
    this.group.add(poles, arms, bulbs);
  }

  private buildBenches(physics: PhysicsWorld): void {
    if (this.benches.length === 0) return;

    const seatGeo = this.trackGeo(new THREE.BoxGeometry(1.9, 0.14, 0.58));
    const backGeo = this.trackGeo(new THREE.BoxGeometry(1.9, 0.45, 0.1));
    const woodMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x9b6442, roughness: 0.75 }));
    const frameMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x1e2230, metalness: 0.6 }));

    const seats = new THREE.InstancedMesh(seatGeo, woodMat, this.benches.length);
    const backs = new THREE.InstancedMesh(backGeo, frameMat, this.benches.length);
    seats.castShadow = true;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < this.benches.length; i++) {
      const b = this.benches[i]!;
      const rot = b.rotationY ?? 0;

      dummy.position.set(b.x, b.y + 0.45, b.z);
      dummy.rotation.set(0, rot, 0);
      dummy.updateMatrix();
      seats.setMatrixAt(i, dummy.matrix);

      dummy.position.set(
        b.x - Math.sin(rot) * 0.24,
        b.y + 0.72,
        b.z - Math.cos(rot) * 0.24
      );
      dummy.updateMatrix();
      backs.setMatrixAt(i, dummy.matrix);

      physics.createStaticBox({
        position: { x: b.x, y: b.y + 0.45, z: b.z },
        halfExtents: { x: 0.95, y: 0.45, z: 0.35 },
        rotationY: rot,
      });
    }

    seats.instanceMatrix.needsUpdate = true;
    backs.instanceMatrix.needsUpdate = true;
    this.group.add(seats, backs);
  }

  private buildTrashBins(): void {
    if (this.trashBins.length === 0) return;

    const binGeo = this.trackGeo(new THREE.CylinderGeometry(0.28, 0.25, 0.9, 10));
    const binMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x267988, roughness: 0.45, metalness: 0.4 })
    );
    const bins = new THREE.InstancedMesh(binGeo, binMat, this.trashBins.length);
    bins.castShadow = true;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < this.trashBins.length; i++) {
      const t = this.trashBins[i]!;
      dummy.position.set(t.x, t.y + 0.45, t.z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      bins.setMatrixAt(i, dummy.matrix);
    }
    bins.instanceMatrix.needsUpdate = true;
    this.group.add(bins);
  }

  private buildParkingMeters(): void {
    if (this.parkingMeters.length === 0) return;

    const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.045, 0.055, 1.15, 6));
    const headGeo = this.trackGeo(new THREE.BoxGeometry(0.16, 0.25, 0.12));
    const metalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x9aa3b2, metalness: 0.75, roughness: 0.3 })
    );

    const posts = new THREE.InstancedMesh(postGeo, metalMat, this.parkingMeters.length);
    const heads = new THREE.InstancedMesh(headGeo, metalMat, this.parkingMeters.length);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < this.parkingMeters.length; i++) {
      const m = this.parkingMeters[i]!;
      dummy.position.set(m.x, m.y + 0.58, m.z);
      dummy.rotation.set(0, m.rotationY ?? 0, 0);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);

      dummy.position.set(m.x, m.y + 1.2, m.z);
      dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);
    }

    posts.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    this.group.add(posts, heads);
  }

  private buildTrafficSigns(): void {
    if (this.trafficSigns.length === 0) return;

    const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.045, 0.05, 2.7, 6));
    const postMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xbac2cf, metalness: 0.7, roughness: 0.35 })
    );

    const posts = new THREE.InstancedMesh(postGeo, postMat, this.trafficSigns.length);
    const dummy = new THREE.Object3D();

    const signTextures: Record<'stop' | 'speed' | 'vice', THREE.CanvasTexture> = {
      stop: this.createSignTexture('STOP', '#cc1e2c', '#ffffff'),
      speed: this.createSignTexture('45 MPH', '#f5f5f5', '#111111'),
      vice: this.createSignTexture('OCEAN DR', '#0b8a62', '#ffffff'),
    };

    const signGeo = this.trackGeo(new THREE.BoxGeometry(0.8, 0.65, 0.05));
    const signMats: Record<'stop' | 'speed' | 'vice', THREE.MeshStandardMaterial> = {
      stop: this.trackMat(new THREE.MeshStandardMaterial({ map: signTextures.stop, roughness: 0.4 })),
      speed: this.trackMat(new THREE.MeshStandardMaterial({ map: signTextures.speed, roughness: 0.4 })),
      vice: this.trackMat(new THREE.MeshStandardMaterial({ map: signTextures.vice, roughness: 0.4 })),
    };

    for (let i = 0; i < this.trafficSigns.length; i++) {
      const ts = this.trafficSigns[i]!;
      const rot = ts.rotationY ?? 0;

      dummy.position.set(ts.x, ts.y + 1.35, ts.z);
      dummy.rotation.set(0, rot, 0);
      dummy.updateMatrix();
      posts.setMatrixAt(i, dummy.matrix);

      const plate = new THREE.Mesh(signGeo, signMats[ts.kind]);
      plate.position.set(ts.x, ts.y + 2.45, ts.z);
      plate.rotation.y = rot;
      plate.castShadow = true;
      this.group.add(plate);
    }

    posts.instanceMatrix.needsUpdate = true;
    this.group.add(posts);
  }

  private buildBarriers(physics: PhysicsWorld): void {
    if (this.barriers.length === 0) return;

    const concreteMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x9fa4ad, roughness: 0.85 })
    );
    const hazardMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff9a2e,
        emissive: 0x3b1800,
        roughness: 0.55,
      })
    );

    for (const b of this.barriers) {
      const length = b.length ?? 3.6;
      const rot = b.rotationY ?? 0;
      const geo = this.trackGeo(new THREE.BoxGeometry(length, 0.9, 0.55));
      const mesh = new THREE.Mesh(geo, b.striped ? hazardMat : concreteMat);
      mesh.position.set(b.x, b.y + 0.45, b.z);
      mesh.rotation.y = rot;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);

      physics.createStaticBox({
        position: { x: b.x, y: b.y + 0.45, z: b.z },
        halfExtents: { x: length * 0.5, y: 0.45, z: 0.28 },
        rotationY: rot,
      });
    }
  }

  private buildFences(physics: PhysicsWorld): void {
    if (this.fences.length === 0) return;

    const fenceMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x8d99ae,
        metalness: 0.6,
        roughness: 0.45,
        transparent: true,
        opacity: 0.72,
      })
    );
    const postMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.7, roughness: 0.4 })
    );

    for (const f of this.fences) {
      const height = f.height ?? 2.3;
      const rot = f.rotationY ?? 0;
      const panelGeo = this.trackGeo(new THREE.BoxGeometry(f.length, height, 0.1));
      const panel = new THREE.Mesh(panelGeo, fenceMat);
      panel.position.set(f.x, f.y + height * 0.5, f.z);
      panel.rotation.y = rot;
      this.group.add(panel);

      // Top rail bar for visual definition.
      const railGeo = this.trackGeo(new THREE.BoxGeometry(f.length, 0.1, 0.16));
      const rail = new THREE.Mesh(railGeo, postMat);
      rail.position.set(f.x, f.y + height, f.z);
      rail.rotation.y = rot;
      this.group.add(rail);

      physics.createStaticBox({
        position: { x: f.x, y: f.y + height * 0.5, z: f.z },
        halfExtents: { x: f.length * 0.5, y: height * 0.5, z: 0.12 },
        rotationY: rot,
      });
    }
  }

  private buildBusStops(physics: PhysicsWorld): void {
    if (this.busStops.length === 0) return;

    const frameMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x20263a, metalness: 0.65, roughness: 0.35 })
    );
    const roofMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: WORLD_CONFIG.palette.pastelCyan,
        emissive: 0x064852,
        emissiveIntensity: 0.4,
        roughness: 0.35,
      })
    );
    const glassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xb6f5ff,
        transparent: true,
        opacity: 0.42,
        roughness: 0.15,
      })
    );

    const roofGeo = this.trackGeo(new THREE.BoxGeometry(4.2, 0.18, 1.8));
    const backGeo = this.trackGeo(new THREE.BoxGeometry(4.0, 2.5, 0.08));
    const pillarGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 2.6, 0.14));

    for (const bs of this.busStops) {
      const shelter = new THREE.Group();
      shelter.position.set(bs.x, bs.y, bs.z);
      shelter.rotation.y = bs.rotationY ?? 0;

      const roof = new THREE.Mesh(roofGeo, roofMat);
      roof.position.y = 2.65;
      roof.castShadow = true;
      shelter.add(roof);

      const back = new THREE.Mesh(backGeo, glassMat);
      back.position.set(0, 1.35, -0.78);
      shelter.add(back);

      for (const px of [-1.95, 1.95]) {
        const pillar = new THREE.Mesh(pillarGeo, frameMat);
        pillar.position.set(px, 1.3, -0.78);
        pillar.castShadow = true;
        shelter.add(pillar);
      }

      this.group.add(shelter);

      physics.createStaticBox({
        position: { x: bs.x, y: bs.y + 1.3, z: bs.z },
        halfExtents: { x: 2.0, y: 1.3, z: 0.75 },
        rotationY: bs.rotationY ?? 0,
      });
    }
  }

  private buildNeonSigns(): void {
    for (const ns of this.neonSigns) {
      const w = ns.width ?? 8;
      const h = ns.height ?? 2.2;
      const tex = this.createNeonTexture(ns.text, ns.color);
      const geo = this.trackGeo(new THREE.BoxGeometry(w, h, 0.25));
      const mat = this.trackMat(new THREE.MeshBasicMaterial({ map: tex }));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(ns.x, ns.y, ns.z);
      mesh.rotation.y = ns.rotationY ?? 0;
      this.group.add(mesh);
    }
  }

  private createSignTexture(label: string, bg: string, fg: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 192;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 192);
    ctx.strokeStyle = fg;
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 240, 176);
    ctx.fillStyle = fg;
    ctx.font = 'bold 46px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 128, 96);
    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private createNeonTexture(label: string, color: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#120822';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.shadowColor = color;
    ctx.shadowBlur = 18;
    ctx.strokeRect(8, 8, 496, 112);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 52px "Trebuchet MS", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 256, 66);
    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
}
