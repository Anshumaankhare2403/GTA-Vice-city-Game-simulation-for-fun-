# Vice City 3D — PC Desktop Edition & Windows Installer (`pc/`)

Standalone Electron desktop edition & Windows setup installer bundling the complete game runtime, all 9 `/Cars/*.glb` vehicles, and all 6 `/VcMap/bolum1..6.glb` map chunks.

## Commands (run from repository root)

```bash
npm run build:pc    # Build desktop bundle into pc/dist/
npm run start:pc    # Run directly in Electron desktop window
npm run package:pc  # Build Windows setup installer into pc/installer/
```

## Windows Installer Output
Running `npm run package:pc` generates:
- `pc/installer/Vice-City-3D-Setup-0.1.0.exe` — full Windows installer (creates Desktop & Start Menu shortcuts; bundles Electron runtime + `pc/dist/` + `VcMap/` + `Cars/`)
- `pc/installer/win-unpacked/Vice City 3D.exe` — portable unpacked desktop folder

You can also double-click `launch-pc.bat` to launch the unpacked PC app directly.
