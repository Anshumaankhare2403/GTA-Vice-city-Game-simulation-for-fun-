# Vice City 3D

A 1980s Miami-inspired 3D open-world driving & exploration sandbox built with **Three.js**, **WebGL2**, **TypeScript**, **Rapier3D WASM physics**, **Vite**, and **Electron**, available as both a **Web Edition (`web/`)** and a standalone **Windows PC Desktop Edition (`pc/`)**.

---

## Screenshots

### Neon Start Screen
![Vice City 3D Start Screen](docs/screenshots/loading-screen.jpg)

### Ocean Drive, Footpath NPCs & Live Traffic
![Ocean Drive Gameplay](docs/screenshots/ocean-drive-gameplay.jpg)

### 1985 DeLorean Time Machine — Road Mode
![DeLorean Road Mode](docs/screenshots/delorean-road-mode.jpg)

### 1985 DeLorean Time Machine — Hover Flight Mode
![DeLorean Hover Flight Mode](docs/screenshots/delorean-flying-mode.jpg)

---

## What Was Built

### 1. 3D Engine & Physics Core
- **Three.js WebGL2 Renderer** (`web/src/engine/Renderer.ts`): ACES Filmic tone mapping, sRGB color space, configurable Low / Medium / High quality presets, and PCF shadow mapping.
- **Rapier3D Fixed-Timestep Physics** (`web/src/physics/PhysicsWorld.ts`, `Collision.ts`): 60 Hz accumulator decoupled from monitor FPS with transform interpolation, kinematic player capsule controller, static Trimesh world colliders, and collision bitmasks (`WORLD`, `PLAYER`, `DYNAMIC_PROP`, `FOOTPATH`, `ROAD`).
- **Third-Person Camera** (`web/src/engine/Camera.ts`): Pointer-Lock mouse look, scroll zoom, smooth pivot interpolation, and Rapier raycast collision avoidance.
- **1980s Sunset Atmosphere** (`web/src/world/Lighting.ts`): Custom gradient sunset sky dome shader, warm sunlight with texel-snapped shadows, hemisphere sky/ocean bounce, and fog.

### 2. Vice City 3D Map & Procedural City Fallback
- **Imported Vice City Map Loader** (`web/src/world/VcMapLoader.ts`): Streams all 6 map chunks (`VcMap/bolum1.glb` – `bolum6.glb`), scales to calibrated street dimensions (`VC_MAP_SCALE = 72`), batches static meshes spatially, shares canonical materials (`MeshLambertMaterial` for matte city geometry), and splits collision triangles into general world geometry, sidewalks (`CollisionGroup.FOOTPATH`), and drivable roads (`CollisionGroup.ROAD`).
- **Procedural 3-District Vice City** (`web/src/world/City.ts`): Complete Ocean Beach, Downtown, and Harbor fallback (`?world=procedural` or automatic fallback on static web hosting without `VcMap/`).

### 3. Vehicles, 9-Car Garage & Flying DeLorean
- **Drivable Physics Vehicles** (`web/src/vehicles/Vehicle.ts`, `CarCatalog.ts`, `CarModel.ts`): Powered by Rapier's `DynamicRayCastVehicleController` with per-material geometry batching, Draco GLB decoding, normalized sizing, and headlights/brake lights.
- **9 Imported Vehicles in `[G]` Garage** (`web/src/ui/GarageMenu.ts`):
  - Vice Cheetah (Ferrari)
  - LSPD Police Interceptor
  - Entity XF Supercar
  - Gallivanter Baller SUV
  - 1965 Pontiac GTO
  - 1989 Audi 90 Quattro IMSA
  - **1985 DeLorean Time Machine (`FLYING CAR`)**
  - 1970 Plymouth Superbird
  - Ferrari Daytona SP3
- **Dual Road + Flight DeLorean** (`Vehicle.ts`): Drive normally on wheels or press **`V`** / **`SHIFT`** to ignite cyan underbody hover thrusters, pitch/bank cleanly through the skyline, hover stationary in mid-air, and auto-land back onto the road.

### 4. Living City: Autonomous Traffic & Footpath Pedestrians
- **Sidewalk Pedestrians** (`web/src/npc/Pedestrian.ts`, `PedestrianManager.ts`): `30` articulated 1980s pedestrians (`22` in Web preset) that spawn exclusively on footpath/sidewalk surfaces (`CollisionGroup.FOOTPATH`), steer around corners along sidewalk corridors with curb guards, flee from nearby speeding vehicles, and recover from knockdowns.
- **Autonomous Road Traffic** (`web/src/vehicles/TrafficCar.ts`, `TrafficManager.ts`): Kinematic Rapier-backed AI cars (`8` in PC preset, `6` in Web preset) sharing cached car models, aligned continuously along road tangents (`CollisionGroup.ROAD`), keeping right-hand lanes around curves, braking for players/obstacles/traffic, and recycling smoothly into the player's active neighborhood.

### 5. UI & Telemetry
- **Loading Screen** (`web/src/ui/LoadingScreen.ts`): Progress bar, controls legend, and start prompt.
- **Debug Panel (`[F3]`)** (`web/src/ui/DebugPanel.ts`): Live FPS, draw calls, triangle count, 60 Hz physics steps, active district & streaming status, pedestrian/traffic counts, player coordinates, velocity, and live quality switcher.

---

## Controls

| Context | Key | Action |
|---|---|---|
| **On Foot** | `W` `A` `S` `D` | Walk / Move |
| | `SHIFT` | Sprint |
| | `SPACE` | Jump |
| | `Mouse` | Look around (click canvas to lock cursor) |
| **Vehicles** | `F` | Enter / Exit nearest car |
| | `G` | Open 9-Car Garage Spawner |
| | `W` / `S` | Accelerate / Brake & Reverse |
| | `A` / `D` | Steer left / right |
| | `SPACE` | Handbrake |
| **DeLorean Flight** | `V` or `SHIFT` / `E` | Take off / Toggle Road & Flight mode |
| | `W` / `S` | Forward / Reverse air thrust |
| | `A` / `D` | Turn & bank |
| | `SHIFT` / `E` | Climb altitude |
| | `Q` / `CTRL` | Descend (hold near road to land on wheels) |
| | `SPACE` | Mid-air hover brake |
| **System** | `F3` | Toggle Debug & Quality panel |
| | `F11` | Toggle Fullscreen (PC Desktop App) |
| | `ESC` | Release mouse lock |

---

## Project Structure

```text
GTA-Vice-city-Game-simulation-for-fun-/
├── web/                        # Complete Vite + TypeScript Web Application
│   ├── src/
│   │   ├── engine/             # Game, Renderer, Camera, Time, InputManager
│   │   ├── physics/            # PhysicsWorld, Collision groups & raycasts
│   │   ├── player/             # Player mesh & kinematic PlayerController
│   │   ├── vehicles/           # CarCatalog, CarModel, Vehicle, TrafficCar, TrafficManager
│   │   ├── npc/                # Pedestrian & footpath-following PedestrianManager
│   │   ├── world/              # VcMapLoader, City, Lighting, Ocean, Roads, Bridges
│   │   └── ui/                 # LoadingScreen, DebugPanel, GarageMenu
│   ├── public/                 # Static browser assets (ferrari.glb, draco/)
│   ├── index.html
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── package.json
│   └── launch-web.bat
│
├── pc/                         # Electron Windows PC Desktop Application & Installer
│   ├── main.cjs                # Electron window + HTTP byte-range asset server
│   ├── preload.cjs             # Desktop contextBridge
│   ├── vite.config.ts          # Builds web/ source for PC runtime into pc/dist/
│   ├── electron-builder.json   # NSIS Windows installer configuration
│   └── launch-pc.bat
│
├── VcMap/                      # Local Vice City map GLBs (bolum1..6.glb, gitignored)
├── Cars/                       # Local extra car GLBs (gitignored)
├── docs/screenshots/           # README screenshots
├── viteAssetsPlugin.ts         # Shared /VcMap/ and /Cars/ byte-range Vite middleware
└── package.json                # Root workspace scripts (Web & PC)
```

---

## Setup & Commands

Install dependencies from the repository root:

```bash
npm install
```

### Web Edition (`web/`)
```bash
npm run dev:web      # Start browser dev server at http://localhost:5173 (alias: npm run dev)
npm run build:web    # Type-check & build deployable static site into web/dist/
npm run preview:web  # Preview web/dist/ at http://localhost:4173
```
*(You can also double-click `web/launch-web.bat`, or run `npm run dev` / `npm run build` directly inside `web/`.)*

### PC Desktop Edition (`pc/`)
```bash
npm run dev:pc       # Start PC Vite dev server on http://localhost:5174
npm run build:pc     # Type-check & build PC desktop bundle into pc/dist/
npm run start:pc     # Launch the Electron desktop game window
npm run package:pc   # Build Windows NSIS installer into pc/installer/
```
Running `npm run package:pc` bundles Electron, `pc/dist/`, `VcMap/`, and `Cars/` into:
- `pc/installer/Vice-City-3D-Setup-0.1.0.exe` (Windows Setup Wizard with Desktop & Start Menu shortcuts)
- `pc/installer/win-unpacked/Vice City 3D.exe` (Portable unpacked desktop build)

*(Note: Because `VcMap/` and `Cars/` contain files over GitHub's 100 MB limit, those two large binary folders are gitignored and kept locally on disk. Web builds automatically fall back to the built-in procedural 3-district city and `ferrari.glb` when deployed without them.)*
