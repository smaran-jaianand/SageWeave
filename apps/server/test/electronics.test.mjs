import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { discoverElectronics, loadElectronicsProject, recordTelemetry, listTelemetry } from '../src/core/electronics.mjs'

test('discovers a real circuit, traces pins and source suggestions, and rejects traversal', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sageweave-electronics-'))
  try {
    const circuit = path.join(root, 'device')
    await fs.mkdir(circuit)
    await fs.writeFile(path.join(circuit, 'diagram.json'), JSON.stringify({
      version: 1,
      parts: [{ id: 'esp32', type: 'wokwi-esp32-devkit-v1' }, { id: 'sensor1', type: 'wokwi-bme280' }],
      connections: [['esp32:21', 'sensor1:SDA', 'green', []], ['esp32:22', 'sensor1:SCL', 'blue', []]],
    }))
    await fs.writeFile(path.join(circuit, 'wokwi.toml'), '[wokwi]\nversion = 1\nfirmware = "build/firmware.bin"\n')
    await fs.writeFile(path.join(circuit, 'sketch.ino'), 'void setup() {\n  sensor1.begin();\n}\n')
    const projects = await discoverElectronics(root)
    assert.equal(projects.length, 1)
    assert.equal(projects[0].path, 'device')
    const detail = await loadElectronicsProject(root, 'device')
    assert.equal(detail.components.find(item => item.id === 'sensor1').protocol, 'I²C')
    assert.equal(detail.components.find(item => item.id === 'sensor1').suggestions[0].file, 'sketch.ino')
    assert.equal(detail.connections.length, 2)
    assert.equal(listTelemetry(root, 'device').length, 0)
    recordTelemetry(root, 'device', { sourceId: 'sensor1', signal: 'temperature', value: 25.5, unit: '°C' })
    assert.equal(listTelemetry(root, 'device')[0].mode, 'ingested')
    await assert.rejects(loadElectronicsProject(root, '..'), /outside the selected folder/)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})
