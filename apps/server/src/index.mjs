import path from 'node:path'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import Fastify from 'fastify'
import multipart from '@fastify/multipart'
import { generateChat, listOllamaModels } from './core/chat-provider.mjs'
import { scanProject, buildProjectModel } from './core/project-indexer.mjs'
import { buildGroundedChat, compactOllamaChat, responseSources, retrievalOnlyAnswer } from './core/rag-chat.mjs'
import { ProjectStore } from './storage/project-store.mjs'
import { SelfLearningStore, selfLearningStoragePath } from './storage/self-learning-store.mjs'
import { extractStudyDocument, isSupportedStudyDocument } from './core/study-document-extractor.mjs'
import { pickNativeFolder } from './core/native-folder-picker.mjs'
import { runAnalysisReport } from './core/analysis-report.mjs'
import { discoverElectronics, loadElectronicsProject, simulationStatus, startSimulation, stopSimulation, simulationVcd, recordTelemetry, listTelemetry, stopAllSimulations } from './core/electronics.mjs'
import {
  inspectGitRepository,
  listGitCommits,
  getGitCommit,
  listGitRefs,
  getGitDiff,
  listGitFileHistory,
  getGitBlame,
} from './core/git-repository.mjs'

const HOST = process.env.CODELEARN_HOST ?? '127.0.0.1'
const PORT = Number(process.env.CODELEARN_PORT ?? 8765)
const stores = new Map()
const selfLearningStore = await new SelfLearningStore(selfLearningStoragePath()).open()

function isLocalOrigin(origin) {
  if (!origin) return true
  try {
    const { hostname } = new URL(origin)
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
  } catch {
    return false
  }
}

function requireRootPath(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('rootPath is required')
  if (!path.isAbsolute(value)) throw new Error('rootPath must be an absolute path')
  const resolved = path.resolve(value)
  return resolved
}

async function storeFor(rootPath) {
  const root = requireRootPath(rootPath)
  let store = stores.get(root)
  if (!store) {
    store = await new ProjectStore(root).open()
    stores.set(root, store)
  }
  return store
}

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, bodyLimit: 1024 * 1024 })
await app.register(multipart, { limits: { fileSize: 50 * 1024 * 1024, files: 1 } })

app.addHook('onRequest', async (request, reply) => {
  const origin = request.headers.origin
  if (!isLocalOrigin(origin)) return reply.code(403).send({ error: 'Only localhost origins may access this API.' })
  if (origin) {
    reply.header('Access-Control-Allow-Origin', origin)
    reply.header('Vary', 'Origin')
    reply.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
    reply.header('Access-Control-Allow-Headers', 'Content-Type')
  }
})

app.options('*', async (_request, reply) => reply.code(204).send())

app.get('/health', async () => ({ status: 'ok', service: 'codelearn-rag-server', version: '0.1.0' }))

app.get('/api/electronics/projects', async (request) => ({ projects: await discoverElectronics(requireRootPath(request.query?.rootPath)) }))
app.get('/api/electronics/project', async (request) => loadElectronicsProject(requireRootPath(request.query?.rootPath), request.query?.projectPath ?? '.'))
app.get('/api/electronics/simulation', async (request) => simulationStatus(requireRootPath(request.query?.rootPath), request.query?.projectPath ?? '.'))
app.post('/api/electronics/simulation/start', async (request) => startSimulation(requireRootPath(request.body?.rootPath), request.body?.projectPath ?? '.'))
app.post('/api/electronics/simulation/stop', async (request) => stopSimulation(requireRootPath(request.body?.rootPath), request.body?.projectPath ?? '.'))
app.get('/api/electronics/simulation/vcd', async (request, reply) => {
  const vcd = await simulationVcd(requireRootPath(request.query?.rootPath), request.query?.projectPath ?? '.')
  if (!vcd) return reply.code(404).send({ error: 'No logic analyzer capture is available' })
  return reply.type('text/plain; charset=utf-8').header('Content-Disposition', 'attachment; filename="sageweave-capture.vcd"').send(vcd)
})
app.get('/api/electronics/telemetry', async (request) => ({ readings: listTelemetry(requireRootPath(request.query?.rootPath), request.query?.projectPath ?? '.') }))
app.post('/api/electronics/telemetry', async (request, reply) => {
  const rootPath = requireRootPath(request.body?.rootPath)
  await loadElectronicsProject(rootPath, request.body?.projectPath ?? '.')
  return reply.code(201).send({ reading: recordTelemetry(rootPath, request.body?.projectPath ?? '.', request.body?.reading) })
})

app.post('/api/project/choose-folder', async () => {
  const selectedPath = await pickNativeFolder()
  return selectedPath
    ? { folder: { path: selectedPath, name: path.basename(selectedPath) } }
    : { folder: null }
})

app.post('/api/project/index', async (request, reply) => {
  const rootPath = requireRootPath(request.body?.rootPath)
  const startedAt = Date.now()
  const { root, files } = await scanProject(rootPath)
  const model = buildProjectModel(files)
  const store = await storeFor(root)
  const graphs = await store.replaceIndex(model)
  return reply.code(201).send({
    ...store.getStatus(),
    durationMs: Date.now() - startedAt,
    graph: { files: { nodes: graphs.files.nodes.length, edges: graphs.files.edges.length }, symbols: { nodes: graphs.symbols.nodes.length, edges: graphs.symbols.edges.length } },
  })
})

app.get('/api/project/status', async (request) => (await storeFor(request.query?.rootPath)).getStatus())

app.get('/api/files', async (request) => ({
  files: (await storeFor(request.query?.rootPath)).getFiles({ includeContent: request.query?.includeContent === 'true' }),
}))

app.get('/api/files/content', async (request, reply) => {
  const relativePath = request.query?.path
  if (typeof relativePath !== 'string' || !relativePath) return reply.code(400).send({ error: 'path is required' })
  const file = (await storeFor(request.query?.rootPath)).getFileContent(relativePath)
  return file ? { file } : reply.code(404).send({ error: 'Indexed file not found' })
})

app.get('/api/graph', async (request, reply) => {
  const layer = request.query?.layer ?? 'file'
  const store = await storeFor(request.query?.rootPath)
  if (layer === 'file' || layer === 'symbol') {
    const graph = layer === 'file' ? store.fileGraph() : store.symbolGraph()
    await store.recordActivity({
      assetType: 'graph', action: 'view', query: `View ${layer} dependency graph`,
      resultPreview: `${graph.nodes.length} nodes · ${graph.edges.length} edges`,
      model: 'project-graph', provider: 'local-index',
      metadata: { layer, nodes: graph.nodes.length, edges: graph.edges.length },
    })
    return graph
  }
  return reply.code(400).send({ error: 'layer must be file or symbol' })
})

app.post('/api/context/retrieve', async (request, reply) => {
  const { rootPath, question, targetPath, budget } = request.body ?? {}
  if (typeof question !== 'string' || !question.trim()) return reply.code(400).send({ error: 'question is required' })
  const safeBudget = Number.isInteger(budget) ? Math.min(Math.max(budget, 100), 30_000) : 4_000
  const store = await storeFor(rootPath)
  return store.withGeneratedKnowledge(store.retrieve(question, { targetPath, budget: safeBudget }), question, { targetPath })
})

app.post('/api/chat', async (request, reply) => {
  const {
    rootPath,
    question,
    targetPath,
    history,
    provider,
    audienceLevel,
    selection,
    intent: requestedIntent,
    persist,
  } = request.body ?? {}
  if (typeof question !== 'string' || !question.trim()) return reply.code(400).send({ error: 'question is required' })
  if (question.length > 20_000) return reply.code(400).send({ error: 'question is too long' })

  const startedAt = Date.now()
  const root = requireRootPath(rootPath)
  const store = await storeFor(root)
  const effectiveTarget = targetPath || selection?.file || null
  const intent = String(requestedIntent || (selection?.text ? 'explain' : 'chat')).slice(0, 80)
  const safeAudience = ['junior', 'mid', 'senior', 'expert'].includes(audienceLevel) ? audienceLevel : 'mid'
  const requestedModel = provider
    ? `${provider.id}:${provider.model || 'default'}`
    : 'local-retriever:retrieval-only'
  const localOllama = provider?.id === 'ollama' && !/[-:]cloud$/i.test(provider.model ?? '')
  const promptContext = localOllama
    ? compactOllamaChat({ question, history, selection })
    : { history, selection, budget: selection?.text ? 3_000 : 6_000 }
  const templateVersion = '4'
  const baseBundle = store.retrieve(question, {
    targetPath: effectiveTarget,
    budget: promptContext.budget,
    limit: selection?.text ? 5 : localOllama ? 6 : 10,
  })
  const evidenceHash = store.contextFingerprint(baseBundle)
  const providerIdentity = provider ? [provider.id, provider.model, provider.endpoint, provider.apiKey] : null
  const contextHash = createHash('sha256').update(JSON.stringify([
    evidenceHash, question.trim(), promptContext.history, promptContext.selection, providerIdentity,
  ])).digest('hex')
  const generationId = persist === false ? null : store.cacheKey({
    intent,
    target: effectiveTarget ?? '',
    question,
    contextHash,
    templateVersion,
    model: requestedModel,
    audienceLevel: safeAudience,
  })
  const citations = responseSources(baseBundle, promptContext.selection)
  const cached = generationId ? await store.findCachedGeneration(generationId) : null
  if (cached) {
    const durationMs = Date.now() - startedAt
    if (generationId) await store.recordActivity({
      assetType: intent === 'explain' ? 'explain' : 'chat', action: 'cache_hit', generationId,
      query: question, resultPreview: cached.content, model: cached.model, provider: cached.provider,
      tokens: { input: cached.inputTokens, output: cached.outputTokens }, durationMs,
      metadata: { target: effectiveTarget, cache: 'exact' },
    })
    return {
      answer: cached.content,
      citations,
      retrieval: baseBundle.retrieval,
      contextTokens: baseBundle.totalTokens,
      provider: cached.provider,
      model: cached.model,
      tokens: { input: cached.inputTokens, output: cached.outputTokens },
      durationMs,
      generationId,
      cache: { hit: true, kind: 'exact' },
    }
  }

  const bundle = localOllama || !generationId ? baseBundle : store.withGeneratedKnowledge(baseBundle, question, {
    targetPath: effectiveTarget,
    excludeIds: [generationId],
    generatedBudget: selection?.text ? 800 : 1400,
  })

  if (!provider) {
    const answer = retrievalOnlyAnswer(question, bundle)
    const durationMs = Date.now() - startedAt
    const tokens = { input: bundle.totalTokens, output: Math.ceil(answer.length / 4) }
    if (generationId) await store.saveGeneration({
      id: generationId, intent, target: effectiveTarget, question, contextHash, model: 'retrieval-only',
      provider: 'local-retriever', audienceLevel: safeAudience, content: answer, tokens, durationMs,
      assetType: intent === 'explain' ? 'explain' : 'chat', title: question.slice(0, 100),
    })
    if (generationId) await store.recordActivity({
      assetType: intent === 'explain' ? 'explain' : 'chat', generationId, query: question,
      resultPreview: answer, model: 'retrieval-only', provider: 'local-retriever', tokens, durationMs,
      metadata: { target: effectiveTarget, retrievedGenerations: bundle.retrieval?.generatedReturned ?? 0 },
    })
    return {
      answer,
      citations,
      retrieval: bundle.retrieval,
      contextTokens: bundle.totalTokens,
      provider: 'local-retriever',
      model: 'retrieval-only',
      tokens,
      durationMs,
      generationId,
      cache: { hit: false, kind: null },
    }
  }

  const grounded = buildGroundedChat({ rootPath: root, question, history: promptContext.history, bundle, audienceLevel: safeAudience, selection: promptContext.selection })
  if (reply.raw.destroyed) return reply
  let completion
  const controller = new AbortController()
  const disconnect = () => controller.abort()
  reply.raw.once('close', disconnect)
  try {
    completion = await generateChat({ config: provider, signal: controller.signal, ...grounded })
  } catch (error) {
    if (controller.signal.aborted) return reply
    if (generationId) await store.recordActivity({
      assetType: intent === 'explain' ? 'explain' : 'chat', action: 'generate', generationId,
      query: question, resultPreview: error.message, model: provider.model ?? '', provider: provider.id,
      status: 'error', durationMs: Date.now() - startedAt, metadata: { target: effectiveTarget },
    })
    if (!/required|unsupported|must start|endpoint/i.test(error.message)) error.statusCode = 502
    throw error
  } finally {
    reply.raw.off('close', disconnect)
  }
  const durationMs = Date.now() - startedAt
  if (generationId) await store.saveGeneration({
    id: generationId, intent, target: effectiveTarget, question, contextHash, templateVersion, model: completion.model,
    provider: completion.provider, audienceLevel: safeAudience, content: completion.content,
    tokens: completion.tokens, durationMs, assetType: intent === 'explain' ? 'explain' : 'chat',
    title: question.slice(0, 100),
  })
  if (generationId) await store.recordActivity({
    assetType: intent === 'explain' ? 'explain' : 'chat', generationId, query: question,
    resultPreview: completion.content, model: completion.model, provider: completion.provider,
    tokens: completion.tokens, durationMs,
    metadata: { target: effectiveTarget, retrievedGenerations: bundle.retrieval?.generatedReturned ?? 0 },
  })
  return {
    answer: completion.content,
    citations,
    retrieval: bundle.retrieval,
    contextTokens: bundle.totalTokens,
    provider: completion.provider,
    model: completion.model,
    tokens: completion.tokens,
    durationMs,
    generationId,
    cache: { hit: false, kind: null },
  }
})

app.get('/api/analyses', async (request) => ({ analyses: (await storeFor(request.query?.rootPath)).listAnalyses() }))

app.post('/api/analyses', async (request, reply) => {
  const { rootPath, ...options } = request.body ?? {}
  const result = await runAnalysisReport(await storeFor(rootPath), options)
  return reply.code(result.cache.hit ? 200 : 201).send(result)
})

app.patch('/api/analyses/:id/feedback', async (request, reply) => {
  const feedback = request.body?.feedback
  if (![null, 'up', 'down'].includes(feedback)) return reply.code(400).send({ error: 'feedback must be up, down, or null' })
  const store = await storeFor(request.body?.rootPath)
  const analysis = store.setGenerationFeedback(request.params.id, feedback)
  if (!analysis) return reply.code(404).send({ error: 'Analysis not found' })
  await store.recordActivity({
    assetType: 'analysis', action: 'feedback', generationId: analysis.id,
    query: analysis.question, resultPreview: `Feedback: ${feedback ?? 'cleared'}`,
    model: analysis.model, provider: analysis.provider, metadata: { feedback },
  })
  return { analysis }
})

app.delete('/api/analyses/:id', async (request, reply) => {
  const store = await storeFor(request.query?.rootPath)
  const analysis = store.getGeneration(request.params.id)
  if (!analysis || !store.deleteGeneration(request.params.id)) return reply.code(404).send({ error: 'Analysis not found' })
  await store.recordActivity({
    assetType: 'analysis', action: 'delete', generationId: analysis.id, query: analysis.question,
    resultPreview: analysis.title, model: analysis.model, provider: analysis.provider,
  })
  return { deleted: true }
})

app.get('/api/analyses/:id/export', async (request, reply) => {
  const store = await storeFor(request.query?.rootPath)
  const analysis = store.getGeneration(request.params.id)
  if (!analysis || analysis.assetType !== 'analysis') return reply.code(404).send({ error: 'Analysis not found' })
  await store.recordActivity({
    assetType: 'analysis', action: 'export', generationId: analysis.id, query: analysis.question,
    resultPreview: analysis.title, model: analysis.model, provider: analysis.provider,
  })
  reply.header('Content-Disposition', `attachment; filename="analysis-${analysis.id.slice(0, 10)}.md"`)
  return reply.type('text/markdown; charset=utf-8').send(analysis.content)
})

app.get('/api/history', async (request) => ({ history: (await storeFor(request.query?.rootPath)).listHistory({ limit: request.query?.limit }) }))

app.post('/api/history', async (request, reply) => {
  const { rootPath, assetType, action, query, resultPreview, model, provider, status, durationMs, metadata } = request.body ?? {}
  if (!['analysis', 'graph', 'chat', 'explain', 'explorer', 'git', 'tracking'].includes(assetType)) return reply.code(400).send({ error: 'A valid assetType is required' })
  if (!['success', 'error', 'stopped'].includes(status)) return reply.code(400).send({ error: 'A valid status is required' })
  const entry = await (await storeFor(rootPath)).recordActivity({
    assetType, action: String(action || 'event').slice(0, 80), query: String(query || '').slice(0, 20_000),
    resultPreview, model, provider, status, durationMs: Number(durationMs) || 0, metadata,
    logCategory: 'tracking',
  })
  return reply.code(201).send({ entry })
})

app.delete('/api/history/:id', async (request, reply) => {
  const deleted = (await storeFor(request.query?.rootPath)).deleteHistoryEntry(request.params.id)
  return deleted ? { deleted: true } : reply.code(404).send({ error: 'History entry not found' })
})

app.get('/api/providers/ollama/models', async () => ({ models: await listOllamaModels() }))

app.get('/api/rag/status', async (request) => (await storeFor(request.query?.rootPath)).ragStatus())

// ─── Self Learning ──────────────────────────────────────────────────────────
// This deliberately has its own user-level database. Learning material is never
// placed in a project's .cache folder or retrieved by project chat.

function selfLearningTopic(reply, topicId) {
  const topic = selfLearningStore.getTopic(topicId)
  if (!topic) { reply.code(404).send({ error: 'Study topic not found' }); return null }
  return topic
}

function transcriptName(name) {
  const clean = String(name || 'Transcript').trim().slice(0, 240)
  return /\.(txt|md|markdown|srt|vtt)$/i.test(clean) ? clean : `${clean}.txt`
}

function citationsForLearning(sections) {
  return sections.map((section) => ({
    sourceId: section.sourceId,
    label: section.title,
    locator: section.locator || null,
    kind: section.kind,
  }))
}

function localLearningAnswer(question, bundle) {
  if (!bundle.sections.length) return `I could not find indexed study material for “${question}”. Add a document or transcript, wait for indexing to finish, then try again.`
  return `## Retrieved study material\n\n${bundle.sections.map((section) => `### ${section.title}${section.locator ? ` — ${section.locator}` : ''}\n${section.content}`).join('\n\n')}\n\nThis is a retrieval-only response. Select an AI provider in Settings for a synthesized explanation.`
}

function parseJsonArray(value) {
  const text = String(value || '').trim()
  const bracketed = text.match(/\[[\s\S]*\]/)?.[0] || text
  try { const parsed = JSON.parse(bracketed); return Array.isArray(parsed) ? parsed : [] } catch { return [] }
}

function fallbackFlashcards(material, count, difficulty, learningStyle) {
  const sentences = material.flatMap((item) => item.text.split(/(?<=[.!?])\s+/).map((text) => ({ name: item.name, text: text.trim() })))
    .filter((item) => item.text.length > 45).slice(0, count)
  return sentences.map((item, index) => ({
    front: learningStyle === 'application' ? `How would you apply this idea from ${item.name}?` : `What is an important point from ${item.name}?`,
    back: item.text,
    tags: `${difficulty} ${learningStyle}`,
    difficulty,
    learningStyle,
    sourceRef: item.name,
    generated: true,
    key: index,
  }))
}

function fallbackKanban(material) {
  return material.slice(0, 5).map((item, index) => ({
    title: index === 0 ? `Read or watch ${item.name}` : `Review ${item.name}`,
    description: item.text.slice(0, 220),
    column_name: index === 0 ? 'next' : 'backlog',
    sourceRef: item.name,
  }))
}

app.get('/api/self-learning/topics', async () => ({ topics: selfLearningStore.listTopics() }))

app.post('/api/self-learning/topics', async (request, reply) => {
  const topic = selfLearningStore.createTopic({ title: request.body?.title, youtubeUrl: request.body?.youtubeUrl || null })
  return reply.code(201).send({ topic })
})

app.get('/api/self-learning/topics/:topicId', async (request, reply) => {
  const topic = selfLearningTopic(reply, request.params.topicId)
  return topic ? { topic } : undefined
})

app.patch('/api/self-learning/topics/:topicId', async (request, reply) => {
  const topic = selfLearningStore.updateTopic(request.params.topicId, request.body ?? {})
  return topic ? { topic } : reply.code(404).send({ error: 'Study topic not found' })
})

app.delete('/api/self-learning/topics/:topicId', async (request, reply) => {
  return selfLearningStore.deleteTopic(request.params.topicId) ? { deleted: true } : reply.code(404).send({ error: 'Study topic not found' })
})

app.post('/api/self-learning/topics/:topicId/sources/video', async (request, reply) => {
  if (!selfLearningTopic(reply, request.params.topicId)) return
  const source = selfLearningStore.createVideoSource(request.params.topicId, request.body?.url)
  return reply.code(201).send({ source })
})

app.post('/api/self-learning/topics/:topicId/sources/transcript', async (request, reply) => {
  if (!selfLearningTopic(reply, request.params.topicId)) return
  const content = String(request.body?.content || '').trim()
  if (!content) return reply.code(400).send({ error: 'Transcript text is required' })
  const name = transcriptName(request.body?.name)
  const extracted = { text: content, sections: [{ locator: 'Transcript', text: content }], pageCount: 0, wordCount: content.split(/\s+/).filter(Boolean).length }
  const source = selfLearningStore.addExtractedSource({ topicId: request.params.topicId, kind: 'transcript', name, mimeType: 'text/plain', assetName: null, extracted })
  return reply.code(201).send({ source })
})

app.post('/api/self-learning/topics/:topicId/sources/upload', async (request, reply) => {
  if (!selfLearningTopic(reply, request.params.topicId)) return
  const part = await request.file()
  if (!part) return reply.code(400).send({ error: 'Choose a study file to upload' })
  if (!isSupportedStudyDocument(part.filename)) return reply.code(400).send({ error: 'Supported study files are PDF, DOCX, TXT, Markdown, SRT, and VTT.' })
  const buffer = await part.toBuffer()
  if (!buffer.length) return reply.code(400).send({ error: 'The uploaded file is empty' })
  const extracted = await extractStudyDocument({ name: part.filename, buffer })
  const assetName = await selfLearningStore.writeAsset(`asset-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`, part.filename, buffer)
  const kind = String(part.fields?.kind?.value || '').toLowerCase() === 'transcript' ? 'transcript' : 'document'
  const source = selfLearningStore.addExtractedSource({ topicId: request.params.topicId, kind, name: part.filename, mimeType: part.mimetype, assetName, extracted })
  return reply.code(201).send({ source })
})

app.get('/api/self-learning/topics/:topicId/sources/:sourceId/asset', async (request, reply) => {
  const source = selfLearningStore.getSource(request.params.sourceId)
  if (!source || source.topic_id !== request.params.topicId || !source.asset_name) return reply.code(404).send({ error: 'Study asset not found' })
  const assetPath = selfLearningStore.assetPath(source.asset_name)
  try {
    const file = await fs.readFile(assetPath)
    return reply.type(source.mime_type || 'application/octet-stream').send(file)
  } catch { return reply.code(404).send({ error: 'Study asset is unavailable' }) }
})

app.get('/api/self-learning/topics/:topicId/sources/:sourceId/content', async (request, reply) => {
  const source = selfLearningStore.getSource(request.params.sourceId)
  if (!source || source.topic_id !== request.params.topicId) return reply.code(404).send({ error: 'Study source not found' })
  return { source: { id: source.id, name: source.name, kind: source.kind, content: source.content_text || '' } }
})

app.post('/api/self-learning/topics/:topicId/sources/:sourceId/reindex', async (request, reply) => {
  const source = selfLearningStore.getSource(request.params.sourceId)
  if (!source || source.topic_id !== request.params.topicId) return reply.code(404).send({ error: 'Study source not found' })
  if (!source.content_text) return reply.code(400).send({ error: 'This source has no indexable text' })
  selfLearningStore.indexSource(source.id)
  selfLearningStore.record(request.params.topicId, 'source_reindexed', source.name)
  return { source: selfLearningStore.getSource(source.id) }
})

app.patch('/api/self-learning/topics/:topicId/sources/:sourceId/progress', async (request, reply) => {
  const result = selfLearningStore.setSourceProgress(request.params.topicId, request.params.sourceId, request.body?.percent)
  return result ? { progress: result } : reply.code(404).send({ error: 'Study source not found' })
})

app.delete('/api/self-learning/topics/:topicId/sources/:sourceId', async (request, reply) => {
  return selfLearningStore.deleteSource(request.params.topicId, request.params.sourceId) ? { deleted: true } : reply.code(404).send({ error: 'Study source not found' })
})

app.post('/api/self-learning/topics/:topicId/retrieve', async (request, reply) => {
  if (!selfLearningTopic(reply, request.params.topicId)) return
  const question = String(request.body?.question || '').trim()
  if (!question) return reply.code(400).send({ error: 'A retrieval question is required' })
  return selfLearningStore.retrieve(request.params.topicId, question)
})

app.post('/api/self-learning/topics/:topicId/chat', async (request, reply) => {
  const topic = selfLearningTopic(reply, request.params.topicId)
  if (!topic) return
  const question = String(request.body?.question || '').trim()
  if (!question) return reply.code(400).send({ error: 'A question is required' })
  if (question.length > 20_000) return reply.code(400).send({ error: 'Question is too long' })
  const startedAt = Date.now()
  const bundle = selfLearningStore.retrieve(topic.id, question, { limit: 9 })
  const citations = citationsForLearning(bundle.sections)
  let answer = localLearningAnswer(question, bundle); let providerName = 'local-retriever'; let model = 'retrieval-only'; let tokens = { input: 0, output: Math.ceil(answer.length / 4) }
  if (request.body?.provider) {
    const context = bundle.sections.map((item) => `[${item.title}${item.locator ? ` · ${item.locator}` : ''}]\n${item.content}`).join('\n\n') || 'No matching indexed source was found.'
    // Past answers can quote sources that have since changed or been removed.
    const history = topic.messages.filter((message) => message.role === 'user').slice(-5)
      .map((message) => ({ role: message.role, content: message.content }))
    const level = ['junior', 'mid', 'senior', 'expert'].includes(request.body?.audienceLevel) ? request.body.audienceLevel : 'mid'
    const completion = await generateChat({ config: request.body.provider, system: `You are SageWeave's study assistant. Answer at a ${level} level using only the supplied study context. If context is missing, say so. Cite evidence using the exact source labels in square brackets. A YouTube video is only valid evidence if its user-provided transcript appears in context.\n\nSTUDY CONTEXT:\n${context}`, messages: [...history, { role: 'user', content: question }] })
    answer = completion.content; providerName = completion.provider; model = completion.model; tokens = completion.tokens
  }
  selfLearningStore.saveChat({ topicId: topic.id, question, answer, citations, provider: providerName, model })
  return { answer, citations, retrieval: bundle.retrieval, provider: providerName, model, tokens, durationMs: Date.now() - startedAt }
})

app.post('/api/self-learning/topics/:topicId/notes', async (request, reply) => {
  if (!selfLearningTopic(reply, request.params.topicId)) return
  return { note: selfLearningStore.saveNote(request.params.topicId, request.body ?? {}) }
})
app.delete('/api/self-learning/topics/:topicId/notes/:id', async (request, reply) => selfLearningStore.deleteNote(request.params.topicId, request.params.id) ? { deleted: true } : reply.code(404).send({ error: 'Note not found' }))

app.post('/api/self-learning/topics/:topicId/bookmarks', async (request, reply) => {
  if (!selfLearningTopic(reply, request.params.topicId)) return
  return { bookmark: selfLearningStore.saveBookmark(request.params.topicId, request.body ?? {}) }
})
app.delete('/api/self-learning/topics/:topicId/bookmarks/:id', async (request, reply) => selfLearningStore.deleteItem('bookmarks', request.params.topicId, request.params.id) ? { deleted: true } : reply.code(404).send({ error: 'Bookmark not found' }))

app.post('/api/self-learning/topics/:topicId/annotations', async (request, reply) => {
  if (!selfLearningTopic(reply, request.params.topicId)) return
  return { annotation: selfLearningStore.saveAnnotation(request.params.topicId, request.body ?? {}) }
})
app.delete('/api/self-learning/topics/:topicId/annotations/:id', async (request, reply) => selfLearningStore.deleteItem('annotations', request.params.topicId, request.params.id) ? { deleted: true } : reply.code(404).send({ error: 'Annotation not found' }))

app.post('/api/self-learning/topics/:topicId/strokes', async (request, reply) => {
  if (!selfLearningTopic(reply, request.params.topicId)) return
  return { stroke: selfLearningStore.saveStroke(request.params.topicId, request.body ?? {}) }
})
app.delete('/api/self-learning/topics/:topicId/strokes/:id', async (request, reply) => selfLearningStore.deleteItem('strokes', request.params.topicId, request.params.id) ? { deleted: true } : reply.code(404).send({ error: 'Stroke not found' }))

app.put('/api/self-learning/topics/:topicId/layout', async (request, reply) => {
  if (!selfLearningTopic(reply, request.params.topicId)) return
  return { layout: selfLearningStore.setLayout(request.params.topicId, request.body?.layout || null) }
})

app.post('/api/self-learning/topics/:topicId/kanban', async (request, reply) => {
  if (!selfLearningTopic(reply, request.params.topicId)) return
  return { card: selfLearningStore.saveKanban(request.params.topicId, request.body ?? {}) }
})
app.delete('/api/self-learning/topics/:topicId/kanban/:id', async (request, reply) => selfLearningStore.deleteItem('kanban_cards', request.params.topicId, request.params.id) ? { deleted: true } : reply.code(404).send({ error: 'Kanban card not found' }))

app.post('/api/self-learning/topics/:topicId/kanban/suggest', async (request, reply) => {
  const topic = selfLearningTopic(reply, request.params.topicId); if (!topic) return
  const material = selfLearningStore.sourceMaterial(topic.id, request.body?.sourceIds)
  if (!material.length) return reply.code(400).send({ error: 'Add indexed documents or a transcript before generating study tasks' })
  let suggestions = fallbackKanban(material)
  if (request.body?.provider) {
    const completion = await generateChat({ config: request.body.provider, system: 'Create a concise study Kanban plan from this material. Return only a JSON array of at most 8 objects with title, description, columnName (backlog, next, in_progress, review, or done), and sourceRef. Do not claim to create these cards.', messages: [{ role: 'user', content: material.map((item) => `[${item.name}]\n${item.text}`).join('\n\n') }] })
    const parsed = parseJsonArray(completion.content)
    if (parsed.length) suggestions = parsed.map((item) => ({ title: String(item.title || 'Study task').slice(0, 180), description: String(item.description || ''), column_name: ['backlog', 'next', 'in_progress', 'review', 'done'].includes(item.columnName) ? item.columnName : 'backlog', source_ref: String(item.sourceRef || '') }))
  }
  selfLearningStore.record(topic.id, 'kanban_suggested', `${suggestions.length} suggested tasks`)
  return { suggestions }
})

app.post('/api/self-learning/topics/:topicId/flashcards', async (request, reply) => {
  if (!selfLearningTopic(reply, request.params.topicId)) return
  return reply.code(201).send({ flashcard: selfLearningStore.saveFlashcard(request.params.topicId, request.body ?? {}) })
})
app.post('/api/self-learning/topics/:topicId/flashcards/:id/review', async (request, reply) => {
  if (!selfLearningTopic(reply, request.params.topicId)) return
  const flashcard = selfLearningStore.reviewFlashcard(request.params.topicId, request.params.id, Boolean(request.body?.correct))
  return flashcard ? { flashcard } : reply.code(404).send({ error: 'Flashcard not found' })
})
app.delete('/api/self-learning/topics/:topicId/flashcards/:id', async (request, reply) => selfLearningStore.deleteItem('flashcards', request.params.topicId, request.params.id) ? { deleted: true } : reply.code(404).send({ error: 'Flashcard not found' }))

app.post('/api/self-learning/topics/:topicId/flashcards/generate', async (request, reply) => {
  const topic = selfLearningTopic(reply, request.params.topicId); if (!topic) return
  const difficulty = ['beginner', 'intermediate', 'advanced'].includes(request.body?.difficulty) ? request.body.difficulty : 'intermediate'
  const learningStyle = ['recall', 'understanding', 'application'].includes(request.body?.learningStyle) ? request.body.learningStyle : 'recall'
  const count = [5, 10, 20].includes(Number(request.body?.count)) ? Number(request.body.count) : 10
  const material = selfLearningStore.sourceMaterial(topic.id, request.body?.sourceIds)
  if (!material.length) return reply.code(400).send({ error: 'Add indexed documents or a transcript before generating flashcards' })
  let drafts = fallbackFlashcards(material, count, difficulty, learningStyle)
  if (request.body?.provider) {
    const completion = await generateChat({ config: request.body.provider, system: `Return only a JSON array of exactly ${count} concise flashcards grounded in the source material. Each item must have front, back, tags, and sourceRef. Difficulty: ${difficulty}. Learning style: ${learningStyle}. Avoid duplicate cards and do not use facts absent from the material.`, messages: [{ role: 'user', content: material.map((item) => `[${item.name}]\n${item.text}`).join('\n\n') }] })
    const parsed = parseJsonArray(completion.content)
    if (parsed.length) drafts = parsed.slice(0, count).map((item) => ({ front: String(item.front || '').trim(), back: String(item.back || '').trim(), tags: String(item.tags || `${difficulty} ${learningStyle}`), sourceRef: String(item.sourceRef || ''), difficulty, learningStyle, generated: true })).filter((item) => item.front && item.back)
  }
  selfLearningStore.record(topic.id, 'flashcards_generated', `${drafts.length} ${difficulty} ${learningStyle} cards`)
  return { drafts }
})

app.get('/api/self-learning/topics/:topicId/flashcards/export.csv', async (request, reply) => {
  if (!selfLearningTopic(reply, request.params.topicId)) return
  const csv = selfLearningStore.flashcardsCsv(request.params.topicId)
  selfLearningStore.record(request.params.topicId, 'flashcards_exported', 'Anki CSV')
  reply.header('Content-Disposition', `attachment; filename="sageweave-${request.params.topicId.slice(0, 8)}-flashcards.csv"`)
  return reply.type('text/csv; charset=utf-8').send(csv)
})

// Git Tracking is intentionally inspection-only.  These routes expose no command
// that mutates a repository (including fetch, stage, commit, reset, or push).
app.get('/api/git/overview', async (request) => inspectGitRepository(request.query?.rootPath))

app.get('/api/git/commits', async (request) => ({
  commits: await listGitCommits(request.query?.rootPath, request.query?.limit),
}))

app.get('/api/git/commits/:revision', async (request) => ({
  commit: await getGitCommit(request.query?.rootPath, request.params.revision),
}))

app.get('/api/git/refs', async (request) => listGitRefs(request.query?.rootPath))

app.get('/api/git/diff', async (request) => ({
  diff: await getGitDiff(request.query?.rootPath, request.query?.path, request.query?.mode),
}))

app.get('/api/git/file-history', async (request) => ({
  commits: await listGitFileHistory(request.query?.rootPath, request.query?.path, request.query?.limit),
}))

app.get('/api/git/blame', async (request) => ({
  blame: await getGitBlame(request.query?.rootPath, request.query?.path, request.query?.start, request.query?.end),
}))

app.setErrorHandler((error, request, reply) => {
  request.log.warn({ err: error }, 'API request failed')
  const statusCode = error.statusCode ?? (/required|must point|must be an absolute|not found|unsupported|too long/i.test(error.message) ? 400 : 500)
  reply.code(statusCode).send({ error: error.message })
})

async function start() {
  try {
    await app.listen({ port: PORT, host: HOST })
  } catch (error) {
    app.log.error(error)
    process.exit(1)
  }
}

async function stop() {
  stopAllSimulations()
  for (const store of stores.values()) store.close()
  selfLearningStore.close()
  await app.close()
}

process.on('SIGINT', () => void stop().finally(() => process.exit(0)))
process.on('SIGTERM', () => void stop().finally(() => process.exit(0)))

await start()
