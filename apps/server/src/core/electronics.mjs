import path from 'node:path'
import os from 'node:os'
import { promises as fs } from 'node:fs'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'

const SKIP = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.venv', 'vendor'])
const sessions = new Map()
const telemetry = new Map()

async function within(rootPath, relative = '.') {
  const root = await fs.realpath(rootPath)
  const candidate = await fs.realpath(path.resolve(root, relative))
  if (candidate !== root && !candidate.startsWith(root + path.sep)) throw new Error('Project path is outside the selected folder')
  return { root, directory: candidate }
}

export async function discoverElectronics(rootPath) {
  const { root } = await within(rootPath)
  const found = []
  const queue = [{ directory: root, depth: 0 }]
  let visited = 0
  while (queue.length && visited++ < 2500) {
    const { directory, depth } = queue.shift()
    const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => [])
    const hasDiagram = entries.some(entry => entry.isFile() && entry.name === 'diagram.json')
    const hasConfig = entries.some(entry => entry.isFile() && entry.name === 'wokwi.toml')
    if (hasDiagram || hasConfig) {
      found.push({ path: path.relative(root, directory).replaceAll(path.sep, '/') || '.', name: path.basename(directory), hasDiagram, hasConfig })
    }
    if (depth < 5) for (const entry of entries) {
      if (entry.isDirectory() && !SKIP.has(entry.name)) queue.push({ directory: path.join(directory, entry.name), depth: depth + 1 })
    }
  }
  return found
}

function protocolFor(part, connections) {
  const pins = connections.filter(connection => connection.from.startsWith(part.id + ':') || connection.to.startsWith(part.id + ':'))
    .flatMap(connection => [connection.from, connection.to]).map(pin => pin.split(':').at(-1).toUpperCase())
  const type = part.type.toLowerCase()
  if (pins.some(pin => /^(SDA|SCL)$/.test(pin))) return 'I²C'
  if (pins.some(pin => /^(MOSI|MISO|SCK|SCLK|SS|CS)$/.test(pin))) return 'SPI'
  if (pins.some(pin => /^(TX|RX|TX0|RX0)$/.test(pin))) return 'UART'
  if (type.includes('analog') || pins.some(pin => /^A\d+$/.test(pin))) return 'ADC'
  return pins.length ? 'GPIO' : null
}

export async function loadElectronicsProject(rootPath, projectPath) {
  const { root, directory } = await within(rootPath, projectPath)
  const diagramPath = path.join(directory, 'diagram.json')
  const configPath = path.join(directory, 'wokwi.toml')
  const rawDiagram = await fs.readFile(diagramPath, 'utf8').catch(() => null)
  const config = await fs.readFile(configPath, 'utf8').catch(() => null)
  if (!rawDiagram && !config) throw new Error('No Wokwi project files found')
  if (rawDiagram && rawDiagram.length > 2_000_000) throw new Error('Circuit diagram is too large')
  const parsed = rawDiagram ? JSON.parse(rawDiagram) : {}
  const parts = Array.isArray(parsed.parts) ? parsed.parts.filter(part => typeof part.id === 'string' && typeof part.type === 'string').slice(0, 400).map(part => ({ id: part.id, type: part.type, attrs: part.attrs ?? {} })) : []
  const connections = Array.isArray(parsed.connections) ? parsed.connections.slice(0, 1200).filter(item => Array.isArray(item) && typeof item[0] === 'string' && typeof item[1] === 'string').map(item => ({ from: item[0], to: item[1], color: typeof item[2] === 'string' ? item[2] : null })) : []
  const firmware = config?.match(/^\s*firmware\s*=\s*['"]([^'"]+)['"]/m)?.[1] ?? null
  const vcdFile = config?.match(/^\s*vcdFile\s*=\s*['"]([^'"]+)['"]/m)?.[1] ?? 'wokwi.vcd'
  const files = (await fs.readdir(directory, { withFileTypes: true })).filter(item => item.isFile() && /\.(ino|cpp|c|h|hpp|py|rs|js|ts)$/.test(item.name)).slice(0, 40)
  const source = await Promise.all(files.map(async file => ({ path: file.name, text: (await fs.readFile(path.join(directory, file.name), 'utf8')).slice(0, 300_000) })))
  const components = parts.map(part => {
    const protocol = protocolFor(part, connections)
    const terms = [part.id, part.type.replace(/^wokwi-/, '').replace(/[-_]/g, '')].filter(term => term.length >= 3)
    const suggestions = source.flatMap(file => file.text.split('\n').flatMap((line, index) => {
      const normalized = line.toLowerCase().replace(/[-_]/g, '')
      return terms.some(term => normalized.includes(term.toLowerCase().replace(/[-_]/g, ''))) ? [{ file: file.path, line: index + 1, evidence: line.trim().slice(0, 150), confirmed: false }] : []
    })).slice(0, 8)
    return { ...part, protocol, suggestions }
  })
  return { path: path.relative(root, directory).replaceAll(path.sep, '/') || '.', name: path.basename(directory), hasDiagram: !!rawDiagram, hasConfig: !!config, firmware, components, connections, vcdFile, sourceFiles: source.map(file => file.path) }
}

function sessionKey(rootPath, projectPath) { return path.resolve(rootPath, projectPath) }

export function simulationStatus(rootPath, projectPath) {
  const session = sessions.get(sessionKey(rootPath, projectPath))
  return session ? { state: session.state, startedAt: session.startedAt, serial: session.serial.slice(-30000), error: session.error, exitCode: session.exitCode, mode: 'simulation' } : { state: 'stopped', startedAt: null, serial: '', error: null, exitCode: null, mode: 'simulation' }
}

export async function startSimulation(rootPath, projectPath) {
  const { directory } = await within(rootPath, projectPath)
  await fs.access(path.join(directory, 'wokwi.toml'))
  await fs.access(path.join(directory, 'diagram.json'))
  const key = sessionKey(rootPath, projectPath)
  if (sessions.get(key)?.state === 'running') return simulationStatus(rootPath, projectPath)
  const vcdPath = path.join(os.tmpdir(), `sageweave-${randomUUID()}.vcd`)
  const child = spawn('wokwi-cli', ['.', '--timeout', '3600000', '--vcd-file', vcdPath], { cwd: directory, shell: false, windowsHide: true, env: process.env })
  const session = { child, state: 'running', startedAt: Date.now(), serial: '', error: null, exitCode: null, vcdPath }
  sessions.set(key, session)
  const collect = chunk => { session.serial = (session.serial + chunk.toString('utf8')).slice(-30000) }
  child.stdout.on('data', collect)
  child.stderr.on('data', collect)
  child.on('error', error => { session.error = error.message; session.state = 'failed' })
  child.on('close', code => { session.exitCode = code; session.state = session.state === 'stopping' || code === 0 || code === 42 ? 'stopped' : 'failed' })
  return simulationStatus(rootPath, projectPath)
}

export function stopSimulation(rootPath, projectPath) {
  const session = sessions.get(sessionKey(rootPath, projectPath))
  if (session?.state === 'running') { session.state = 'stopping'; session.child.kill() }
  return simulationStatus(rootPath, projectPath)
}

export async function simulationVcd(rootPath, projectPath) {
  const file = sessions.get(sessionKey(rootPath, projectPath))?.vcdPath
  return file ? fs.readFile(file, 'utf8').catch(() => null) : null
}

export function recordTelemetry(rootPath, projectPath, reading) {
  if (!reading || typeof reading.sourceId !== 'string' || typeof reading.signal !== 'string' || !['string', 'number', 'boolean'].includes(typeof reading.value)) throw new Error('A sourceId, signal, and scalar value are required')
  const key = sessionKey(rootPath, projectPath)
  const item = { sourceId: reading.sourceId.slice(0, 100), signal: reading.signal.slice(0, 100), value: reading.value, unit: typeof reading.unit === 'string' ? reading.unit.slice(0, 30) : null, timestamp: Date.now(), mode: 'ingested', quality: 'unverified source' }
  const existing = telemetry.get(key) ?? []
  telemetry.set(key, [...existing, item].slice(-500))
  return item
}

export function listTelemetry(rootPath, projectPath) { return telemetry.get(sessionKey(rootPath, projectPath)) ?? [] }

export function stopAllSimulations() {
  for (const session of sessions.values()) if (session.state === 'running') session.child.kill()
}
