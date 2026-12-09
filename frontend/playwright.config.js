import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const testDatabaseUrl = process.env.TEST_DATABASE_URL

if (!testDatabaseUrl) {
  throw new Error('Set TEST_DATABASE_URL to a dedicated disposable PostgreSQL test database.')
}

if (process.env.DATABASE_URL && process.env.DATABASE_URL !== testDatabaseUrl) {
  throw new Error('DATABASE_URL must match TEST_DATABASE_URL before running browser tests.')
}

process.env.DATABASE_URL = testDatabaseUrl
process.env.NODE_ENV = 'test'
process.env.PORT = '3000'
process.env.FRONTEND_ORIGIN = 'http://127.0.0.1:5173'
process.env.SESSION_SECRET = randomBytes(32).toString('hex')

const backendDirectory = fileURLToPath(new URL('../backend/', import.meta.url))

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  timeout: 240_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: 'http://127.0.0.1:5173',
    browserName: 'chromium',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'npm run start',
      cwd: backendDirectory,
      url: 'http://127.0.0.1:3000/api/health',
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: 'npm run dev -- --host 127.0.0.1',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
})
