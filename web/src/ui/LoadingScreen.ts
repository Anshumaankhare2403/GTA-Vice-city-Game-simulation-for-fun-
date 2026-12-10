/**
 * Vice City-inspired loading and start overlay showing real initialization
 * progress, error reporting, and a PLAY button to enter Pointer Lock gameplay.
 */
export class LoadingScreen {
  private readonly overlay: HTMLDivElement;
  private readonly statusText: HTMLParagraphElement;
  private readonly progressFill: HTMLDivElement;
  private readonly progressPct: HTMLSpanElement;
  private readonly errorBox: HTMLDivElement;
  private readonly playButton: HTMLButtonElement;
  private readonly progressWrap: HTMLDivElement;

  private onPlayCallback: (() => void) | null = null;

  constructor(parent: HTMLElement = document.body) {
    this.overlay = document.createElement('div');
    this.overlay.id = 'vc-loading-overlay';
    this.overlay.innerHTML = `
      <div class="vc-backdrop-grid"></div>
      <div class="vc-card">
        <div class="vc-badge">MILESTONE 1 • ENGINE FOUNDATION</div>
        <h1 class="vc-title">VICE CITY <span>3D</span></h1>
        <p class="vc-subtitle">OCEAN BEACH ENGINE SANDBOX • THREE.JS + RAPIER3D</p>

        <div class="vc-progress-wrap">
          <div class="vc-progress-header">
            <p class="vc-status-text">Initializing engine...</p>
            <span class="vc-progress-pct">0%</span>
          </div>
          <div class="vc-progress-track">
            <div class="vc-progress-fill"></div>
          </div>
        </div>

        <div class="vc-error-box" hidden></div>

        <button class="vc-play-btn" type="button" hidden>PLAY</button>

        <div class="vc-controls-grid">
          <div><kbd>W A S D</kbd> Move / Drive</div>
          <div><kbd>SHIFT</kbd> Sprint</div>
          <div><kbd>SPACE</kbd> Jump / Handbrake</div>
          <div><kbd>F</kbd> Enter / Exit Car</div>
          <div><kbd>G</kbd> Car Spawner (9 Cars)</div>
          <div><kbd>F3</kbd> Debug Panel</div>
        </div>
      </div>
    `;

    this.statusText = this.overlay.querySelector('.vc-status-text') as HTMLParagraphElement;
    this.progressFill = this.overlay.querySelector('.vc-progress-fill') as HTMLDivElement;
    this.progressPct = this.overlay.querySelector('.vc-progress-pct') as HTMLSpanElement;
    this.errorBox = this.overlay.querySelector('.vc-error-box') as HTMLDivElement;
    this.playButton = this.overlay.querySelector('.vc-play-btn') as HTMLButtonElement;
    this.progressWrap = this.overlay.querySelector('.vc-progress-wrap') as HTMLDivElement;

    this.playButton.addEventListener('click', this.handlePlayClick);
    parent.appendChild(this.overlay);
  }

  public setProgress(percent: number, message: string): void {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    this.progressFill.style.width = `${clamped}%`;
    this.progressPct.textContent = `${clamped}%`;
    this.statusText.textContent = message;
  }

  public showError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.errorBox.textContent = `Initialization failed: ${message}`;
    this.errorBox.hidden = false;
    this.statusText.textContent = 'Engine startup halted';
    this.playButton.hidden = true;
  }

  public showReady(onPlay: () => void): void {
    this.onPlayCallback = onPlay;
    this.setProgress(100, 'Engine Ready — Welcome to Ocean Beach');
    this.playButton.hidden = false;
  }

  public showPausePrompt(onResume: () => void): void {
    this.onPlayCallback = onResume;
    this.progressWrap.hidden = true;
    this.playButton.textContent = 'RESUME';
    this.playButton.hidden = false;
    this.overlay.classList.remove('vc-hidden');
  }

  public hide(): void {
    this.overlay.classList.add('vc-hidden');
  }

  public isVisible(): boolean {
    return !this.overlay.classList.contains('vc-hidden');
  }

  public dispose(): void {
    this.playButton.removeEventListener('click', this.handlePlayClick);
    this.overlay.remove();
  }

  private readonly handlePlayClick = (): void => {
    this.hide();
    if (this.onPlayCallback) {
      this.onPlayCallback();
    }
  };
}
