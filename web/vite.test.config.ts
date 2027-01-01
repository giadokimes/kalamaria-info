import { defineConfig } from 'vite';

// IIFE bundle for the jsdom smoke test (jsdom cannot execute ES modules).
export default defineConfig({
  publicDir: false,
  build: {
    outDir: '../.test',
    emptyOutDir: true,
    target: 'es2020',
    cssCodeSplit: false,
    lib: { entry: 'src/main.ts', formats: ['iife'], name: 'KAApp', fileName: () => 'app.iife.js' },
    rollupOptions: { output: { assetFileNames: 'style.css' } }
  }
});
