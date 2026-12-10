import path from 'node:path';
import { defineConfig } from 'vite';
import { createVcAssetsPlugin } from '../viteAssetsPlugin';

const repoRoot = path.resolve(__dirname, '..');
const webRoot = path.resolve(__dirname, '../web');

export default defineConfig({
  root: webRoot,
  publicDir: path.resolve(webRoot, 'public'),
  base: './',
  plugins: [createVcAssetsPlugin(repoRoot)],
  define: {
    __GAME_PLATFORM__: JSON.stringify('pc'),
  },
  server: {
    port: 5174,
    open: false,
  },
  optimizeDeps: {
    exclude: ['@dimforge/rapier3d-compat'],
  },
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
  },
});
