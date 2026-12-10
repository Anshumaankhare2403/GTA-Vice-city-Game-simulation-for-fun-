export interface MouseDelta {
  x: number;
  y: number;
}

/**
 * Centralized keyboard, mouse-look, and Pointer Lock manager.
 */
export class InputManager {
  private readonly targetElement: HTMLElement;
  private readonly keysDown = new Set<string>();
  private readonly keysJustPressed = new Set<string>();

  private mouseDeltaX = 0;
  private mouseDeltaY = 0;
  private wheelDelta = 0;
  private pointerLocked = false;
  private disposed = false;

  private readonly mouseDeltaResult: MouseDelta = { x: 0, y: 0 };

  private readonly onPointerLockChangeListeners = new Set<(locked: boolean) => void>();

  constructor(targetElement: HTMLElement) {
    this.targetElement = targetElement;
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('pointerlockerror', this.handlePointerLockError);
    window.addEventListener('mousemove', this.handleMouseMove);
    this.targetElement.addEventListener('wheel', this.handleWheel, { passive: true });
  }

  public isKeyDown(code: string): boolean {
    return this.keysDown.has(code);
  }

  public wasKeyPressed(code: string): boolean {
    return this.keysJustPressed.has(code);
  }

  public isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  public requestPointerLock(): void {
    if (this.disposed || document.pointerLockElement === this.targetElement) {
      return;
    }
    try {
      const maybePromise = this.targetElement.requestPointerLock() as unknown;
      if (maybePromise instanceof Promise) {
        maybePromise.catch(() => {
          // Pointer lock rejections can happen when user hits Escape rapidly.
        });
      }
    } catch {
      // Ignore browser gesture restriction errors.
    }
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement === this.targetElement) {
      document.exitPointerLock();
    }
  }

  public onPointerLockChange(listener: (locked: boolean) => void): () => void {
    this.onPointerLockChangeListeners.add(listener);
    return () => {
      this.onPointerLockChangeListeners.delete(listener);
    };
  }

  /**
   * Returns accumulated mouse movement since the last call and resets it.
   */
  public consumeMouseDelta(): MouseDelta {
    this.mouseDeltaResult.x = this.mouseDeltaX;
    this.mouseDeltaResult.y = this.mouseDeltaY;
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    return this.mouseDeltaResult;
  }

  public consumeWheelDelta(): number {
    const delta = this.wheelDelta;
    this.wheelDelta = 0;
    return delta;
  }

  /**
   * Clears per-frame pressed edges at the end of a frame.
   */
  public endFrame(): void {
    this.keysJustPressed.clear();
  }

  public clearAllKeys(): void {
    this.keysDown.clear();
    this.keysJustPressed.clear();
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.wheelDelta = 0;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearAllKeys();
    this.onPointerLockChangeListeners.clear();
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('pointerlockerror', this.handlePointerLockError);
    window.removeEventListener('mousemove', this.handleMouseMove);
    this.targetElement.removeEventListener('wheel', this.handleWheel);
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'F3') {
      event.preventDefault();
    }
    if (!this.keysDown.has(event.code)) {
      this.keysJustPressed.add(event.code);
    }
    this.keysDown.add(event.code);
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.keysDown.delete(event.code);
  };

  private readonly handleWindowBlur = (): void => {
    this.clearAllKeys();
  };

  private readonly handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearAllKeys();
    }
  };

  private readonly handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.targetElement;
    if (!this.pointerLocked) {
      this.mouseDeltaX = 0;
      this.mouseDeltaY = 0;
    }
    for (const listener of this.onPointerLockChangeListeners) {
      listener(this.pointerLocked);
    }
  };

  private readonly handlePointerLockError = (): void => {
    this.pointerLocked = false;
  };

  private readonly handleMouseMove = (event: MouseEvent): void => {
    if (!this.pointerLocked) {
      return;
    }
    // Clamp extreme single-event deltas reported by some browsers on lock entry.
    const clampedX = Math.max(-250, Math.min(250, event.movementX));
    const clampedY = Math.max(-250, Math.min(250, event.movementY));
    this.mouseDeltaX += clampedX;
    this.mouseDeltaY += clampedY;
  };

  private readonly handleWheel = (event: WheelEvent): void => {
    this.wheelDelta += event.deltaY;
  };
}
