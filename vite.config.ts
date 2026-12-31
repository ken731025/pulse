import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: false,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('react') || id.includes('lucide-react')) {
              return 'vendor-react';
            }
            return 'vendor';
          }
          if (
            id.includes('/src/audio/CrankyRealCharts') ||
            id.includes('/src/audio/CroatianRhapsodyChart') ||
            id.includes('/src/audio/FlowerDance') ||
            id.includes('/src/audio/J219Chart') ||
            id.includes('/src/audio/LyriaTracks') ||
            id.includes('/src/audio/OriginalSynthTracks') ||
            id.includes('/src/audio/SynthDemoTracks')
          ) {
            return 'charts-data';
          }
          if (
            id.includes('/src/engine/NoteArt') ||
            id.includes('/src/engine/HitArt') ||
            id.includes('/src/engine/LaneArt') ||
            id.includes('/src/engine/NoteSkins') ||
            id.includes('/src/engine/HitEffects') ||
            id.includes('/src/engine/LaneSkins')
          ) {
            return 'skins-art';
          }
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'node',
  },
});
