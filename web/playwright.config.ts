import { defineConfig } from '@playwright/test'

// Runs against the synthetic fixture server: APP_MODE=fixture uvicorn app.main:app --port 8001
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: 1,
  workers: 2,
  use: { baseURL: process.env.LISTED_URL ?? 'http://127.0.0.1:8001' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 } } },
  ],
})
