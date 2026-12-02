import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    // Absolute: a relative path resolved against a parent folder's project when this repo sits inside one
    setupFiles: path.resolve(__dirname, 'src/__tests__/setup.ts'),
    // infra/lambda/*.test.mjs use node:test; they run with `npm run test:lambda`
    include: ['src/**/*.test.{ts,tsx}'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});