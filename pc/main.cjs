const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const electron = process.versions.electron ? require('electron') : null;

const isPackaged = Boolean(electron && electron.app && electron.app.isPackaged);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.resolve(__dirname, 'dist');
const VCMAP_DIR = isPackaged
  ? path.join(process.resourcesPath, 'VcMap')
  : path.resolve(PROJECT_ROOT, 'VcMap');
const CARS_DIR = isPackaged
  ? path.join(process.resourcesPath, 'Cars')
  : path.resolve(PROJECT_ROOT, 'Cars');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function serveFileWithRanges(req, res, filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.statusCode = 404;
    res.end('Not found');
    return;
  }

  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');

  const range = req.headers.range;
  if (range) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (match) {
      const start = Number(match[1]);
      const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  res.statusCode = 200;
  res.setHeader('Content-Length', String(stat.size));
  fs.createReadStream(filePath).pipe(res);
}

function startLocalAssetServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const rawUrl = (req.url || '/').split('?')[0];
      const decoded = decodeURIComponent(rawUrl);

      if (decoded.startsWith('/VcMap/')) {
        const target = path.resolve(VCMAP_DIR, path.basename(decoded));
        if (!target.startsWith(VCMAP_DIR)) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        serveFileWithRanges(req, res, target);
        return;
      }

      if (decoded.startsWith('/Cars/')) {
        const target = path.resolve(CARS_DIR, path.basename(decoded));
        if (!target.startsWith(CARS_DIR)) {
          res.statusCode = 403;
          res.end('Forbidden');
          return;
        }
        serveFileWithRanges(req, res, target);
        return;
      }

      const relPath = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
      const target = path.resolve(DIST_DIR, relPath);
      if (!target.startsWith(DIST_DIR)) {
        res.statusCode = 403;
        res.end('Forbidden');
        return;
      }
      // Read bundled frontend files directly so ASAR paths work uniformly without streams.
      fs.readFile(target, (err, data) => {
        if (err) {
          res.statusCode = 404;
          res.end('Not found');
          return;
        }
        const ext = path.extname(target).toLowerCase();
        res.statusCode = 200;
        res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
        res.setHeader('Content-Length', String(data.length));
        res.end(data);
      });
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Failed to bind local PC server port.'));
        return;
      }
      resolve({ server, port: address.port });
    });
  });
}

let mainWindow = null;
let localServer = null;

async function createDesktopWindow(BrowserWindowCtor) {
  mainWindow = new BrowserWindowCtor({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    title: 'VICE CITY 3D — PC Edition',
    autoHideMenuBar: true,
    backgroundColor: '#120821',
    webPreferences: {
      preload: path.resolve(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    await mainWindow.loadURL(devUrl);
  } else {
    if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
      throw new Error('PC build missing: run "npm run build:pc" before launching the PC app.');
    }
    const started = await startLocalAssetServer();
    localServer = started.server;
    await mainWindow.loadURL(`http://127.0.0.1:${started.port}/`);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

if (require.main === module && electron) {
  const { app, BrowserWindow, globalShortcut } = electron;

  // Enable hardware WebGL2 acceleration for smooth desktop 3D rendering.
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  app.commandLine.appendSwitch('enable-webgl');

  app.whenReady().then(async () => {
    await createDesktopWindow(BrowserWindow);

    globalShortcut.register('F11', () => {
      if (mainWindow) {
        mainWindow.setFullScreen(!mainWindow.isFullScreen());
      }
    });

    app.on('activate', async () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        await createDesktopWindow(BrowserWindow);
      }
    });
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (localServer) {
      localServer.close();
      localServer = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}

module.exports = { startLocalAssetServer };
