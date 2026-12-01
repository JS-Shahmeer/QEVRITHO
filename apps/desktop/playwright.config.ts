import { defineConfig } from '@playwright/test';

/** End-to-end tests that launch the built Electron app (run `pnpm build` first). */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { trace: 'off' },
});
