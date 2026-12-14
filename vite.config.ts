/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// base: './' — все пути в сборке относительные, поэтому dist/ можно
// положить в любую подпапку (например, GitHub Pages: /<repo>/).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
