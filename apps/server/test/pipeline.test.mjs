import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { buildProjectModel, scanProject } from '../src/core/project-indexer.mjs'
import { ProjectStore } from '../src/storage/project-store.mjs'

test('indexes source, excludes secrets, and persists retrievable graph context', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'codelearn-rag-'))
  await mkdir(path.join(root, 'src'), { recursive: true })
  await writeFile(path.join(root, '.env'), 'API_SECRET=must-not-be-indexed')
  await writeFile(path.join(root, 'src', 'utils.ts'), 'export function greet(name: string) { return `Hello ${name}` }\n')
  await writeFile(path.join(root, 'src', 'main.ts'), "import { greet } from './utils'\nexport function run() { return greet('Ada') }\n")

  const scan = await scanProject(root)
  assert.deepEqual(scan.files.map((file) => file.path), ['src/main.ts', 'src/utils.ts'])

  const model = buildProjectModel(scan.files)
  assert.equal(model.fileEdges.length, 1)
  assert.equal(model.fileEdges[0].targetPath, 'src/utils.ts')
  assert.ok(model.symbolEdges.some((edge) => edge.relation === 'calls'))

  const store = await new ProjectStore(root).open()
  t.after(async () => {
    store.close()
    await rm(root, { recursive: true, force: true })
  })
  await store.replaceIndex(model)
  const graph = store.fileGraph()
  assert.equal(graph.nodes.length, 2)
  assert.equal(graph.edges.length, 1)

  const context = store.retrieve('Where is greet called?', { budget: 500 })
  assert.ok(context.sections.length > 0)
  assert.ok(context.sources.some((source) => source.file === 'src/main.ts' || source.file === 'src/utils.ts'))
  assert.equal(context.retrieval.strategy, 'FTS5 + path/symbol boosts + 1-hop graph expansion')

  const fileContext = store.retrieve('Explain the utils.ts implementation', { budget: 500 })
  assert.equal(fileContext.sources[0].file, 'src/utils.ts')
  assert.match(fileContext.sections[0].reason, /file-name|symbol/i)

  const symbolContext = store.retrieve('What does greet do?', { budget: 500 })
  assert.equal(symbolContext.sources[0].file, 'src/utils.ts')
  assert.match(symbolContext.sections[0].reason, /Exact symbol match/)
})

test('links uniquely named files referenced by type name', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'codelearn-references-'))
  t.after(async () => {
    await rm(root, { recursive: true, force: true })
  })

  await writeFile(path.join(root, 'User.swift'), 'struct User { let name: String }\n')
  await writeFile(path.join(root, 'Dashboard.swift'), 'struct Dashboard { let currentUser: User }\n')

  const scan = await scanProject(root)
  assert.ok(scan.files.every((file) => file.language === 'Swift'))

  const model = buildProjectModel(scan.files)
  assert.ok(model.fileEdges.some((edge) =>
    edge.sourcePath === 'Dashboard.swift'
    && edge.targetPath === 'User.swift'
    && edge.relation === 'references'
  ))
})

test('honors scoped ignore globs and keeps local exclusions independent of Git negations', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sageweave-ignores-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(path.join(root, 'src', 'nested'), { recursive: true })
  const files = {
    '.gitignore': 'src/**/*.tmp.ts\n',
    '.aillocalignore': '/src/nested/hidden.ts\n',
    'src/.gitignore': '/root-only.ts\n!nested/keep.tmp.ts\n!nested/hidden.ts\n',
    'src/nested/.gitignore': '*.private.ts\n',
    'src/root-only.ts': 'root-scoped ignore',
    'src/nested/root-only.ts': 'different directory',
    'src/nested/clean.ts': 'visible source',
    'src/nested/hidden.ts': 'local exclusion',
    'src/nested/hide.private.ts': 'nested exclusion',
    'src/nested/ignore.tmp.ts': 'global glob',
    'src/nested/keep.tmp.ts': 'nested exception',
  }
  for (const [name, content] of Object.entries(files)) await writeFile(path.join(root, name), content)
  const scan = await scanProject(root)
  assert.deepEqual(scan.files.map(file => file.path).filter(name => name.endsWith('.ts')), [
    'src/nested/clean.ts', 'src/nested/keep.tmp.ts', 'src/nested/root-only.ts',
  ])
})

test('persists generated explanations, reuses exact cache entries, and retrieves them as vector knowledge', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'codelearn-generations-'))
  await mkdir(path.join(root, 'src'), { recursive: true })
  await writeFile(path.join(root, 'src', 'auth.ts'), 'export function verifyToken(token: string) { return token.length > 10 }\n')
  const scan = await scanProject(root)
  const store = await new ProjectStore(root).open()
  t.after(async () => {
    store.close()
    await rm(root, { recursive: true, force: true })
  })
  await store.replaceIndex(buildProjectModel(scan.files))

  const bundle = store.retrieve('How does token verification work?', { targetPath: 'src/auth.ts' })
  const contextHash = store.contextFingerprint(bundle)
  const id = store.cacheKey({
    intent: 'explain', target: 'src/auth.ts', question: 'How does token verification work?',
    contextHash, model: 'ollama:qwen-test', audienceLevel: 'junior',
  })
  await store.saveGeneration({
    id, intent: 'explain', target: 'src/auth.ts', question: 'How does token verification work?',
    contextHash, model: 'qwen-test', provider: 'ollama', audienceLevel: 'junior',
    content: 'The verifyToken function checks whether a token is longer than ten characters.',
    tokens: { input: 100, output: 18 }, durationMs: 25, assetType: 'explain',
    title: 'Token verification',
  })

  const cached = await store.findCachedGeneration(id)
  assert.equal(cached.content, 'The verifyToken function checks whether a token is longer than ten characters.')
  assert.equal(cached.accessCount, 1)

  const related = store.retrieveGeneratedKnowledge('Explain how authentication tokens are verified')
  assert.equal(related[0].id, id)
  const enriched = store.withGeneratedKnowledge(bundle, 'Explain authentication token verification')
  assert.ok(enriched.sections.some((section) => section.kind === 'generation' && section.generationId === id))

  await store.recordActivity({
    assetType: 'explain', action: 'cache_hit', generationId: id,
    query: 'How does token verification work?', resultPreview: cached.content,
    model: cached.model, provider: cached.provider, tokens: { input: 100, output: 18 },
  })
  assert.equal(store.listHistory().length, 1)
  assert.equal(store.listHistory()[0].generationId, id)
  assert.equal(store.listHistory()[0].logCategory, 'tracking')

  await store.recordActivity({
    assetType: 'tracking', action: 'wall_time', query: 'AFK wall time',
    resultPreview: 'Inactive for one minute.', model: 'activity-tracker', provider: 'local',
    durationMs: 60_000, metadata: { afkThresholdMs: 300_000 },
  })
  const wallTime = store.listHistory().find((entry) => entry.action === 'wall_time')
  assert.equal(wallTime.durationMs, 60_000)
  assert.equal(wallTime.assetType, 'tracking')

  await writeFile(path.join(root, '.aillocalignore'), '/src/auth.ts\n')
  await store.replaceIndex(buildProjectModel((await scanProject(root)).files))
  assert.equal(await store.findCachedGeneration(id), null)
  assert.deepEqual(store.retrieveGeneratedKnowledge('authentication token verification'), [])
  assert.equal(store.getGeneration(id).id, id)
  assert.ok(store.listHistory().some(entry => entry.generationId === id))
})
