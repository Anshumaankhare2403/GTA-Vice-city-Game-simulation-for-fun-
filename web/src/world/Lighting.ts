import * as THREE from 'three';

/**
 * Manages the 1980s Miami sunset sky dome, atmospheric neon-violet haze,
 * directional sunlight with texel-snapped shadow frustum, hemisphere bounce,
 * and ambient illumination.
 */
export class Lighting {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly ambientLight: THREE.AmbientLight;
  public readonly skyMesh: THREE.Mesh;

  private readonly sunDirection = new THREE.Vector3(0.58, 0.38, -0.72).normalize();
  private readonly shadowDistance = 72;
  private readonly shadowFrustumHalfSize = 44;
  private readonly shadowMapSize = 1024;

  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly skyGeometry: THREE.SphereGeometry;

  constructor(scene: THREE.Scene) {
    scene.fog = new THREE.FogExp2(0x2d1542, 0.0028);

    this.skyGeometry = new THREE.SphereGeometry(460, 24, 16);
    this.skyMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenithColor: { value: new THREE.Color(0x130b33) },
        uMidColor: { value: new THREE.Color(0x7a2278) },
        uHorizonColor: { value: new THREE.Color(0xff5e9c) },
        uSunGlowColor: { value: new THREE.Color(0xffb554) },
        uSunDir: { value: this.sunDirection.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenithColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunGlowColor;
        uniform vec3 uSunDir;
        varying vec3 vWorldDir;

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, -0.2, 1.0);

          vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
          col = mix(col, uZenithColor, smoothstep(0.22, 0.85, h));

          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float sunHalo = pow(sunDot, 12.0) * 0.72;
          float sunDisc = smoothstep(0.9968, 0.9986, sunDot);
          col += uSunGlowColor * sunHalo;
          col = mix(col, vec3(1.0, 0.9, 0.65), sunDisc);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(this.skyGeometry, this.skyMaterial);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -1;
    scene.add(this.skyMesh);

    this.sunLight = new THREE.DirectionalLight(0xffbb8e, 2.35);
    this.sunLight.position.copy(this.sunDirection).multiplyScalar(this.shadowDistance);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 185;
    this.sunLight.shadow.camera.left = -this.shadowFrustumHalfSize;
    this.sunLight.shadow.camera.right = this.shadowFrustumHalfSize;
    this.sunLight.shadow.camera.top = this.shadowFrustumHalfSize;
    this.sunLight.shadow.camera.bottom = -this.shadowFrustumHalfSize;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.025;

    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Pink sunset sky bounce + turquoise ocean ground bounce.
    this.hemiLight = new THREE.HemisphereLight(0xff7ec9, 0x1a5373, 0.9);
    scene.add(this.hemiLight);

    // Subtle ambient fill so building shadows remain vibrant.
    this.ambientLight = new THREE.AmbientLight(0x4b2b6b, 0.45);
    scene.add(this.ambientLight);
  }

  public getSunDirection(): THREE.Vector3 {
    return this.sunDirection;
  }

  public update(playerPosition: THREE.Vector3): void {
    this.skyMesh.position.copy(playerPosition);

    const texelWorldSize = (this.shadowFrustumHalfSize * 2) / this.shadowMapSize;
    const snappedX = Math.round(playerPosition.x / texelWorldSize) * texelWorldSize;
    const snappedZ = Math.round(playerPosition.z / texelWorldSize) * texelWorldSize;

    this.sunLight.target.position.set(snappedX, 0, snappedZ);
    this.sunLight.target.updateMatrixWorld();

    this.sunLight.position
      .set(snappedX, 0, snappedZ)
      .addScaledVector(this.sunDirection, this.shadowDistance);
  }

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.skyMesh, this.sunLight, this.sunLight.target, this.hemiLight, this.ambientLight);
    this.skyGeometry.dispose();
    this.skyMaterial.dispose();
  }
}
