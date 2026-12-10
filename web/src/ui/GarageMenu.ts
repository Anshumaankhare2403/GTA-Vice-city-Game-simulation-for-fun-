import { CAR_CATALOG, type CarCatalogEntry } from '../vehicles/CarCatalog';

/**
 * Toggleable (G) Vice City Garage overlay allowing the player to spawn and
 * drive any of the 9 imported GLB vehicles.
 */
export class GarageMenu {
  private readonly panel: HTMLDivElement;
  private readonly listEl: HTMLDivElement;
  private readonly statusEl: HTMLParagraphElement;
  private readonly onSelectCar: (entry: CarCatalogEntry) => Promise<void>;
  private readonly onClose: () => void;

  private visible = false;
  private busy = false;

  constructor(
    onSelectCar: (entry: CarCatalogEntry) => Promise<void>,
    onClose: () => void,
    parent: HTMLElement = document.body
  ) {
    this.onSelectCar = onSelectCar;
    this.onClose = onClose;

    this.panel = document.createElement('div');
    this.panel.id = 'vc-garage-menu';
    this.panel.hidden = true;
    this.panel.innerHTML = `
      <div class="vc-garage-card">
        <div class="vc-garage-header">
          <div>
            <div class="vc-badge">GARAGE • ${CAR_CATALOG.length} VEHICLES</div>
            <h2>VICE CITY <span>CAR SPAWNER</span></h2>
          </div>
          <button type="button" class="vc-garage-close" title="Close [G]">✕</button>
        </div>
        <p class="vc-garage-status">Select a vehicle to spawn &amp; drive</p>
        <div class="vc-garage-list"></div>
      </div>
    `;

    this.statusEl = this.panel.querySelector('.vc-garage-status') as HTMLParagraphElement;
    this.listEl = this.panel.querySelector('.vc-garage-list') as HTMLDivElement;
    const closeBtn = this.panel.querySelector('.vc-garage-close') as HTMLButtonElement;
    closeBtn.addEventListener('click', () => this.hide(true));

    this.renderButtons();
    parent.appendChild(this.panel);
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public show(): void {
    this.visible = true;
    this.panel.hidden = false;
  }

  public hide(notifyClose = false): void {
    this.visible = false;
    this.panel.hidden = true;
    if (notifyClose) {
      this.onClose();
    }
  }

  public toggle(): boolean {
    if (this.visible) {
      this.hide(true);
    } else {
      this.show();
    }
    return this.visible;
  }

  public dispose(): void {
    this.panel.remove();
  }

  private renderButtons(): void {
    this.listEl.innerHTML = '';
    for (let i = 0; i < CAR_CATALOG.length; i++) {
      const car = CAR_CATALOG[i]!;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vc-garage-item';
      const flightLabel = car.flightCapable ? ' • FLYING CAR' : '';
      btn.innerHTML = `
        <span class="vc-car-name">${i + 1}. ${car.name}</span>
        <span class="vc-car-meta">${car.category}${flightLabel} • ${car.topSpeedKmh} km/h • ${car.sizeMb.toFixed(1)} MB</span>
      `;
      btn.addEventListener('click', () => {
        void this.handlePick(car, btn);
      });
      this.listEl.appendChild(btn);
    }
  }

  private async handlePick(car: CarCatalogEntry, btn: HTMLButtonElement): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    btn.classList.add('vc-loading');
    this.statusEl.textContent = `Loading ${car.name} (${car.sizeMb.toFixed(1)} MB)...`;

    try {
      await this.onSelectCar(car);
      this.statusEl.textContent = `Spawned ${car.name}!`;
      this.hide(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.statusEl.textContent = `Failed to load ${car.name}: ${msg}`;
    } finally {
      btn.classList.remove('vc-loading');
      this.busy = false;
    }
  }
}
