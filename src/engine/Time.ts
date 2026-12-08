/**
 * Tracks frame timing, smoothed FPS, and a fixed-timestep accumulator
 * decoupled from the browser's rendering refresh rate.
 */
export class Time {
  public readonly fixedDeltaTime: number;
  private readonly maxFrameDelta: number;

  private lastTimestampMs = 0;
  private accumulator = 0;
  private initialized = false;

  public deltaTime = 0;
  public elapsedTime = 0;
  public alpha = 0;
  public physicsStepsLastFrame = 0;
  public totalPhysicsSteps = 0;
  public fps = 60;
  public frameTimeMs = 16.67;

  private fpsFrameCount = 0;
  private fpsElapsed = 0;

  constructor(fixedHz = 60, maxFrameDelta = 0.1) {
    this.fixedDeltaTime = 1 / fixedHz;
    this.maxFrameDelta = maxFrameDelta;
  }

  /**
   * Resets the frame clock so tab switches or loading pauses do not cause
   * huge delta spikes on the next update.
   */
  public reset(nowMs = performance.now()): void {
    this.lastTimestampMs = nowMs;
    this.accumulator = 0;
    this.deltaTime = 0;
    this.alpha = 0;
    this.physicsStepsLastFrame = 0;
    this.initialized = true;
  }

  /**
   * Advances frame timing and feeds the fixed-timestep accumulator.
   */
  public update(nowMs = performance.now()): void {
    if (!this.initialized) {
      this.reset(nowMs);
      return;
    }

    const rawDelta = Math.max(0, (nowMs - this.lastTimestampMs) / 1000);
    this.lastTimestampMs = nowMs;

    // Clamp delta to prevent spiral-of-death after tab switches or breakpoints.
    this.deltaTime = Math.min(rawDelta, this.maxFrameDelta);
    this.elapsedTime += this.deltaTime;
    this.accumulator += this.deltaTime;
    this.physicsStepsLastFrame = 0;

    // Update smoothed FPS every 250ms.
    this.fpsFrameCount += 1;
    this.fpsElapsed += rawDelta;
    if (this.fpsElapsed >= 0.25) {
      this.fps = Math.round(this.fpsFrameCount / this.fpsElapsed);
      this.frameTimeMs = (this.fpsElapsed / this.fpsFrameCount) * 1000;
      this.fpsFrameCount = 0;
      this.fpsElapsed = 0;
    }
  }

  /**
   * Consumes one fixed physics step if enough time has accumulated.
   */
  public consumeFixedStep(): boolean {
    if (this.accumulator + 1e-9 < this.fixedDeltaTime) {
      return false;
    }

    this.accumulator -= this.fixedDeltaTime;
    this.physicsStepsLastFrame += 1;
    this.totalPhysicsSteps += 1;
    return true;
  }

  /**
   * Computes the interpolation alpha in [0, 1) for visual transform smoothing.
   */
  public computeInterpolationAlpha(): number {
    this.alpha = Math.min(1, Math.max(0, this.accumulator / this.fixedDeltaTime));
    return this.alpha;
  }
}
