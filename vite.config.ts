import { defineConfig } from 'vite';

export default defineConfig({
  server: { host: '127.0.0.1', strictPort: true, port: 5173 },
  preview: { host: '127.0.0.1', strictPort: true, port: 4173 },
  build: {
    rollupOptions: { output: { manualChunks: id => id.includes('/node_modules/three/') ? 'three' : undefined } },
  },
});
