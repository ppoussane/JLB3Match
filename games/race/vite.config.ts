import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The game server serves the built game at /race/ (Matchday is at /). In development the server runs
// separately (npm run dev:server, port 3000) and this dev server passes /api requests on to it.
const api = process.env.API_PROXY || 'http://localhost:3000';

export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/race/' : '/',
  plugins: [react()],
  server: { host: '127.0.0.1', port: Number(process.env.PORT) || 5199, strictPort: true, proxy: { '/api': api } },
  // Phaser alone is ~1.2 MB minified, so the default 500 kB warning is just noise.
  build: { chunkSizeWarningLimit: 2500 },
}));
