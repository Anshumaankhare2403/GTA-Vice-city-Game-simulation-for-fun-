import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';

export interface PalmPlacement {
  x: number;
  y: number;
  z: number;
  scale?: number;
  lean?: number;
  seed?: number;
}

/**
 * Instanced procedural palm tree generator. Batches hundreds of curved palm
 * trunks and radiating frond crowns into just 2 InstancedMesh draw calls.
 */
export class PalmTreeSystem {
  public readonly group = new THREE.Group();

  private readonly placements: PalmPlacement[] = [];
  private readonly trunkGeo: THREE.CylinderGeometry;
  private readonly frondGeo: THREE.ConeGeometry;
  private readonly trunkMat: THREE.MeshStandardMaterial;
  private readonly frondMat: THREE.MeshStandardMaterial;

  private trunkMesh: THREE.InstancedMesh | null = null;
  private frondMesh: THREE.InstancedMesh | null = null;

  constructor() {
    this.trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 1.85, 7);
    this.frondGeo = new THREE.ConeGeometry(0.75, 3.8, 4);
    this.frondGeo.scale(1.0, 1.0, 0.22);

    this.trunkMat = new THREE.MeshStandardMaterial({
      color: 0x7c5438,
      roughness: 0.9,
    });
    this.frondMat = new THREE.MeshStandardMaterial({
      color: 0x20a658,
      roughness: 0.65,
      side: THREE.DoubleSide,
    });
  }

  public addPalm(placement: PalmPlacement): void {
    this.placements.push(placement);
  }

  public addLine(
    startX: number,
    startZ: number,
    endX: number,
    endZ: number,
    count: number,
    baseY = 0.18
  ): void {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      this.addPalm({
        x: startX + (endX - startX) * t,
        y: baseY,
        z: startZ + (endZ - startZ) * t,
        scale: 0.9 + ((i * 7) % 4) * 0.08,
        lean: ((i % 3) - 1) * 0.09,
        seed: i,
      });
    }
  }

  /**
   * Commits all queued palm placements into GPU instanced meshes and creates
   * static cylinder trunk colliders in Rapier.
   */
  public build(physics: PhysicsWorld): void {
    if (this.placements.length === 0) {
      return;
    }

    const segmentsPerTree = 5;
    const frondsPerTree = 7;

    this.trunkMesh = new THREE.InstancedMesh(
      this.trunkGeo,
      this.trunkMat,
      this.placements.length * segmentsPerTree
    );
    this.frondMesh = new THREE.InstancedMesh(
      this.frondGeo,
      this.frondMat,
      this.placements.length * frondsPerTree
    );

    this.trunkMesh.castShadow = true;
    this.trunkMesh.receiveShadow = true;
    this.frondMesh.castShadow = true;

    const dummy = new THREE.Object3D();
    let trunkIdx = 0;
    let frondIdx = 0;

    for (let i = 0; i < this.placements.length; i++) {
      const p = this.placements[i]!;
      const scale = p.scale ?? 1.0;
      const lean = p.lean ?? (((i % 3) - 1) * 0.08);
      const seed = p.seed ?? i;
      const heading = (seed * 1.37) % (Math.PI * 2);
      const cosH = Math.cos(heading);
      const sinH = Math.sin(heading);

      let offsetLocal = 0;
      let curY = p.y;

      for (let s = 0; s < segmentsPerTree; s++) {
        offsetLocal += lean * s * 0.42 * scale;
        curY += 1.65 * scale;
        const wx = p.x + cosH * offsetLocal;
        const wz = p.z + sinH * offsetLocal;

        dummy.position.set(wx, curY - 0.85 * scale, wz);
        dummy.rotation.set(0, -heading, -lean * s * 0.24);
        dummy.scale.setScalar(scale * (1 - s * 0.06));
        dummy.updateMatrix();
        this.trunkMesh.setMatrixAt(trunkIdx++, dummy.matrix);
      }

      const crownX = p.x + cosH * offsetLocal;
      const crownZ = p.z + sinH * offsetLocal;

      for (let f = 0; f < frondsPerTree; f++) {
        const angle = (f / frondsPerTree) * Math.PI * 2 + seed * 0.4;
        dummy.position.set(
          crownX + Math.cos(angle) * 1.45 * scale,
          curY - 0.12 * scale,
          crownZ + Math.sin(angle) * 1.45 * scale
        );
        dummy.rotation.set(0, -angle, -Math.PI * 0.39);
        dummy.scale.setScalar(scale);
        dummy.updateMatrix();
        this.frondMesh.setMatrixAt(frondIdx++, dummy.matrix);
      }

      physics.createStaticCylinder(p.x, p.y + 2.2 * scale, p.z, 2.2 * scale, 0.34 * scale);
    }

    this.trunkMesh.instanceMatrix.needsUpdate = true;
    this.frondMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.trunkMesh, this.frondMesh);
  }

  public dispose(): void {
    this.trunkGeo.dispose();
    this.frondGeo.dispose();
    this.trunkMat.dispose();
    this.frondMat.dispose();
    this.placements.length = 0;
  }
}
