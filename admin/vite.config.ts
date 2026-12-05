import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
/** The game server the dev server forwards /api and /uploads to. */
const server = process.env.API_URL ?? 'http://localhost:3000';

export default defineConfig({
  base: '/admin/',
  resolve: {
    alias: {
      '@game': here('../games/match3/src'),
      // Types only (the admin API contract).
      '@server': here('../server/src'),
      // Road Atlas's shared rules (players' level settings, coin packs).
      '@race': here('../games/race/src'),
    },
  },
  oxc: { jsx: { runtime: 'automatic', importSource: 'react' } },
  server: {
    port: 5181,
    strictPort: true,
    host: true,
    proxy: { '/api': server, '/uploads': server },
  },
  preview: { port: 5181, proxy: { '/api': server, '/uploads': server } },
  worker: { format: 'es' },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
