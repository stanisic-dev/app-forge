import { defineConfig } from 'vite';

// Relative base so the build works on GitHub Pages under /app-forge/ and from any folder.
export default defineConfig({
  base: './',
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 900 },
  server: { port: 5173 },
  preview: { port: 4173 },
});
