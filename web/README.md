# Vice City 3D — Web Application (`web/`)

This folder contains the complete Vite + TypeScript + Three.js + Rapier3D web application:

- `src/` — Engine, physics, world loader, vehicles (including flying DeLorean), traffic, and footpath NPCs
- `public/` — Browser static assets (`/assets/models/ferrari.glb`, `/draco/`)
- `index.html`, `tsconfig.json`, `vite.config.ts`, `package.json`
- `dist/` — Built browser-deployable production output

## Run from `web/` or repository root

Inside `web/`:
```bash
npm run dev      # Start Vite dev server on http://localhost:5173
npm run build    # Type-check & build deployable bundle into web/dist/
npm run preview  # Preview web/dist/ on http://localhost:4173
```

From repository root:
```bash
npm run dev:web
npm run build:web
npm run preview:web
```
