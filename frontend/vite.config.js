import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

const BACKEND = 'http://localhost:3000';

// In dev, serve meet.html for /meet/<code>, like the backend does in production.
const meetRoute = {
  name: 'vidora-meet-route',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (/^\/meet\/[^/.]+\/?(\?.*)?$/.test(req.url)) req.url = '/meet.html';
      next();
    });
  },
};

export default defineConfig({
  plugins: [react(), meetRoute],
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        meet: resolve(import.meta.dirname, 'meet.html'),
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': BACKEND,
      '/healthz': BACKEND,
      '/ws': { target: BACKEND, ws: true },
    },
  },
});
