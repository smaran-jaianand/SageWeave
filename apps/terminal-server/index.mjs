/**
 * AI Code Learner — Terminal Server
 * ══════════════════════════════════════════════════════════════════════════════
 * WebSocket server on ws://localhost:8766
 * Each connection spawns your default local shell (PowerShell on Windows,
 * bash/zsh on Unix). The browser connects to the shell's standard streams.
 *
 * Usage:
 *   pnpm --filter terminal-server start
 *
 * Protocol (JSON over WebSocket):
 *   Client → Server:  { type: 'input',  data: string }
 *   Server → Client:  { type: 'output', data: string }
 * ══════════════════════════════════════════════════════════════════════════════
 */

import { WebSocketServer } from 'ws'
import { spawn } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const PORT = Number(process.env.SAGEWEAVE_TERMINAL_PORT || 8766)
const HOST = '127.0.0.1'

// ─── Shell selection ──────────────────────────────────────────────────────────
function getShell(workspacePath) {
  const cwd = workspacePath && path.isAbsolute(workspacePath) && statSync(workspacePath, { throwIfNoEntry: false })?.isDirectory()
    ? workspacePath
    : os.homedir()
  if (process.platform === 'win32') {
    const pwshPath = process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'PowerShell', '7', 'pwsh.exe')
    return {
      cmd: pwshPath && existsSync(pwshPath) ? pwshPath : 'powershell.exe',
      args: ['-NoLogo', '-NoProfile', '-NoExit', '-Command', '-'],
      cwd,
    }
  }
  return {
    cmd:  process.env.SHELL ?? '/bin/bash',
    args: ['--login'],
    cwd,
  }
}

// ─── Start server ─────────────────────────────────────────────────────────────
const wss = new WebSocketServer({
  port: PORT,
  host: HOST,
  verifyClient: ({ origin }) => {
    // Allow same-origin and localhost origins
    if (!origin) return true
    try {
      const url = new URL(origin)
      return url.hostname === 'localhost' || url.hostname === '127.0.0.1'
    } catch {
      return false
    }
  },
})

console.log(`\x1b[32m✓ Terminal server running on ws://${HOST}:${PORT}\x1b[0m`)
console.log(`  Waiting for browser connections…`)

let connectionCount = 0

wss.on('connection', (ws, request) => {
  connectionCount++
  const id = connectionCount
  console.log(`\x1b[36m→ Client #${id} connected\x1b[0m`)

  // Spawn shell
  let shell
  try {
    const workspacePath = new URL(request.url, `http://${HOST}`).searchParams.get('cwd')
    const { cmd, args, cwd } = getShell(workspacePath)
    shell = spawn(cmd, args, {
      cwd,
      env: {
        ...process.env,
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor',
        FORCE_COLOR: '1',
      },
      windowsHide: true,
    })
  } catch (err) {
    const msg = `\r\n\x1b[31mFailed to spawn shell: ${err.message}\x1b[0m\r\n`
    ws.send(JSON.stringify({ type: 'output', data: msg }))
    ws.close()
    return
  }

  const send = (data) => {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type: 'output', data }))
    }
  }

  shell.stdout.on('data', (chunk) => send(chunk.toString('utf8')))
  shell.stderr.on('data', (chunk) => send(chunk.toString('utf8')))

  shell.on('exit', (code, signal) => {
    send(`\r\n\x1b[33m[Process exited: code=${code ?? '—'} signal=${signal ?? '—'}]\x1b[0m\r\n`)
    if (ws.readyState === ws.OPEN) ws.close()
    console.log(`  Shell #${id} exited (code=${code})`)
  })

  shell.on('error', (err) => {
    send(`\r\n\x1b[31m[Shell error: ${err.message}]\x1b[0m\r\n`)
    ws.close()
  })
  shell.stdin.on('error', () => ws.close())

  // Messages from browser
  ws.on('message', (raw) => {
    let msg
    try { msg = JSON.parse(raw.toString()) } catch { return }

    if (msg?.type === 'input' && typeof msg.data === 'string' && shell.stdin.writable) {
      // xterm sends CR for Enter. A piped shell reads LF-terminated lines.
      shell.stdin.write(msg.data.replace(/\r\n?/g, '\n'))
    }
  })

  ws.on('close', () => {
    console.log(`\x1b[33m← Client #${id} disconnected\x1b[0m`)
    try { shell.kill() } catch { /* already dead */ }
  })

  ws.on('error', (err) => {
    console.error(`  WS error (client #${id}): ${err.message}`)
  })
})

wss.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\x1b[31m✗ Port ${PORT} already in use. Stop the other process first.\x1b[0m`)
  } else {
    console.error(`\x1b[31m✗ Server error: ${err.message}\x1b[0m`)
  }
  process.exit(1)
})

// Graceful shutdown
process.on('SIGINT',  () => { wss.close(); process.exit(0) })
process.on('SIGTERM', () => { wss.close(); process.exit(0) })
