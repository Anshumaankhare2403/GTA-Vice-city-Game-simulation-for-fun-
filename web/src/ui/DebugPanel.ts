import type { GraphicsQuality } from '../engine/Renderer';

export interface DebugTelemetry {
  fps: number;
  frameTimeMs: number;
  fixedHz: number;
  physicsStepsLastFrame: number;
  totalPhysicsSteps: number;
  rigidBodies: number;
  colliders: number;
  drawCalls: number;
  triangles: number;
  position: { x: number; y: number; z: number };
  velocity: { x: number; y: number; z: number };
  horizontalSpeed: number;
  grounded: boolean;
  sprinting: boolean;
  cameraDistance: number;
  pointerLocked: boolean;
  isWebGL2: boolean;
  districtName?: string;
  mapStatus?: string;
  vehicleStatus?: string;
  pedestrianCount?: number;
  trafficCount?: number;
}

/**
 * Toggleable (F3) real-time telemetry overlay displaying rendering FPS,
 * fixed-step physics diagnostics, player coordinates, and velocity.
 */
export class DebugPanel {
  private readonly panel: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly qualitySelect: HTMLSelectElement;

  private visible = true;
  private lastDomUpdateMs = 0;
  private readonly updateIntervalMs = 100;
  private readonly onQualityChange: (quality: GraphicsQuality) => void;

  constructor(
    initialQuality: GraphicsQuality,
    onQualityChange: (quality: GraphicsQuality) => void,
    parent: HTMLElement = document.body
  ) {
    this.onQualityChange = onQualityChange;

    this.panel = document.createElement('div');
    this.panel.id = 'vc-debug-panel';
    this.panel.innerHTML = `
      <div class="vc-debug-header">
        <span>VICE CITY 3D DEBUG [F3]</span>
        <label class="vc-quality-label">
          Quality
          <select class="vc-quality-select">
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
        </label>
      </div>
      <div class="vc-debug-body"></div>
    `;

    this.bodyEl = this.panel.querySelector('.vc-debug-body') as HTMLDivElement;
    this.qualitySelect = this.panel.querySelector('.vc-quality-select') as HTMLSelectElement;
    this.qualitySelect.value = initialQuality;
    this.qualitySelect.addEventListener('change', this.handleQualityChange);

    parent.appendChild(this.panel);
  }

  public toggle(): boolean {
    this.visible = !this.visible;
    this.panel.hidden = !this.visible;
    return this.visible;
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public update(nowMs: number, data: DebugTelemetry): void {
    if (!this.visible || nowMs - this.lastDomUpdateMs < this.updateIntervalMs) {
      return;
    }
    this.lastDomUpdateMs = nowMs;

    this.bodyEl.textContent = [
      `Renderer : ${data.isWebGL2 ? 'WebGL2' : 'WebGL1'} | ${data.fps} FPS (${data.frameTimeMs.toFixed(1)} ms)`,
      `Render   : ${data.drawCalls} calls | ${data.triangles.toLocaleString()} tris`,
      `Physics  : ${data.fixedHz} Hz | ${data.physicsStepsLastFrame} steps/frame (total ${data.totalPhysicsSteps})`,
      `World    : ${data.rigidBodies} bodies | ${data.colliders} colliders`,
      `District : ${data.districtName ?? 'Ocean Beach'}`,
      `Map      : ${data.mapStatus ?? 'Ready'}`,
      `People   : ${data.pedestrianCount ?? 0} pedestrians active`,
      `Traffic  : ${data.trafficCount ?? 0} cars cruising`,
      `Mode     : ${data.vehicleStatus ?? 'ON FOOT'}`,
      `Pos (m)  : X ${data.position.x.toFixed(2)}  Y ${data.position.y.toFixed(2)}  Z ${data.position.z.toFixed(2)}`,
      `Vel (m/s): X ${data.velocity.x.toFixed(2)}  Y ${data.velocity.y.toFixed(2)}  Z ${data.velocity.z.toFixed(2)}`,
      `Speed    : ${data.horizontalSpeed.toFixed(2)} m/s (${data.sprinting ? 'SPRINT' : 'WALK'})`,
      `Grounded : ${data.grounded ? 'YES' : 'NO'} | Cam Dist: ${data.cameraDistance.toFixed(2)} m`,
      `Mouse    : ${data.pointerLocked ? 'LOCKED (ESC to free)' : 'UNLOCKED (Click to lock)'}`,
    ].join('\n');
  }

  public dispose(): void {
    this.qualitySelect.removeEventListener('change', this.handleQualityChange);
    this.panel.remove();
  }

  private readonly handleQualityChange = (): void => {
    const value = this.qualitySelect.value as GraphicsQuality;
    this.onQualityChange(value);
  };
}
