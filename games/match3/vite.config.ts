import { defineConfig } from 'vite';

// In development the game server runs separately (npm run dev:server, port 3000); the dev server passes
// its requests on. In production the game server serves the built game itself at /tarkib/ (Jaddeh is at
// /jaddeh/, and the site's home page at /), so no proxy is needed.
const api = process.env.API_PROXY || 'http://localhost:3000';

export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/tarkib/' : '/',
  // host: true lets you open the dev server from a phone on the same Wi-Fi.
  server: {
    host: true,
    port: Number(process.env.PORT) || 5180,
    proxy: { '/api': api, '/uploads': api },
  },
  build: { chunkSizeWarningLimit: 2500 },
}));
