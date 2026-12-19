import { defineConfig } from '@playwright/test'

const origin = process.env.TEST_ORIGIN ?? 'http://127.0.0.1:3100'
const prefix = (process.env.TEST_BASE ?? '/queue').replace(/\/$/, '')

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 12_000 },
  reporter: 'list',
  use: {
    baseURL: origin + prefix + '/',
    // Use the full Chromium browser (new headless mode) for TLS/WSS acceptance.
    // The pinned ephemeral certificate remains scoped to the test process.
    channel: process.env.TEST_TLS_SPKI ? 'chromium' : undefined,
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH,
      args: process.env.TEST_TLS_SPKI ? ['--ignore-certificate-errors-spki-list=' + process.env.TEST_TLS_SPKI] : [],
    },
    ignoreHTTPSErrors: process.env.TEST_ALLOW_SELF_SIGNED === 'true',
    trace: 'off',
  },
})
