import { defineConfig } from 'vite';
import {localSyncPlugin} from './scripts/local-sync-server';
import {collectionsPlugin} from './scripts/collections-server';

export default defineConfig({
  plugins:[collectionsPlugin(),localSyncPlugin()],
  server: { host: '127.0.0.1', strictPort: true, port: 5173,watch:{ignored:['**/data/local/**','**/assets/local/**','**/artifacts/local/**']} },
  preview: { host: '127.0.0.1', strictPort: true, port: 4173 },
  build: {
    rollupOptions: { output: { manualChunks: id => id.includes('/node_modules/three/') ? 'three' : undefined } },
  },
});
