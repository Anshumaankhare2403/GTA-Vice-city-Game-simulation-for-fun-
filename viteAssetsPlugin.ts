import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

/**
 * Serves large Vice City GLB directories (/VcMap/ and /Cars/) with HTTP byte-range
 * streaming support during Vite dev and preview sessions.
 */
export function createVcAssetsPlugin(projectRoot: string): Plugin {
  const folderMappings = [
    { prefix: '/VcMap/', dir: path.resolve(projectRoot, 'VcMap') },
    { prefix: '/Cars/', dir: path.resolve(projectRoot, 'Cars') },
  ];

  const middleware = (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const rawUrl = req.url?.split('?')[0] ?? '';
    const mapping = folderMappings.find((m) => rawUrl.startsWith(m.prefix));
    if (!mapping) {
      next();
      return;
    }

    const fileName = path.basename(decodeURIComponent(rawUrl));
    const filePath = path.resolve(mapping.dir, fileName);

    if (!filePath.startsWith(mapping.dir) || !fs.existsSync(filePath)) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }

    const stat = fs.statSync(filePath);
    res.setHeader('Content-Type', 'model/gltf-binary');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=3600');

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
  };

  return {
    name: 'serve-vcmap-and-cars',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
