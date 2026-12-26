import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from '@playwright/test'

const web = 'http://127.0.0.1:15174'
const api = 'http://127.0.0.1:18765'
const terminalPort = 18766

export default defineConfig({
  testDir: 'test/browser',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  workers: 2,
  use: {
    baseURL: web,
    browserName: 'chromium',
    viewport: { width: 1500, height: 960 },
    reducedMotion: 'reduce',
    launchOptions: { executablePath: process.env.SAGEWEAVE_E2E_CHROMIUM },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node apps/server/src/index.mjs',
      url: api + '/health',
      env: {
        CODELEARN_PORT: '18765',
        LOG_LEVEL: 'warn',
        SAGEWEAVE_DATA_DIR: mkdtempSync(join(tmpdir(), 'sageweave-browser-study-')),
      },
      timeout: 60_000,
    },
    {
      command: 'node apps/terminal-server/index.mjs',
      port: terminalPort,
      env: { SAGEWEAVE_TERMINAL_PORT: String(terminalPort) },
      timeout: 20_000,
    },
    {
      command: 'pnpm --filter web exec vite --host 127.0.0.1 --port 15174 --strictPort --open false',
      url: web,
      env: { VITE_SAGEWEAVE_API_URL: api, VITE_TERMINAL_WS_URL: 'ws://127.0.0.1:' + terminalPort },
      timeout: 60_000,
    },
  ],
})
