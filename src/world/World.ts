import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { Environment } from './Environment';
import { Lighting } from './Lighting';

/**
 * Coordinates the Three.js scene, atmospheric lighting, and procedural
 * 1980s Vice City environment.
 */
export class World {
  public readonly scene: THREE.Scene;
  public readonly lighting: Lighting;
  public readonly environment: Environment;

  constructor(physics: PhysicsWorld) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x2a143e);

    this.lighting = new Lighting(this.scene);
    this.environment = new Environment();
    this.environment.build(physics);
    this.scene.add(this.environment.group);
  }

  public update(elapsedTime: number, playerPosition: THREE.Vector3): void {
    this.lighting.update(playerPosition);
    this.environment.update(elapsedTime);
  }

  public dispose(): void {
    this.scene.remove(this.environment.group);
    this.environment.dispose();
    this.lighting.dispose(this.scene);
  }
}
