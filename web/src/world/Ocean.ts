import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { WORLD_CONFIG, type Bounds2D } from './WorldConfig';

export interface WaterRegion {
  id: string;
  bounds: Bounds2D;
  surfaceY: number;
  seabedY: number;
}

/**
 * Animated tropical ocean & Vice Bay shader plus a spatial WaterBoundarySystem
 * with seabed collision so players never fall through the ocean floor and future
 * boats can query navigable water boundaries.
 */
export class Ocean {
  public readonly group = new THREE.Group();

  private readonly waterRegions: WaterRegion[] = [
    {
      id: 'atlantic_ocean',
      bounds: { minX: WORLD_CONFIG.oceanBeach.shorelineX - 6, maxX: 1200, minZ: -800, maxZ: 900 },
      surfaceY: WORLD_CONFIG.waterLevel,
      seabedY: WORLD_CONFIG.seabedLevel,
    },
    {
      id: 'vice_bay_channel',
      bounds: { minX: -40, maxX: 100, minZ: -800, maxZ: 900 },
      surfaceY: WORLD_CONFIG.waterLevel,
      seabedY: WORLD_CONFIG.seabedLevel,
    },
    {
      id: 'north_inlet',
      bounds: { minX: -800, maxX: 1200, minZ: -800, maxZ: -250 },
      surfaceY: WORLD_CONFIG.waterLevel,
      seabedY: WORLD_CONFIG.seabedLevel,
    },
    {
      id: 'south_harbor_basin',
      bounds: { minX: -40, maxX: 1200, minZ: 250, maxZ: 900 },
      surfaceY: WORLD_CONFIG.waterLevel,
      seabedY: WORLD_CONFIG.seabedLevel,
    },
  ];

  private readonly waterGeometry: THREE.PlaneGeometry;
  private readonly waterMaterial: THREE.ShaderMaterial;
  private readonly waterMesh: THREE.Mesh;
  private readonly seabedGeometry: THREE.PlaneGeometry;
  private readonly seabedMaterial: THREE.MeshStandardMaterial;
  private readonly seabedMesh: THREE.Mesh;

  constructor(physics: PhysicsWorld, sunDirection: THREE.Vector3) {
    // Solid continuous seabed collider covering the whole world so nothing falls forever.
    this.createSeabedCollider(physics);

    // Visual ocean seabed so transparent shallow water shows sandy/blue depth.
    this.seabedGeometry = new THREE.PlaneGeometry(2100, 1800);
    this.seabedGeometry.rotateX(-Math.PI / 2);
    this.seabedMaterial = new THREE.MeshStandardMaterial({
      color: 0x0a4966,
      roughness: 0.95,
      metalness: 0.05,
    });
    this.seabedMesh = new THREE.Mesh(this.seabedGeometry, this.seabedMaterial);
    this.seabedMesh.position.set(200, WORLD_CONFIG.seabedLevel, 100);
    this.seabedMesh.receiveShadow = true;
    this.group.add(this.seabedMesh);

    // Animated tropical ocean shader covering Bay, Harbor Basin, and Atlantic Ocean.
    this.waterGeometry = new THREE.PlaneGeometry(2000, 1700, 96, 96);
    this.waterGeometry.rotateX(-Math.PI / 2);

    this.waterMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uShallowColor: { value: new THREE.Color(0x1ae6ea) },
        uDeepColor: { value: new THREE.Color(0x04538a) },
        uFoamColor: { value: new THREE.Color(0xf2feff) },
        uSunDir: { value: sunDirection.clone() },
        uShorelineX: { value: WORLD_CONFIG.oceanBeach.shorelineX },
        uIslandMinX: { value: WORLD_CONFIG.oceanBeach.islandMinX },
        uIslandMinZ: { value: WORLD_CONFIG.oceanBeach.islandMinZ },
        uIslandMaxZ: { value: WORLD_CONFIG.oceanBeach.islandMaxZ },
        uMainlandMaxX: { value: -40.0 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying vec3 vWorldPos;
        varying float vWaveHeight;

        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          float w1 = sin(world.x * 0.09 + uTime * 1.35) * 0.14;
          float w2 = cos(world.z * 0.11 - uTime * 1.1) * 0.11;
          float w3 = sin((world.x + world.z) * 0.05 + uTime * 0.8) * 0.09;
          float h = w1 + w2 + w3;
          world.y += h;

          vWorldPos = world.xyz;
          vWaveHeight = h;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uShallowColor;
        uniform vec3 uDeepColor;
        uniform vec3 uFoamColor;
        uniform vec3 uSunDir;
        uniform float uShorelineX;
        uniform float uIslandMinX;
        uniform float uIslandMinZ;
        uniform float uIslandMaxZ;
        uniform float uMainlandMaxX;

        varying vec3 vWorldPos;
        varying float vWaveHeight;

        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);

          // Procedural wave normal perturbation for crisp specular glints.
          float nx = cos(vWorldPos.x * 0.25 + uTime * 1.8) * 0.12 +
                     cos((vWorldPos.x - vWorldPos.z) * 0.14 + uTime * 1.2) * 0.08;
          float nz = sin(vWorldPos.z * 0.23 - uTime * 1.6) * 0.12 +
                     sin((vWorldPos.x + vWorldPos.z) * 0.16 - uTime * 1.1) * 0.08;
          vec3 normal = normalize(vec3(nx, 1.0, nz));

          float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.0);

          // Approximate proximity to Ocean Beach & Vice Bay shorelines for shallow turquoise & foam.
          float distEastBeach = abs(vWorldPos.x - uShorelineX);
          float distWestChannel = min(abs(vWorldPos.x - uIslandMinX), abs(vWorldPos.x - uMainlandMaxX));
          float shoreDist = min(distEastBeach, distWestChannel);

          float shallowFactor = 1.0 - smoothstep(0.0, 55.0, shoreDist);
          vec3 baseCol = mix(uDeepColor, uShallowColor, shallowFactor);

          // Animated shoreline foam bands.
          float foamWave = sin(shoreDist * 0.55 - uTime * 2.4 + vWorldPos.z * 0.08);
          float foamMask = (1.0 - smoothstep(0.0, 7.5, shoreDist)) * smoothstep(0.15, 0.85, foamWave * 0.5 + 0.5);
          float crestFoam = smoothstep(0.24, 0.34, vWaveHeight) * 0.25;

          // Sunset specular shimmer + pink sky reflection tint.
          vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
          float spec = pow(max(dot(normal, halfVec), 0.0), 96.0) * 1.35;
          vec3 skyReflect = vec3(0.95, 0.45, 0.78);

          vec3 col = mix(baseCol, skyReflect, fresnel * 0.42);
          col += vec3(1.0, 0.82, 0.58) * spec;
          col = mix(col, uFoamColor, clamp(foamMask + crestFoam, 0.0, 0.85));

          float alpha = mix(0.84, 0.94, 1.0 - shallowFactor * 0.5);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.waterMesh = new THREE.Mesh(this.waterGeometry, this.waterMaterial);
    this.waterMesh.position.set(220, WORLD_CONFIG.waterLevel, 100);
    this.waterMesh.renderOrder = 2;
    this.group.add(this.waterMesh);
  }

  public update(elapsedTime: number): void {
    this.waterMaterial.uniforms['uTime']!.value = elapsedTime;
  }

  public getWaterLevel(): number {
    return WORLD_CONFIG.waterLevel;
  }

  public getWaterRegions(): readonly WaterRegion[] {
    return this.waterRegions;
  }

  /**
   * Returns true if world (x, z) lies inside a navigable water region (for boats/swimming).
   */
  public isPointInWater(x: number, z: number): boolean {
    for (const region of this.waterRegions) {
      const b = region.bounds;
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) {
        return true;
      }
    }
    return false;
  }

  public dispose(): void {
    this.waterGeometry.dispose();
    this.waterMaterial.dispose();
    this.seabedGeometry.dispose();
    this.seabedMaterial.dispose();
  }

  private createSeabedCollider(physics: PhysicsWorld): void {
    physics.createStaticBox({
      position: { x: 200, y: WORLD_CONFIG.seabedLevel - 0.5, z: 100 },
      halfExtents: { x: 1100, y: 0.5, z: 950 },
      friction: 0.9,
      restitution: 0,
    });
  }
}
