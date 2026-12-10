import * as THREE from 'three';

export type GraphicsQuality = 'low' | 'medium' | 'high';

interface QualityPreset {
  maxPixelRatio: number;
  shadowMapEnabled: boolean;
  exposure: number;
}

const QUALITY_PRESETS: Record<GraphicsQuality, QualityPreset> = {
  low: {
    maxPixelRatio: 0.85,
    shadowMapEnabled: false,
    exposure: 1.05,
  },
  medium: {
    maxPixelRatio: 1.0,
    shadowMapEnabled: true,
    exposure: 1.1,
  },
  high: {
    maxPixelRatio: 1.15,
    shadowMapEnabled: true,
    exposure: 1.12,
  },
};

/**
 * WebGL2 Three.js renderer with ACES Filmic tone mapping, sRGB output,
 * shadow mapping, and configurable quality presets.
 */
export class Renderer {
  public readonly webglRenderer: THREE.WebGLRenderer;
  public readonly isWebGL2: boolean;
  private quality: GraphicsQuality;

  constructor(canvas: HTMLCanvasElement, initialQuality: GraphicsQuality = 'high') {
    this.quality = initialQuality;

    const context = canvas.getContext('webgl2', {
      alpha: false,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
      depth: true,
    });

    if (!context) {
      throw new Error('WebGL2 is required to run Vice City 3D, but could not be initialized.');
    }

    this.webglRenderer = new THREE.WebGLRenderer({
      canvas,
      context,
      antialias: true,
      powerPreference: 'high-performance',
    });

    this.isWebGL2 = this.webglRenderer.capabilities.isWebGL2;
    this.webglRenderer.outputColorSpace = THREE.SRGBColorSpace;
    this.webglRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.webglRenderer.shadowMap.type = THREE.PCFShadowMap;
    this.webglRenderer.sortObjects = true;

    this.applyQuality(initialQuality);
    this.resize(window.innerWidth, window.innerHeight);
  }

  public getQuality(): GraphicsQuality {
    return this.quality;
  }

  public setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    this.applyQuality(quality);
    this.resize(window.innerWidth, window.innerHeight);
  }

  public resize(width: number, height: number): void {
    const safeWidth = Math.max(1, width);
    const safeHeight = Math.max(1, height);
    const maxRatio = QUALITY_PRESETS[this.quality].maxPixelRatio;
    this.webglRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxRatio));
    this.webglRenderer.setSize(safeWidth, safeHeight, false);
  }

  public render(scene: THREE.Scene, camera: THREE.Camera): void {
    this.webglRenderer.render(scene, camera);
  }

  public getDrawCalls(): number {
    return this.webglRenderer.info.render.calls;
  }

  public getTriangles(): number {
    return this.webglRenderer.info.render.triangles;
  }

  public dispose(): void {
    this.webglRenderer.dispose();
  }

  private applyQuality(quality: GraphicsQuality): void {
    const preset = QUALITY_PRESETS[quality];
    this.webglRenderer.shadowMap.enabled = preset.shadowMapEnabled;
    this.webglRenderer.shadowMap.autoUpdate = true;
    this.webglRenderer.toneMappingExposure = preset.exposure;
  }
}
