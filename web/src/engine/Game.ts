import * as THREE from 'three';
import { ThirdPersonCamera } from './Camera';
import { InputManager } from './InputManager';
import { Renderer, type GraphicsQuality } from './Renderer';
import { Time } from './Time';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { PedestrianManager } from '../npc/PedestrianManager';
import { Player } from '../player/Player';
import { PlayerController } from '../player/PlayerController';
import { DebugPanel } from '../ui/DebugPanel';
import { GarageMenu } from '../ui/GarageMenu';
import { LoadingScreen } from '../ui/LoadingScreen';
import { CAR_CATALOG, type CarCatalogEntry } from '../vehicles/CarCatalog';
import { CarModel } from '../vehicles/CarModel';
import { TrafficManager } from '../vehicles/TrafficManager';
import { Vehicle } from '../vehicles/Vehicle';
import { World, type WorldMode } from '../world/World';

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
  private pedestrianManager!: PedestrianManager;
  private trafficManager!: TrafficManager;
  private camera!: ThirdPersonCamera;
  private input!: InputManager;
  private time!: Time;
  private loadingScreen: LoadingScreen;
  private debugPanel: DebugPanel | null = null;
  private garageMenu: GarageMenu | null = null;
  private readonly vehicles: Vehicle[] = [];
  private activeVehicle: Vehicle | null = null;
  private readonly focusTarget = new THREE.Vector3();
  private readonly scratchVehiclePos = new THREE.Vector3();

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
      const urlParams = new URLSearchParams(window.location.search);
      const platformParam = urlParams.get('platform');
      const compiledPlatform =
        typeof __GAME_PLATFORM__ !== 'undefined' ? __GAME_PLATFORM__ : 'pc';
      const platform: 'web' | 'pc' =
        platformParam === 'web' || platformParam === 'pc'
          ? platformParam
          : compiledPlatform;
      const isWebProfile = platform === 'web';

      this.loadingScreen.setProgress(12, 'Initializing WebGL2 Renderer...');
      this.renderer = new Renderer(this.canvas, isWebProfile ? 'medium' : 'high');

      this.loadingScreen.setProgress(35, 'Loading Rapier3D WASM Physics...');
      this.physics = await PhysicsWorld.create(-20);

      const worldParam = urlParams.get('world');
      let worldMode: WorldMode;
      if (worldParam === 'procedural' || worldParam === 'vcmap') {
        worldMode = worldParam;
      } else if (isWebProfile) {
        worldMode = (await this.isVcMapAvailable()) ? 'vcmap' : 'procedural';
      } else {
        worldMode = 'vcmap';
      }

      this.loadingScreen.setProgress(45, 'Initializing Vice City 3D World...');
      this.world = new World(this.physics, worldMode);
      const spawnPosition = await this.world.init(this.physics, (ratio, label) => {
        this.loadingScreen.setProgress(45 + ratio * 38, label);
      });

      // Build Rapier's spatial query pipeline so initial spawn raycasts hit static terrain colliders.
      this.physics.step(1 / 60);

      this.loadingScreen.setProgress(86, 'Spawning Player, Pedestrians & Starter Cars...');
      this.player = new Player();
      this.world.scene.add(this.player.root);
      this.playerController = new PlayerController(this.player, this.physics, spawnPosition);

      this.pedestrianManager = new PedestrianManager(
        this.physics,
        isWebProfile ? 22 : 30,
        worldMode === 'vcmap' ? 4.5 : -0.1
      );
      this.pedestrianManager.populateAround(spawnPosition);
      this.world.scene.add(this.pedestrianManager.group);

      await this.spawnStarterVehicles(spawnPosition);

      this.trafficManager = new TrafficManager(
        this.physics,
        isWebProfile ? 6 : 8,
        worldMode === 'vcmap' ? 4.5 : -0.1,
        worldMode === 'vcmap'
      );
      await this.trafficManager.populateAround(spawnPosition, this.vehicles);
      this.world.scene.add(this.trafficManager.group);

      this.camera = new ThirdPersonCamera(window.innerWidth / Math.max(1, window.innerHeight), {
        distance: 5.5,
        sensitivity: 0.0022,
      });

      this.input = new InputManager(this.canvas);
      this.time = new Time(60, 0.1);

      this.debugPanel = new DebugPanel(this.renderer.getQuality(), (quality: GraphicsQuality) => {
        this.renderer.setQuality(quality);
      });

      this.garageMenu = new GarageMenu(
        (entry) => this.spawnAndEnterCar(entry),
        () => this.input.requestPointerLock()
      );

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
        this.world.startBackgroundStreaming(this.physics, (status) => {
          if (this.hudHint && this.input.isPointerLocked()) {
            this.hudHint.textContent = status.isComplete
              ? 'WASD Move • SHIFT Sprint • SPACE Jump • G Garage • F3 Debug'
              : `Streaming Vice City Map (${status.loadedChunks}/${status.totalChunks}) • WASD Move • G Garage`;
          }
        });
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
    this.garageMenu?.dispose();
    this.loadingScreen.dispose();
    this.input?.dispose();
    for (const v of this.vehicles) {
      this.world?.scene.remove(v.root);
      v.dispose();
    }
    this.vehicles.length = 0;
    this.activeVehicle = null;
    if (this.pedestrianManager) {
      this.world?.scene.remove(this.pedestrianManager.group);
      this.pedestrianManager.dispose();
    }
    if (this.trafficManager) {
      this.world?.scene.remove(this.trafficManager.group);
      this.trafficManager.dispose();
    }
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
          ? 'WASD Move • SHIFT Sprint • SPACE Jump • G Garage • F3 Debug • ESC Free Mouse'
          : 'Click canvas to lock mouse • G Garage • F3 Debug';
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
    if (
      this.started &&
      !this.loadingScreen.isVisible() &&
      !this.garageMenu?.isVisible() &&
      !this.input.isPointerLocked()
    ) {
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

    if (this.input.wasKeyPressed('KeyG') && this.garageMenu) {
      const opened = this.garageMenu.toggle();
      if (opened) {
        this.input.exitPointerLock();
      } else {
        this.input.requestPointerLock();
      }
    }

    if (this.input.wasKeyPressed('KeyF') && !this.garageMenu?.isVisible()) {
      this.toggleVehicleOccupancy();
    }

    if (
      this.activeVehicle?.flightCapable &&
      !this.garageMenu?.isVisible() &&
      this.input.wasKeyPressed('KeyV')
    ) {
      this.activeVehicle.setFlightMode(!this.activeVehicle.isFlying());
    }

    // Fixed-timestep physics accumulator (60 Hz independent of monitor FPS).
    while (this.time.consumeFixedStep()) {
      this.physics.prepareStep();
      if (!this.activeVehicle) {
        this.playerController.fixedUpdate(this.time.fixedDeltaTime, this.input, this.camera);
      }
      for (let i = 0; i < this.vehicles.length; i++) {
        this.vehicles[i]!.prepareStep();
        this.vehicles[i]!.fixedUpdate(this.time.fixedDeltaTime, this.input);
      }
      this.trafficManager.fixedUpdate(this.time.fixedDeltaTime, this.focusTarget, this.vehicles);
      this.physics.step(this.time.fixedDeltaTime);
      for (let i = 0; i < this.vehicles.length; i++) {
        this.vehicles[i]!.syncPhysicsState();
      }
    }

    const alpha = this.time.computeInterpolationAlpha();
    this.physics.syncDynamicTransforms(alpha);
    for (let i = 0; i < this.vehicles.length; i++) {
      this.vehicles[i]!.syncVisual(alpha);
    }
    this.trafficManager.syncVisual(alpha);

    if (this.activeVehicle) {
      this.activeVehicle.getPosition(this.focusTarget);
      this.playerController.state.position.copy(this.focusTarget);
    } else {
      this.playerController.syncVisual(alpha, this.time.deltaTime);
      this.focusTarget.copy(this.playerController.state.position);
    }

    this.pedestrianManager.update(
      this.time.deltaTime,
      this.focusTarget,
      this.vehicles,
      this.trafficManager.cars
    );
    this.world.update(this.time.elapsedTime, this.focusTarget);
    const excludeCollider = this.activeVehicle
      ? this.activeVehicle.chassisCollider.handle
      : this.playerController.handle.collider.handle;

    this.camera.update(
      this.time.deltaTime,
      this.focusTarget,
      this.input,
      this.physics,
      excludeCollider
    );

    this.updateVehiclePrompt();
    this.renderer.render(this.world.scene, this.camera.camera);

    if (this.debugPanel) {
      const physStats = this.physics.getStats();
      let vehicleStatus = `ON FOOT (${this.vehicles.length} cars • [G] Garage)`;
      if (this.activeVehicle) {
        const tel = this.activeVehicle.getTelemetry();
        const modeTag = tel.flying ? 'FLYING' : `${tel.groundedWheels}/4 wheels`;
        vehicleStatus = `${this.activeVehicle.displayName} (${tel.speedKmh.toFixed(0)} km/h | ${modeTag})`;
      }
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
        position: this.focusTarget,
        velocity: this.playerController.state.velocity,
        horizontalSpeed: this.activeVehicle
          ? this.activeVehicle.getSpeedKmh() / 3.6
          : this.playerController.state.horizontalSpeed,
        grounded: this.activeVehicle
          ? this.activeVehicle.getTelemetry().groundedWheels > 0
          : this.playerController.state.grounded,
        sprinting: this.playerController.state.sprinting,
        cameraDistance: this.camera.getDistance(),
        pointerLocked: this.input.isPointerLocked(),
        isWebGL2: this.renderer.isWebGL2,
        districtName: this.world.getCurrentDistrictName(),
        mapStatus: this.world.getMapStatusLabel(),
        vehicleStatus,
        pedestrianCount: this.pedestrianManager.pedestrians.length,
        trafficCount: this.trafficManager.cars.length,
      });
    }

    this.input.endFrame();
    this.rafId = requestAnimationFrame(this.loop);
  };

  private async isVcMapAvailable(): Promise<boolean> {
    try {
      const res = await fetch('/VcMap/bolum1.glb', { method: 'HEAD' });
      const contentType = res.headers.get('content-type') || '';
      return res.ok && !contentType.includes('text/html');
    } catch {
      return false;
    }
  }

  private async spawnStarterVehicles(spawnPos: { x: number; y: number; z: number }): Promise<void> {
    const initialCars = CAR_CATALOG.filter((c) => c.tier === 'initial');
    const offsets = [
      { dx: 4.5, dz: -2.0 },
      { dx: -4.5, dz: -10.0 },
      { dx: 4.8, dz: -18.0 },
      { dx: -4.8, dz: -26.0 },
    ];

    for (let i = 0; i < initialCars.length; i++) {
      const spec = initialCars[i]!;
      const off = offsets[i] ?? { dx: 5, dz: -8 * (i + 1) };
      try {
        await this.spawnVehicleAt(spec, spawnPos.x + off.dx, spawnPos.z + off.dz, Math.PI);
      } catch (err) {
        console.warn(`[Game] Skipping starter vehicle ${spec.id}:`, err);
      }
    }
  }

  private async spawnVehicleAt(
    spec: CarCatalogEntry,
    x: number,
    z: number,
    heading: number
  ): Promise<Vehicle> {
    const groundHit = this.physics.castRay({ x, y: 120, z }, { x: 0, y: -1, z: 0 }, 200);
    const y = groundHit ? groundHit.point.y + 0.52 : this.playerController.state.position.y + 0.4;

    const model = await CarModel.load({
      url: spec.url,
      targetLength: spec.targetLength,
      facingRotationY: spec.facingRotationY,
      paintColor: spec.paintColor,
    });

    const vehicle = new Vehicle(this.physics, model, spec, { x, y, z }, heading);
    this.world.scene.add(vehicle.root);
    this.vehicles.push(vehicle);
    return vehicle;
  }

  private async spawnAndEnterCar(spec: CarCatalogEntry): Promise<void> {
    const forward = new THREE.Vector3();
    this.camera.getForwardFlat(forward);
    const basePos = this.activeVehicle
      ? this.activeVehicle.getPosition(this.scratchVehiclePos)
      : this.playerController.state.position;

    const spawnX = basePos.x + forward.x * 5.0;
    const spawnZ = basePos.z + forward.z * 5.0;
    const heading = Math.atan2(forward.x, forward.z);

    if (this.activeVehicle) {
      this.activeVehicle.setOccupied(false);
      this.activeVehicle = null;
    }

    const vehicle = await this.spawnVehicleAt(spec, spawnX, spawnZ, heading);
    this.activeVehicle = vehicle;
    vehicle.setOccupied(true);
    this.playerController.setActive(false);
    this.camera.setDistance(7.2);
  }

  private toggleVehicleOccupancy(): void {
    if (this.activeVehicle) {
      const exitPos = this.activeVehicle.getExitPosition();
      this.activeVehicle.setOccupied(false);
      this.activeVehicle = null;
      this.playerController.teleport(exitPos.x, exitPos.y + 0.45, exitPos.z);
      this.playerController.setActive(true);
      this.camera.setDistance(5.5);
      return;
    }

    const nearest = this.findNearestVehicle(4.0);
    if (!nearest) return;

    this.activeVehicle = nearest;
    nearest.setOccupied(true);
    this.playerController.setActive(false);
    this.camera.setDistance(7.2);
  }

  private findNearestVehicle(maxDistance: number): Vehicle | null {
    let best: Vehicle | null = null;
    let bestDistSq = maxDistance * maxDistance;
    const pPos = this.playerController.state.position;

    for (const v of this.vehicles) {
      v.getPosition(this.scratchVehiclePos);
      const dSq = pPos.distanceToSquared(this.scratchVehiclePos);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = v;
      }
    }
    return best;
  }

  private updateVehiclePrompt(): void {
    if (!this.hudHint || !this.input.isPointerLocked()) return;

    if (this.activeVehicle) {
      if (this.activeVehicle.flightCapable) {
        this.hudHint.textContent = this.activeVehicle.isFlying()
          ? `${this.activeVehicle.displayName} [FLYING] • W/S Thrust • A/D Turn • SHIFT/E Up • Q/CTRL Down • V Road Mode`
          : `${this.activeVehicle.displayName} [ROAD] • V or SHIFT Fly • W/S Drive • A/D Steer • F Exit • G Garage`;
      } else {
        this.hudHint.textContent =
          `${this.activeVehicle.displayName} • W/S Drive • A/D Steer • SPACE Handbrake • F Exit • G Garage`;
      }
      return;
    }

    const nearby = this.findNearestVehicle(4.2);
    if (nearby) {
      this.hudHint.textContent = `Press F to enter ${nearby.displayName} • G Garage`;
    } else {
      this.hudHint.textContent =
        'WASD Move • SHIFT Sprint • SPACE Jump • G Garage (9 Cars) • F3 Debug';
    }
  }
}
