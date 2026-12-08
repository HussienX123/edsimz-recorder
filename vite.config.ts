import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5179,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('node_modules/mediabunny') ||
            id.includes('node_modules/mp4-muxer') ||
            id.includes('node_modules/webm-muxer')
          ) {
            return 'export-codecs';
          }
          return undefined;
        },
      },
    },
  },
});
