import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { promises as fs } from 'node:fs'
import { runAnalysisReport } from '../src/core/analysis-report.mjs'
import { buildProjectModel, scanProject } from '../src/core/project-indexer.mjs'
import { ProjectStore } from '../src/storage/project-store.mjs'

test('reports reuse exact work, respect folder scope, and validate citations', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sageweave-report-'))
  const store = new ProjectStore(root)
  try {
    await fs.mkdir(path.join(root, 'src'))
    await fs.writeFile(path.join(root, 'src', 'main.ts'), 'import { helper } from "./helper";\nexport const result = helper()\n')
    await fs.writeFile(path.join(root, 'src', 'helper.ts'), 'export function helper() { return 42 }\n')
    await fs.writeFile(path.join(root, 'outside.ts'), 'export const helper = "OUTSIDE_SCOPE"\n')
    await store.open()
    const index = async () => store.replaceIndex(buildProjectModel((await scanProject(root)).files))
    await index()
    const options = { type: 'architecture', prompt: 'How does helper work?', targetPath: 'src', provider: { id: 'ollama', model: 'mock' }, verbosity: 'guided' }
    let calls = 0
    const generate = async ({ system, messages }) => {
      calls += 1
      const { evidence } = JSON.parse(messages[0].content)
      assert.ok(evidence.length >= 2)
      assert.ok(evidence.every(item => item.file.startsWith('src/')))
      if (calls === 1) assert.match(system, /reader new to this codebase/)
      const finding = { title: 'Main delegates to helper', priority: 'High', status: 'observed', action: 'Open both files', detail: 'The main module calls the helper function.' }
      return {
        model: 'mock', provider: 'ollama', tokens: { input: 100, output: 100 },
        content: JSON.stringify({ findings: [{ ...finding, evidence: [evidence[0].id] }, { ...finding, title: 'Invalid claim', evidence: ['S999'] }] }),
      }
    }

    const first = await runAnalysisReport(store, options, generate)
    assert.match(first.analysis.content, /\| Priority \| Finding \| Evidence \| Next action \|/)
    assert.match(first.analysis.content, /\]\(\.\/src\/.+#L\d/)
    assert.match(first.analysis.content, /flowchart LR/)
    assert.match(first.analysis.content, /The main module calls the helper function/)
    assert.doesNotMatch(first.analysis.content, /Invalid claim|S999|OUTSIDE_SCOPE/)
    assert.equal(store.listAnalyses()[0].verbosity, 'guided')

    const cached = await runAnalysisReport(store, options, generate)
    assert.equal(cached.cache.hit, true)
    assert.equal(calls, 1)
    const concise = await runAnalysisReport(store, { ...options, verbosity: 'concise' }, generate)
    assert.equal(concise.analysis.verbosity, 'concise')
    assert.doesNotMatch(concise.analysis.content, /The main module calls the helper function/)
    assert.notEqual(concise.analysis.id, first.analysis.id)

    await fs.writeFile(path.join(root, 'src', 'helper.ts'), 'export function helper() { return 43 }\n')
    await index()
    const refreshed = await runAnalysisReport(store, options, generate)
    assert.equal(refreshed.cache.hit, false)
    assert.notEqual(refreshed.analysis.id, first.analysis.id)
    assert.equal(calls, 3)

    const local = await runAnalysisReport(store, { ...options, provider: null }, generate)
    assert.match(local.analysis.content, /Local evidence report/)
    assert.equal(calls, 3)
    await assert.rejects(runAnalysisReport(store, { ...options, targetPath: 'missing' }, generate), /not found/)
  } finally {
    store.close()
    await fs.rm(root, { recursive: true, force: true })
  }
})

test('an onboarding request gets repository entry points and setup evidence even when a UI component dominates the query', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sageweave-onboarding-'))
  const store = new ProjectStore(root)
  try {
    const component = path.join(root, 'src', 'components', 'tasks', 'coding')
    await fs.mkdir(component, { recursive: true })
    await fs.writeFile(path.join(component, 'DocBrowser.tsx'), 'export const DocBrowser = () => "onboarding documentation";\n')
    await fs.writeFile(path.join(root, 'README.md'), '# Sample app\n\nA tool for reading repository files.\n\n' + 'Overview text. '.repeat(100) + '\n\n## Setup\nRun npm start to launch the sample.\n')
    await fs.writeFile(path.join(root, 'package.json'), '{"scripts":{"start":"node src/main.js"}}')
    await fs.writeFile(path.join(root, 'src', 'main.js'), 'export function start() { return "started" }\n')
    await store.open()
    await store.replaceIndex(buildProjectModel((await scanProject(root)).files))
    const options = { type: 'onboarding', verbosity: 'guided', prompt: 'Add a complete explanatory doc for onboarding to the analysis after looking at DocBrowser.', provider: { id: 'ollama', model: 'mock' } }
    const guide = await runAnalysisReport(store, options, async ({ messages }) => {
      const { evidence } = JSON.parse(messages[0].content)
      const setup = evidence.find(item => item.role === 'Setup')
      assert.match(setup.text, /npm start/)
      assert.ok(evidence.some(item => item.file === 'src/main.js'))
      assert.ok(evidence.some(item => item.file === 'package.json'))
      return {
        provider: 'ollama', model: 'mock', tokens: {},
        content: JSON.stringify({ findings: [{ title: 'Setup and first run', detail: 'Start the sample with npm start.', priority: 'Context', status: 'observed', evidence: [setup.id] }] }),
      }
    })
    assert.equal(guide.analysis.analysisType, 'onboarding')
    assert.equal(guide.analysis.target, null)
    assert.match(guide.analysis.content, /## Suggested reading order/)
    assert.match(guide.analysis.content, /## Onboarding walkthrough/)
    assert.match(guide.analysis.content, /Start the sample with npm start/)
    assert.match(guide.analysis.content, /\.\/README\.md#L7-L8/)
  } finally {
    store.close()
    await fs.rm(root, { recursive: true, force: true })
  }
})
