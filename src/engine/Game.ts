import { ThirdPersonCamera } from './Camera';
import { InputManager } from './InputManager';
import { Renderer, type GraphicsQuality } from './Renderer';
import { Time } from './Time';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { Player } from '../player/Player';
import { PlayerController } from '../player/PlayerController';
import { DebugPanel } from '../ui/DebugPanel';
import { LoadingScreen } from '../ui/LoadingScreen';
import { World } from '../world/World';

/**
 * Central game coordinator owning the engine lifecycle, fixed-timestep physics
 * loop, rendering, resize handling, and resource disposal.
 */
export class Game {
  private readonly canvas: HTMLCanvasElement;
  private readonly hudHint: HTMLElement | null;

  private renderer!: Renderer;
  private physics!: PhysicsWorld;
  private world!: World;
  private player!: Player;
  private playerController!: PlayerController;
  private camera!: ThirdPersonCamera;
  private input!: InputManager;
  private time!: Time;
  private loadingScreen: LoadingScreen;
  private debugPanel: DebugPanel | null = null;

  private rafId: number | null = null;
  private started = false;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.hudHint = document.getElementById('hud-hint');
    this.loadingScreen = new LoadingScreen();
  }

  public async init(): Promise<void> {
    try {
      this.loadingScreen.setProgress(12, 'Initializing WebGL2 Renderer...');
      this.renderer = new Renderer(this.canvas, 'high');

      this.loadingScreen.setProgress(35, 'Loading Rapier3D WASM Physics...');
      this.physics = await PhysicsWorld.create(-20);

      this.loadingScreen.setProgress(62, 'Building Ocean Beach 1980s World...');
      this.world = new World(this.physics);

      this.loadingScreen.setProgress(82, 'Spawning Player & Third-Person Camera...');
      this.player = new Player();
      this.world.scene.add(this.player.root);
      this.playerController = new PlayerController(this.player, this.physics, {
        x: 28,
        y: 1.2,
        z: 18,
      });

      this.camera = new ThirdPersonCamera(window.innerWidth / Math.max(1, window.innerHeight), {
        distance: 5.5,
        sensitivity: 0.0022,
      });

      this.input = new InputManager(this.canvas);
      this.time = new Time(60, 0.1);

      this.debugPanel = new DebugPanel(this.renderer.getQuality(), (quality: GraphicsQuality) => {
        this.renderer.setQuality(quality);
      });

      this.bindEvents();

      // Render an initial frame behind the start screen.
      this.camera.update(
        1 / 60,
        this.playerController.state.position,
        this.input,
        this.physics,
        this.playerController.handle.collider.handle
      );
      this.world.update(0, this.playerController.state.position);
      this.renderer.render(this.world.scene, this.camera.camera);

      this.loadingScreen.showReady(() => {
        this.start();
      });
    } catch (error) {
      this.loadingScreen.showError(error);
      throw error;
    }
  }

  public start(): void {
    if (this.disposed) {
      return;
    }
    this.input.requestPointerLock();
    if (!this.started) {
      this.started = true;
      this.time.reset();
      this.rafId = requestAnimationFrame(this.loop);
    }
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.handleResize);
    this.canvas.removeEventListener('click', this.handleCanvasClick);

    this.debugPanel?.dispose();
    this.loadingScreen.dispose();
    this.input?.dispose();
    this.player?.dispose();
    this.world?.dispose();
    this.physics?.dispose();
    this.renderer?.dispose();
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    this.canvas.addEventListener('click', this.handleCanvasClick);
    this.input.onPointerLockChange((locked) => {
      if (this.hudHint) {
        this.hudHint.textContent = locked
          ? 'WASD Move • SHIFT Sprint • SPACE Jump • Scroll Zoom • F3 Debug • ESC Free Mouse'
          : 'Click canvas to lock mouse for look • F3 Debug';
      }
    });
    if (this.hudHint) {
      this.hudHint.textContent = 'Click PLAY to enter Vice City • F3 Debug';
    }
  }

  private readonly handleResize = (): void => {
    const width = window.innerWidth;
    const height = Math.max(1, window.innerHeight);
    this.renderer.resize(width, height);
    this.camera.setAspect(width / height);
  };

  private readonly handleCanvasClick = (): void => {
    if (this.started && !this.loadingScreen.isVisible() && !this.input.isPointerLocked()) {
      this.input.requestPointerLock();
    }
  };

  private readonly loop = (nowMs: number): void => {
    if (this.disposed) {
      return;
    }

    this.time.update(nowMs);

    if (this.input.wasKeyPressed('F3')) {
      this.debugPanel?.toggle();
    }

    // Fixed-timestep physics accumulator (60 Hz independent of monitor FPS).
    while (this.time.consumeFixedStep()) {
      this.physics.prepareStep();
      this.playerController.fixedUpdate(this.time.fixedDeltaTime, this.input, this.camera);
      this.physics.step(this.time.fixedDeltaTime);
    }

    const alpha = this.time.computeInterpolationAlpha();
    this.physics.syncDynamicTransforms(alpha);
    this.playerController.syncVisual(alpha, this.time.deltaTime);

    this.world.update(this.time.elapsedTime, this.playerController.state.position);
    this.camera.update(
      this.time.deltaTime,
      this.playerController.state.position,
      this.input,
      this.physics,
      this.playerController.handle.collider.handle
    );

    this.renderer.render(this.world.scene, this.camera.camera);

    if (this.debugPanel) {
      const physStats = this.physics.getStats();
      this.debugPanel.update(nowMs, {
        fps: this.time.fps,
        frameTimeMs: this.time.frameTimeMs,
        fixedHz: 60,
        physicsStepsLastFrame: this.time.physicsStepsLastFrame,
        totalPhysicsSteps: this.time.totalPhysicsSteps,
        rigidBodies: physStats.rigidBodies,
        colliders: physStats.colliders,
        drawCalls: this.renderer.getDrawCalls(),
        triangles: this.renderer.getTriangles(),
        position: this.playerController.state.position,
        velocity: this.playerController.state.velocity,
        horizontalSpeed: this.playerController.state.horizontalSpeed,
        grounded: this.playerController.state.grounded,
        sprinting: this.playerController.state.sprinting,
        cameraDistance: this.camera.getDistance(),
        pointerLocked: this.input.isPointerLocked(),
        isWebGL2: this.renderer.isWebGL2,
      });
    }

    this.input.endFrame();
    this.rafId = requestAnimationFrame(this.loop);
  };
}
