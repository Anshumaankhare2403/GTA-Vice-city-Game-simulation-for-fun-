import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { WORLD_CONFIG } from './WorldConfig';

export type BuildingType =
  | 'art_deco_hotel'
  | 'residential'
  | 'skyscraper'
  | 'shop'
  | 'warehouse'
  | 'restaurant'
  | 'office'
  | 'parking_garage'
  | 'harbor_building';

export interface BuildingSpec {
  type: BuildingType;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  baseColor: number;
  accentColor: number;
  /** Facing direction in radians around Y (0 = +Z, Math.PI/2 = +X, etc.) */
  facingY?: number;
  baseY?: number;
  neonSign?: string;
  neonColor?: string;
  hasHelipad?: boolean;
}

export interface ContainerSpec {
  x: number;
  y: number;
  z: number;
  color: number;
  rotationY?: number;
}

export interface CraneSpec {
  x: number;
  z: number;
  rotationY?: number;
}

interface WindowInstance {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scaleX: number;
  scaleY: number;
  lit: boolean;
}

/**
 * Reusable procedural 3D building & harbor-structure generator.
 * Produces varied Art Deco hotels, skyscrapers, shops, restaurants, residential
 * blocks, office towers, parking buildings, warehouses, containers, and cranes,
 * batching windows via InstancedMesh and attaching Rapier static colliders.
 */
export class BuildingGenerator {
  public readonly group = new THREE.Group();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly windowInstances: WindowInstance[] = [];

  private readonly darkTrimMat: THREE.MeshStandardMaterial;
  private readonly doorMat: THREE.MeshStandardMaterial;
  private readonly concreteMat: THREE.MeshStandardMaterial;
  private readonly metalRoofMat: THREE.MeshStandardMaterial;
  private readonly neonTextCache = new Map<string, THREE.CanvasTexture>();

  constructor() {
    this.darkTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x222638, roughness: 0.55, metalness: 0.35 })
    );
    this.doorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x132638,
        emissive: 0x164c66,
        emissiveIntensity: 0.45,
        roughness: 0.25,
        metalness: 0.5,
      })
    );
    this.concreteMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x9aa0ab, roughness: 0.85 })
    );
    this.metalRoofMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x4b5364, roughness: 0.5, metalness: 0.65 })
    );
  }

  public addBuilding(physics: PhysicsWorld, spec: BuildingSpec, targetGroup = this.group): void {
    const baseY = spec.baseY ?? WORLD_CONFIG.sidewalkHeight;
    const facingY = spec.facingY ?? 0;

    const bGroup = new THREE.Group();
    bGroup.position.set(spec.x, baseY, spec.z);
    bGroup.rotation.y = facingY;

    const wallMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: spec.baseColor,
        roughness: spec.type === 'skyscraper' || spec.type === 'office' ? 0.32 : 0.72,
        metalness: spec.type === 'skyscraper' || spec.type === 'office' ? 0.45 : 0.08,
      })
    );
    const accentMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: spec.accentColor,
        emissive: spec.accentColor,
        emissiveIntensity:
          spec.type === 'art_deco_hotel' || spec.type === 'skyscraper' ? 0.95 : 0.25,
        roughness: 0.4,
      })
    );

    // Main structure shell.
    const mainMesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(spec.width, spec.height, spec.depth)),
      wallMat
    );
    mainMesh.position.y = spec.height * 0.5;
    mainMesh.castShadow = true;
    mainMesh.receiveShadow = true;
    bGroup.add(mainMesh);

    // Ground-floor entrance door on +Z local face.
    const doorW = Math.min(3.4, spec.width * 0.26);
    const doorH = Math.min(3.0, spec.height * 0.45);
    const doorMesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(doorW, doorH, 0.2)),
      this.doorMat
    );
    doorMesh.position.set(0, doorH * 0.5, spec.depth * 0.5 + 0.06);
    bGroup.add(doorMesh);

    // Architectural details per building type.
    switch (spec.type) {
      case 'art_deco_hotel':
        this.decorateArtDecoHotel(bGroup, spec, wallMat, accentMat);
        break;
      case 'skyscraper':
      case 'office':
        this.decorateTower(bGroup, spec, wallMat, accentMat);
        break;
      case 'restaurant':
      case 'shop':
        this.decorateCommercial(bGroup, spec, accentMat);
        break;
      case 'residential':
        this.decorateResidential(bGroup, spec, accentMat);
        break;
      case 'parking_garage':
        this.decorateParkingGarage(bGroup, spec, wallMat, accentMat);
        break;
      case 'warehouse':
      case 'harbor_building':
        this.decorateIndustrial(bGroup, spec, wallMat, accentMat);
        break;
    }

    // Queue instanced window panes on all 4 facades (except open parking garages).
    if (spec.type !== 'parking_garage') {
      this.queueWindowsForBuilding(spec, baseY, facingY);
    }

    // Optional glowing neon sign mounted on the front facade or roof.
    if (spec.neonSign && spec.neonColor) {
      const signTex = this.getOrCreateNeonTexture(spec.neonSign, spec.neonColor);
      const signW = Math.min(spec.width * 0.82, 13);
      const signH = Math.min(2.8, spec.height * 0.22);
      const signMesh = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(signW, signH, 0.28)),
        this.trackMat(new THREE.MeshBasicMaterial({ map: signTex }))
      );
      const signY =
        spec.type === 'skyscraper' ? spec.height - 4.0 : Math.min(spec.height * 0.72, 11.5);
      signMesh.position.set(0, signY, spec.depth * 0.5 + 0.24);
      bGroup.add(signMesh);
    }

    targetGroup.add(bGroup);

    // Static Rapier collider matching building footprint & rotation.
    physics.createStaticBox({
      position: { x: spec.x, y: baseY + spec.height * 0.5, z: spec.z },
      halfExtents: { x: spec.width * 0.5, y: spec.height * 0.5, z: spec.depth * 0.5 },
      rotationY: facingY,
    });
  }

  public addShippingContainer(
    physics: PhysicsWorld,
    spec: ContainerSpec,
    targetGroup = this.group
  ): void {
    const length = 6.2;
    const height = 2.6;
    const width = 2.45;
    const rotY = spec.rotationY ?? 0;

    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: spec.color,
        roughness: 0.58,
        metalness: 0.42,
      })
    );
    const mesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(width, height, length)),
      mat
    );
    mesh.position.set(spec.x, spec.y + height * 0.5, spec.z);
    mesh.rotation.y = rotY;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    targetGroup.add(mesh);

    physics.createStaticBox({
      position: { x: spec.x, y: spec.y + height * 0.5, z: spec.z },
      halfExtents: { x: width * 0.5, y: height * 0.5, z: length * 0.5 },
      rotationY: rotY,
    });
  }

  public addHarborCrane(
    physics: PhysicsWorld,
    spec: CraneSpec,
    targetGroup = this.group
  ): void {
    const crane = new THREE.Group();
    crane.position.set(spec.x, 0, spec.z);
    crane.rotation.y = spec.rotationY ?? 0;

    const craneYellow = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf4a226, roughness: 0.5, metalness: 0.45 })
    );
    const steelMat = this.darkTrimMat;

    const legGeo = this.trackGeo(new THREE.BoxGeometry(1.1, 24, 1.1));
    for (const [lx, lz] of [
      [-4.2, -4.2],
      [4.2, -4.2],
      [-4.2, 4.2],
      [4.2, 4.2],
    ] as const) {
      const leg = new THREE.Mesh(legGeo, craneYellow);
      leg.position.set(lx, 12, lz);
      leg.castShadow = true;
      crane.add(leg);

      // Physical leg base collider so player cannot walk through crane legs.
      const worldX =
        spec.x + lx * Math.cos(spec.rotationY ?? 0) + lz * Math.sin(spec.rotationY ?? 0);
      const worldZ =
        spec.z - lx * Math.sin(spec.rotationY ?? 0) + lz * Math.cos(spec.rotationY ?? 0);
      physics.createStaticBox({
        position: { x: worldX, y: 4, z: worldZ },
        halfExtents: { x: 0.6, y: 4, z: 0.6 },
      });
    }

    // Horizontal boom spanning over the dock & water.
    const boom = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.2, 2.0, 34)), craneYellow);
    boom.position.set(0, 23.5, 8);
    boom.castShadow = true;
    crane.add(boom);

    // Operator cabin & cable hook.
    const cabin = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.0, 2.4, 3.4)), steelMat);
    cabin.position.set(0, 21.5, 6);
    crane.add(cabin);

    const cable = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 12, 6)), steelMat);
    cable.position.set(0, 16.5, 19);
    crane.add(cable);

    targetGroup.add(crane);
  }

  /**
   * Builds all queued building windows using just 2 InstancedMesh draw calls
   * (lit warm/cyan nighttime windows vs dark reflective daytime glass).
   */
  public commitWindows(targetGroup = this.group): void {
    if (this.windowInstances.length === 0) return;

    const litList = this.windowInstances.filter((w) => w.lit);
    const darkList = this.windowInstances.filter((w) => !w.lit);

    const paneGeo = this.trackGeo(new THREE.PlaneGeometry(1, 1));
    const litMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xffdf9e })
    );
    const darkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1c2f4d, roughness: 0.15, metalness: 0.75 })
    );

    const populate = (list: WindowInstance[], mat: THREE.Material): void => {
      if (list.length === 0) return;
      const im = new THREE.InstancedMesh(paneGeo, mat, list.length);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < list.length; i++) {
        const w = list[i]!;
        dummy.position.set(w.x, w.y, w.z);
        dummy.rotation.set(0, w.rotY, 0);
        dummy.scale.set(w.scaleX, w.scaleY, 1);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      targetGroup.add(im);
    };

    populate(litList, litMat);
    populate(darkList, darkMat);
    this.windowInstances.length = 0;
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.neonTextCache.clear();
  }

  private decorateArtDecoHotel(
    bGroup: THREE.Group,
    spec: BuildingSpec,
    wallMat: THREE.Material,
    accentMat: THREE.Material
  ): void {
    // Neon cornice band near roof.
    const band = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(spec.width + 0.5, 0.55, spec.depth + 0.5)),
      accentMat
    );
    band.position.y = spec.height - 0.85;
    bGroup.add(band);

    // Stepped Art Deco crown + central fin tower.
    const crown = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(spec.width * 0.56, 2.6, spec.depth * 0.56)),
      wallMat
    );
    crown.position.y = spec.height + 1.3;
    crown.castShadow = true;
    bGroup.add(crown);

    const spire = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.1, 4.2, 1.1)),
      accentMat
    );
    spire.position.set(0, spec.height + 3.4, spec.depth * 0.25);
    bGroup.add(spire);

    // Portico canopy over front entrance.
    const canopy = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(spec.width * 0.45, 0.35, 2.8)),
      accentMat
    );
    canopy.position.set(0, 3.25, spec.depth * 0.5 + 1.4);
    canopy.castShadow = true;
    bGroup.add(canopy);
  }

  private decorateTower(
    bGroup: THREE.Group,
    spec: BuildingSpec,
    wallMat: THREE.Material,
    accentMat: THREE.Material
  ): void {
    // Upper architectural setback tier.
    const tierH = spec.height * 0.22;
    const tier = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(spec.width * 0.72, tierH, spec.depth * 0.72)),
      wallMat
    );
    tier.position.y = spec.height + tierH * 0.5;
    tier.castShadow = true;
    bGroup.add(tier);

    // Glowing crown rim.
    const rim = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(spec.width * 0.74, 0.6, spec.depth * 0.74)),
      accentMat
    );
    rim.position.y = spec.height + tierH - 0.35;
    bGroup.add(rim);

    // Rooftop antenna / HVAC unit or helipad.
    if (spec.hasHelipad) {
      const pad = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(4.2, 4.2, 0.2, 16)),
        this.darkTrimMat
      );
      pad.position.y = spec.height + tierH + 0.1;
      bGroup.add(pad);
    } else {
      const spire = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.18, 0.55, 9.0, 8)),
        this.darkTrimMat
      );
      spire.position.y = spec.height + tierH + 4.5;
      bGroup.add(spire);
    }
  }

  private decorateCommercial(
    bGroup: THREE.Group,
    spec: BuildingSpec,
    accentMat: THREE.Material
  ): void {
    // Sloped storefront awning on +Z face.
    const awning = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(spec.width * 0.85, 0.25, 2.2)),
      accentMat
    );
    awning.position.set(0, 3.4, spec.depth * 0.5 + 1.0);
    awning.rotation.x = 0.25;
    awning.castShadow = true;
    bGroup.add(awning);

    // Rooftop parapet trim.
    const parapet = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(spec.width + 0.35, 0.5, spec.depth + 0.35)),
      this.darkTrimMat
    );
    parapet.position.y = spec.height + 0.25;
    bGroup.add(parapet);
  }

  private decorateResidential(
    bGroup: THREE.Group,
    spec: BuildingSpec,
    accentMat: THREE.Material
  ): void {
    const floors = Math.max(2, Math.floor(spec.height / 4.2));
    const balconyGeo = this.trackGeo(new THREE.BoxGeometry(spec.width * 0.52, 0.28, 1.35));
    for (let f = 1; f < floors; f++) {
      const bal = new THREE.Mesh(balconyGeo, accentMat);
      bal.position.set(0, f * 4.0, spec.depth * 0.5 + 0.65);
      bal.castShadow = true;
      bGroup.add(bal);
    }

    const roofTrim = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(spec.width + 0.4, 0.45, spec.depth + 0.4)),
      this.concreteMat
    );
    roofTrim.position.y = spec.height + 0.22;
    bGroup.add(roofTrim);
  }

  private decorateParkingGarage(
    bGroup: THREE.Group,
    spec: BuildingSpec,
    wallMat: THREE.Material,
    accentMat: THREE.Material
  ): void {
    const decks = Math.max(3, Math.floor(spec.height / 3.8));
    const slabGeo = this.trackGeo(new THREE.BoxGeometry(spec.width + 0.8, 0.4, spec.depth + 0.8));
    for (let d = 1; d <= decks; d++) {
      const slab = new THREE.Mesh(slabGeo, d === decks ? accentMat : this.concreteMat);
      slab.position.y = (d / decks) * spec.height;
      bGroup.add(slab);
    }
    // Corner stair shaft.
    const shaft = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(3.4, spec.height + 2.5, 3.4)),
      wallMat
    );
    shaft.position.set(spec.width * 0.5 - 1.7, (spec.height + 2.5) * 0.5, spec.depth * 0.5 - 1.7);
    bGroup.add(shaft);
  }

  private decorateIndustrial(
    bGroup: THREE.Group,
    spec: BuildingSpec,
    wallMat: THREE.Material,
    accentMat: THREE.Material
  ): void {
    // Pitched industrial roof cap.
    const roof = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(spec.width + 0.6, 0.7, spec.depth + 0.6)),
      this.metalRoofMat
    );
    roof.position.y = spec.height + 0.35;
    roof.castShadow = true;
    bGroup.add(roof);

    // Loading bay roll-up doors on front face.
    if (spec.type === 'warehouse') {
      const bayGeo = this.trackGeo(new THREE.BoxGeometry(4.4, 4.2, 0.22));
      const bayCount = Math.max(1, Math.floor(spec.width / 10));
      for (let i = 0; i < bayCount; i++) {
        const offsetX = (i - (bayCount - 1) * 0.5) * 8.0;
        const bay = new THREE.Mesh(bayGeo, this.darkTrimMat);
        bay.position.set(offsetX, 2.1, spec.depth * 0.5 + 0.08);
        bGroup.add(bay);
      }
    } else {
      const stripe = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(spec.width + 0.3, 0.4, spec.depth + 0.3)),
        accentMat
      );
      stripe.position.y = spec.height - 0.6;
      bGroup.add(stripe);
    }

    // Rooftop ventilation stacks.
    const vent = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(2.4, 1.4, 2.4)),
      wallMat
    );
    vent.position.set(0, spec.height + 1.4, 0);
    bGroup.add(vent);
  }

  private queueWindowsForBuilding(spec: BuildingSpec, baseY: number, facingY: number): void {
    const floorSpacing = 3.8;
    const colSpacing = 3.4;
    const floors = Math.max(1, Math.floor((spec.height - 3.8) / floorSpacing));
    const cosF = Math.cos(facingY);
    const sinF = Math.sin(facingY);

    const pushLocal = (
      lx: number,
      ly: number,
      lz: number,
      localRotY: number,
      w: number,
      h: number,
      seed: number
    ): void => {
      const wx = spec.x + lx * cosF + lz * sinF;
      const wz = spec.z - lx * sinF + lz * cosF;
      this.windowInstances.push({
        x: wx,
        y: baseY + ly,
        z: wz,
        rotY: facingY + localRotY,
        scaleX: w,
        scaleY: h,
        lit: (seed * 7 + Math.round(spec.x + spec.z)) % 3 === 0,
      });
    };

    const winW = spec.type === 'warehouse' ? 2.2 : 1.5;
    const winH = spec.type === 'skyscraper' ? 2.2 : 1.7;

    const colsZ = Math.max(1, Math.floor((spec.width - 3.0) / colSpacing));
    const colsX = Math.max(1, Math.floor((spec.depth - 3.0) / colSpacing));

    for (let f = 0; f < floors; f++) {
      const y = 4.5 + f * floorSpacing;
      if (y > spec.height - 1.5) break;

      // Front (+Z) & Back (-Z) walls
      for (let c = 0; c < colsZ; c++) {
        const lx = (c - (colsZ - 1) * 0.5) * colSpacing;
        pushLocal(lx, y, spec.depth * 0.5 + 0.08, 0, winW, winH, f * 13 + c);
        pushLocal(lx, y, -spec.depth * 0.5 - 0.08, Math.PI, winW, winH, f * 17 + c + 1);
      }

      // Left (-X) & Right (+X) walls
      for (let c = 0; c < colsX; c++) {
        const lz = (c - (colsX - 1) * 0.5) * colSpacing;
        pushLocal(spec.width * 0.5 + 0.08, y, lz, Math.PI * 0.5, winW, winH, f * 19 + c + 2);
        pushLocal(-spec.width * 0.5 - 0.08, y, lz, -Math.PI * 0.5, winW, winH, f * 23 + c + 3);
      }
    }
  }

  private getOrCreateNeonTexture(label: string, color: string): THREE.CanvasTexture {
    const key = `${label}__${color}`;
    const existing = this.neonTextCache.get(key);
    if (existing) return existing;

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#130926';
    ctx.fillRect(0, 0, 512, 128);

    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.shadowColor = color;
    ctx.shadowBlur = 18;
    ctx.strokeRect(8, 8, 496, 112);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 50px "Trebuchet MS", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 256, 66);

    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    this.neonTextCache.set(key, tex);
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
