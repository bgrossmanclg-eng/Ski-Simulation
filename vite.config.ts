import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './', // relative links, so the built site works from any folder
  build: { chunkSizeWarningLimit: 900 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 20_000 },
});
