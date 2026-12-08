import * as THREE from 'three';

/**
 * Manages the 1980s Miami twilight/sunset sky dome, atmospheric fog,
 * directional sunlight with shadow frustum tracking, hemisphere bounce, and ambient fill.
 */
export class Lighting {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly ambientLight: THREE.AmbientLight;
  public readonly skyMesh: THREE.Mesh;

  private readonly sunDirection = new THREE.Vector3(0.55, 0.42, -0.72).normalize();
  private readonly shadowDistance = 75;
  private readonly shadowFrustumHalfSize = 55;
  private readonly shadowMapSize = 2048;

  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly skyGeometry: THREE.SphereGeometry;

  constructor(scene: THREE.Scene) {
    // Atmospheric neon-magenta twilight haze.
    scene.fog = new THREE.FogExp2(0x2a143e, 0.0032);

    // Procedural 1980s Miami sunset gradient sky dome + glowing sun disc.
    this.skyGeometry = new THREE.SphereGeometry(480, 32, 20);
    this.skyMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenithColor: { value: new THREE.Color(0x140d33) },
        uMidColor: { value: new THREE.Color(0x7c2378) },
        uHorizonColor: { value: new THREE.Color(0xff5e9c) },
        uSunGlowColor: { value: new THREE.Color(0xffb454) },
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
          float sunHalo = pow(sunDot, 10.0) * 0.65;
          float sunDisc = smoothstep(0.9965, 0.9985, sunDot);
          col += uSunGlowColor * sunHalo;
          col = mix(col, vec3(1.0, 0.88, 0.62), sunDisc);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(this.skyGeometry, this.skyMaterial);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -1;
    scene.add(this.skyMesh);

    // Warm golden-peach Miami sunlight.
    this.sunLight = new THREE.DirectionalLight(0xffb88c, 2.3);
    this.sunLight.position.copy(this.sunDirection).multiplyScalar(this.shadowDistance);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 210;
    this.sunLight.shadow.camera.left = -this.shadowFrustumHalfSize;
    this.sunLight.shadow.camera.right = this.shadowFrustumHalfSize;
    this.sunLight.shadow.camera.top = this.shadowFrustumHalfSize;
    this.sunLight.shadow.camera.bottom = -this.shadowFrustumHalfSize;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.02;

    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Pink sky bounce + cool ocean turquoise ground bounce.
    this.hemiLight = new THREE.HemisphereLight(0xff79c6, 0x1e4d6b, 0.85);
    scene.add(this.hemiLight);

    // Subtle ambient fill so shadowed sides keep readable pastel tones.
    this.ambientLight = new THREE.AmbientLight(0x462864, 0.45);
    scene.add(this.ambientLight);
  }

  /**
   * Keeps the sky dome centered on the camera and snaps the directional shadow
   * frustum around the player to avoid shadow swimming.
   */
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
