#!/usr/bin/env node

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const viteEntry = path.join(root, 'apps', 'web', 'node_modules', 'vite', 'bin', 'vite.js')
const children = new Map()
let stopping = false
let exitCode = 0

function resolveWorkspacePackage(name, workspace) {
  try {
    return require.resolve(name, { paths: [path.join(root, 'apps', workspace)] })
  } catch {
    console.error(`Missing ${workspace} dependencies. Run "pnpm install" at the repository root first.`)
    process.exit(1)
  }
}

const services = [
  {
    name: 'API',
    entry: path.join(root, 'apps', 'server', 'src', 'index.mjs'),
    ready: 'http://127.0.0.1:8765/health',
  },
  {
    name: 'Terminal',
    entry: path.join(root, 'apps', 'terminal-server', 'index.mjs'),
  },
  {
    name: 'Web',
    entry: viteEntry,
    cwd: path.join(root, 'apps', 'web'),
    args: ['--host', '127.0.0.1', '--strictPort'],
  },
]

if (services.some(({ entry }) => !existsSync(entry))) {
  console.error('SageWeave files or dependencies are missing. Run "pnpm install" at the repository root first.')
  process.exit(1)
}
resolveWorkspacePackage('fastify', 'server')
resolveWorkspacePackage('ws', 'terminal-server')

function stop(code = 0) {
  if (stopping) return
  stopping = true
  exitCode = code
  for (const child of children.values()) {
    if (child.exitCode === null && !child.killed) child.kill('SIGTERM')
  }
  if (children.size === 0) process.exit(exitCode)
  const timeout = setTimeout(() => process.exit(exitCode), 3000)
  timeout.unref()
}

function launch(service) {
  const child = spawn(process.execPath, [service.entry, ...(service.args ?? [])], {
    cwd: service.cwd ?? root,
    env: process.env,
    stdio: 'inherit',
    windowsHide: true,
  })
  children.set(service.name, child)
  child.once('error', (error) => {
    console.error(`${service.name} could not start: ${error.message}`)
    stop(1)
  })
  child.once('exit', (code, signal) => {
    children.delete(service.name)
    if (!stopping) {
      console.error(`${service.name} stopped unexpectedly (${signal ?? `exit ${code ?? 1}`}).`)
      stop(code || 1)
    } else if (children.size === 0) {
      process.exit(exitCode)
    }
  })
}

async function waitForApi() {
  // Cold starts can spend several seconds loading PDF/SQLite dependencies and
  // creating the local study database before Fastify begins listening.
  const deadline = Date.now() + 60000
  while (!stopping && Date.now() < deadline) {
    try {
      const response = await fetch(services[0].ready, { signal: AbortSignal.timeout(900) })
      if (response.ok) return true
    } catch {
      // The API has not finished initializing yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}

function isPortAvailable(port) {
  return new Promise((resolve) => {
    const server = createServer()
    server.once('error', () => resolve(false))
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)))
  })
}

process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

const ports = [8765, 8766, 5173]
const available = await Promise.all(ports.map(isPortAvailable))
const occupied = ports.filter((_, index) => !available[index])
if (occupied.length) {
  console.error(`Cannot start SageWeave: port ${occupied.join(', ')} ${occupied.length === 1 ? 'is' : 'are'} already in use.`)
  process.exit(1)
}

console.log('Starting SageWeave… (Ctrl+C stops all services)')
launch(services[0])
if (await waitForApi()) {
  launch(services[1])
  launch(services[2])
  console.log('SageWeave is starting at http://localhost:5173')
} else if (!stopping) {
  console.error('The local API did not become ready. Check the error above.')
  stop(1)
}
