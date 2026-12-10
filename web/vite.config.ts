import path from 'node:path';
import { defineConfig } from 'vite';
import { createVcAssetsPlugin } from '../viteAssetsPlugin';

const repoRoot = path.resolve(__dirname, '..');

export default defineConfig({
  root: __dirname,
  publicDir: path.resolve(__dirname, 'public'),
  base: './',
  plugins: [createVcAssetsPlugin(repoRoot)],
  define: {
    __GAME_PLATFORM__: JSON.stringify('web'),
  },
  server: {
    port: 5173,
    open: false,
  },
  preview: {
    port: 4173,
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
