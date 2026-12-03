import { defineConfig } from 'vite';
import {localSyncPlugin} from './scripts/local-sync-server';

export default defineConfig({
  plugins:[localSyncPlugin()],
  server: { host: '127.0.0.1', strictPort: true, port: 5173,watch:{ignored:['**/data/local/**','**/artifacts/local/**']} },
  preview: { host: '127.0.0.1', strictPort: true, port: 4173 },
  build: {
    rollupOptions: { output: { manualChunks: id => id.includes('/node_modules/three/') ? 'three' : undefined } },
  },
});
