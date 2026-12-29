import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: process.env.TRACEOPS_URL || 'http://127.0.0.1:8079',
    channel: process.env.CHROME_CHANNEL || 'chromium',
    viewport: { width: 1440, height: 945 },
  },
})
