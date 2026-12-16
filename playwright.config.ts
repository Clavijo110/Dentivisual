import { defineConfig, devices } from '@playwright/test';

const GL_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'];

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['json', { outputFile: 'evidence/e2e-results.json' }]],
  use: { baseURL: 'http://localhost:4173', trace: 'off', screenshot: 'off', locale: 'es-ES' },
  webServer: {
    command: 'npx vite build --mode e2e && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 180_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1440, height: 900 }, launchOptions: { args: GL_ARGS } },
    },
    {
      name: 'edge',
      use: { ...devices['Desktop Edge'], channel: 'msedge', viewport: { width: 1440, height: 900 }, launchOptions: { args: GL_ARGS } },
      grep: /@smoke/,
    },
    {
      name: 'firefox',
      use: {
        ...devices['Desktop Firefox'],
        viewport: { width: 1440, height: 900 },
        launchOptions: { firefoxUserPrefs: { 'webgl.force-enabled': true, 'webgl.disabled': false } },
      },
      grep: /@smoke/,
    },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } }, grep: /@smoke/ },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel: 'chrome', launchOptions: { args: GL_ARGS } }, grep: /@mobile/ },
    {
      name: 'tablet',
      use: { ...devices['iPad (gen 7)'], browserName: 'chromium', channel: 'chrome', launchOptions: { args: GL_ARGS } },
      grep: /@mobile/,
    },
  ],
});
