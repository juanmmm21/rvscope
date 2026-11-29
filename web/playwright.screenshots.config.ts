import { defineConfig, devices } from '@playwright/test';

// Capturas del README sacadas de la web compilada, igual que los flujos de e2e. Van aparte para
// que `npm run e2e` no reescriba las imágenes de docs/ en cada pasada.
export default defineConfig({
  testDir: 'screenshots',
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4174',
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  },
  webServer: {
    command: 'npx vite build && npx vite preview --port 4174 --strictPort',
    url: 'http://localhost:4174',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
