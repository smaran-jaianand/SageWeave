import Database from 'better-sqlite3'
import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

const now = () => Date.now()
const hash = (value) => createHash('sha256').update(value).digest('hex')
const VECTOR_DIMENSIONS = 384
const INDEX_SCHEMA_VERSION = '2'

function vectorTokens(value) {
  return String(value ?? '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .match(/[a-z_$][\w$-]{1,}/g) ?? []
}

function fnv1a(value) {
  let state = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    state ^= value.charCodeAt(index)
    state = Math.imul(state, 16777619)
  }
  return state >>> 0
}

function localEmbedding(value) {
  const tokens = vectorTokens(value)
  const vector = new Float32Array(VECTOR_DIMENSIONS)
  const features = [...tokens]
  for (let index = 0; index < tokens.length - 1; index += 1) features.push(`${tokens[index]}:${tokens[index + 1]}`)
  for (const token of tokens) {
    if (token.length < 5) continue
    for (let index = 0; index <= token.length - 3; index += 1) features.push(`#${token.slice(index, index + 3)}`)
  }
  for (const feature of features) {
    const hashed = fnv1a(feature)
    const dimension = hashed % VECTOR_DIMENSIONS
    const sign = (hashed & 0x80000000) === 0 ? 1 : -1
    vector[dimension] += sign
  }
  let magnitude = 0
  for (const valueAtIndex of vector) magnitude += valueAtIndex * valueAtIndex
  magnitude = Math.sqrt(magnitude)
  if (magnitude > 0) for (let index = 0; index < vector.length; index += 1) vector[index] /= magnitude
  const buffer = Buffer.allocUnsafe(VECTOR_DIMENSIONS * 4)
  for (let index = 0; index < vector.length; index += 1) buffer.writeFloatLE(vector[index], index * 4)
  return buffer
}

function cosineFromBuffer(left, right) {
  if (!left || !right || left.length !== right.length) return 0
  let score = 0
  for (let offset = 0; offset < left.length; offset += 4) score += left.readFloatLE(offset) * right.readFloatLE(offset)
  return score
}

function normalizeQuestion(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
}

const RETRIEVAL_STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'did', 'do', 'does',
  'for', 'from', 'how', 'i', 'in', 'is', 'it', 'me', 'of', 'on', 'or', 'that',
  'the', 'this', 'to', 'what', 'when', 'where', 'which', 'who', 'why', 'with',
  'code', 'file', 'files', 'project', 'page', 'system', 'implemented', 'implementation',
  'please', 'show', 'tell', 'explain',
  'js', 'jsx', 'ts', 'tsx', 'json', 'md', 'css', 'html',
])

function retrievalTerms(question) {
  const seen = new Set()
  return (question.match(/[A-Za-z_$][\w$-]*/g) ?? [])
    .map((term) => term.toLowerCase())
    .filter((term) => term.length > 1 && !RETRIEVAL_STOP_WORDS.has(term) && !seen.has(term) && seen.add(term))
    .slice(0, 12)
}

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS project_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS files (
    path TEXT PRIMARY KEY, name TEXT NOT NULL, language TEXT NOT NULL, sha256 TEXT NOT NULL,
    size INTEGER NOT NULL, mtime_ns TEXT NOT NULL, line_count INTEGER NOT NULL, content TEXT NOT NULL, indexed_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS chunks (
    id TEXT PRIMARY KEY, file_path TEXT NOT NULL REFERENCES files(path) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL, start_line INTEGER NOT NULL, end_line INTEGER NOT NULL,
    text TEXT NOT NULL, token_count INTEGER NOT NULL
  );
  CREATE VIRTUAL TABLE IF NOT EXISTS chunk_search USING fts5(chunk_id UNINDEXED, file_path UNINDEXED, text);
  CREATE TABLE IF NOT EXISTS symbols (
    id TEXT PRIMARY KEY, file_path TEXT NOT NULL REFERENCES files(path) ON DELETE CASCADE,
    name TEXT NOT NULL, kind TEXT NOT NULL, line INTEGER NOT NULL, end_line INTEGER NOT NULL, exported INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS file_edges (
    source_path TEXT NOT NULL REFERENCES files(path) ON DELETE CASCADE,
    target_path TEXT NOT NULL REFERENCES files(path) ON DELETE CASCADE,
    relation TEXT NOT NULL, specifier TEXT, PRIMARY KEY (source_path, target_path, relation)
  );
  CREATE TABLE IF NOT EXISTS symbol_edges (
    source_id TEXT NOT NULL, target_id TEXT NOT NULL, relation TEXT NOT NULL, evidence TEXT,
    PRIMARY KEY (source_id, target_id, relation)
  );
  CREATE TABLE IF NOT EXISTS generations (
    id TEXT PRIMARY KEY, intent TEXT NOT NULL, target TEXT, question TEXT, context_hash TEXT NOT NULL,
    template_ver TEXT NOT NULL, model TEXT NOT NULL, artifact_path TEXT NOT NULL, created_at INTEGER NOT NULL,
    accessed_at INTEGER, access_count INTEGER NOT NULL DEFAULT 0, content TEXT, provider TEXT,
    audience_level TEXT, input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'success', asset_type TEXT NOT NULL DEFAULT 'chat',
    title TEXT, analysis_type TEXT, feedback TEXT, stale INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER,
    updated_at INTEGER, question_norm TEXT
  );
  CREATE TABLE IF NOT EXISTS generation_vectors (
    generation_id TEXT PRIMARY KEY REFERENCES generations(id) ON DELETE CASCADE,
    dimensions INTEGER NOT NULL, vector BLOB NOT NULL
  );
  CREATE VIRTUAL TABLE IF NOT EXISTS generation_search USING fts5(generation_id UNINDEXED, question, content, target UNINDEXED);
  CREATE TABLE IF NOT EXISTS activity_log (
    id TEXT PRIMARY KEY, asset_type TEXT NOT NULL, action TEXT NOT NULL, generation_id TEXT,
    query TEXT NOT NULL, result_preview TEXT, model TEXT, provider TEXT, status TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0, metadata TEXT, log_category TEXT NOT NULL DEFAULT 'tracking',
    created_at INTEGER NOT NULL, deleted_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_chunks_file ON chunks(file_path);
  CREATE INDEX IF NOT EXISTS idx_symbols_file ON symbols(file_path);
  CREATE INDEX IF NOT EXISTS idx_file_edges_source ON file_edges(source_path);
  CREATE INDEX IF NOT EXISTS idx_file_edges_target ON file_edges(target_path);
  CREATE INDEX IF NOT EXISTS idx_symbol_edges_source ON symbol_edges(source_id);
  CREATE INDEX IF NOT EXISTS idx_symbol_edges_target ON symbol_edges(target_id);
  CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_log(created_at DESC);
`

function categoryFor(pathname) {
  const p = pathname.toLowerCase()
  if (/(^|\/)(main|index|app)\./.test(p)) return 'entry'
  if (/config|settings|\.json$/.test(p)) return 'config'
  if (/auth|security|jwt/.test(p)) return 'auth'
  if (/db|schema|model|sql/.test(p)) return 'database'
  if (/util|helper|lib/.test(p)) return 'util'
  if (/test|spec/.test(p)) return 'test'
  return 'module'
}

function complexityFor(file) {
  if (file.line_count > 300) return 'High'
  if (file.line_count > 100) return 'Medium'
  return 'Low'
}

function scopeFilter(column, scopePath) {
  if (!scopePath) return { sql: '1', params: [] }
  // "/" sorts directly before "0" in SQLite's binary collation.
  return { sql: `(${column} = ? OR (${column} >= ? AND ${column} < ?))`, params: [scopePath, scopePath + '/', scopePath + '0'] }
}

export class ProjectStore {
  constructor(rootPath) {
    this.rootPath = rootPath
    this.cachePath = path.join(rootPath, '.cache')
    this.ragPath = path.join(this.cachePath, 'rag')
    this.graphPath = path.join(this.cachePath, 'graph')
    this.dbPath = path.join(this.ragPath, 'rag.sqlite')
    this.db = null
  }

  async open() {
    this.generationsPath = path.join(this.ragPath, 'generations')
    this.analysesPath = path.join(this.cachePath, 'analyses')
    this.auditPath = path.join(this.ragPath, 'audit.jsonl')
    await Promise.all([
      fs.mkdir(this.ragPath, { recursive: true }),
      fs.mkdir(this.graphPath, { recursive: true }),
      fs.mkdir(this.generationsPath, { recursive: true }),
      fs.mkdir(this.analysesPath, { recursive: true }),
    ])
    this.db = new Database(this.dbPath)
    this.db.exec(SCHEMA)
    this.migrateGenerationColumns()
    this.migrateActivityColumns()
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_generations_asset ON generations(asset_type, created_at DESC)')
    return this
  }

  migrateGenerationColumns() {
    const existing = new Set(this.db.prepare('PRAGMA table_info(generations)').all().map((column) => column.name))
    const additions = {
      content: 'TEXT', provider: 'TEXT', audience_level: 'TEXT',
      input_tokens: 'INTEGER NOT NULL DEFAULT 0', output_tokens: 'INTEGER NOT NULL DEFAULT 0',
      duration_ms: 'INTEGER NOT NULL DEFAULT 0', status: "TEXT NOT NULL DEFAULT 'success'",
      asset_type: "TEXT NOT NULL DEFAULT 'chat'", title: 'TEXT', analysis_type: 'TEXT', feedback: 'TEXT', report_verbosity: 'TEXT',
      stale: 'INTEGER NOT NULL DEFAULT 0', deleted_at: 'INTEGER', updated_at: 'INTEGER', question_norm: 'TEXT',
    }
    for (const [name, declaration] of Object.entries(additions)) {
      if (!existing.has(name)) this.db.exec(`ALTER TABLE generations ADD COLUMN ${name} ${declaration}`)
    }
  }

  migrateActivityColumns() {
    const existing = new Set(this.db.prepare('PRAGMA table_info(activity_log)').all().map((column) => column.name))
    if (!existing.has('log_category')) {
      this.db.exec("ALTER TABLE activity_log ADD COLUMN log_category TEXT NOT NULL DEFAULT 'tracking'")
    }
  }

  close() { this.db?.close(); this.db = null }

  async replaceIndex(model) {
    const timestamp = now()
    const write = this.db.transaction(() => {
      const version = this.db.prepare("SELECT value FROM project_meta WHERE key = 'schema_version'").get()?.value
      const nextPaths = new Set(model.files.map(file => file.path))
      const removed = this.db.prepare('SELECT path FROM files').all().some(file => !nextPaths.has(file.path))
      if (version !== INDEX_SCHEMA_VERSION || removed) {
        // Retain reports and history while retiring evidence from outdated files.
        this.db.prepare('UPDATE generations SET stale = 1 WHERE stale = 0').run()
      }
      this.db.exec('DELETE FROM chunk_search; DELETE FROM symbol_edges; DELETE FROM file_edges; DELETE FROM symbols; DELETE FROM chunks; DELETE FROM files;')
      const insertFile = this.db.prepare('INSERT INTO files VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      const insertChunk = this.db.prepare('INSERT INTO chunks VALUES (?, ?, ?, ?, ?, ?, ?)')
      const insertSearch = this.db.prepare('INSERT INTO chunk_search VALUES (?, ?, ?)')
      const insertSymbol = this.db.prepare('INSERT INTO symbols VALUES (?, ?, ?, ?, ?, ?, ?)')
      const insertFileEdge = this.db.prepare('INSERT INTO file_edges VALUES (?, ?, ?, ?)')
      const insertSymbolEdge = this.db.prepare('INSERT INTO symbol_edges VALUES (?, ?, ?, ?)')
      for (const file of model.files) insertFile.run(file.path, file.name, file.language, file.sha256, file.size, file.mtimeNs, file.lineCount, file.content, timestamp)
      for (const chunk of model.chunks) {
        insertChunk.run(chunk.id, chunk.filePath, chunk.ordinal, chunk.startLine, chunk.endLine, chunk.text, chunk.tokenCount)
        insertSearch.run(chunk.id, chunk.filePath, chunk.text)
      }
      for (const symbol of model.symbols) insertSymbol.run(symbol.id, symbol.filePath, symbol.name, symbol.kind, symbol.line, symbol.endLine, Number(symbol.exported))
      for (const edge of model.fileEdges) insertFileEdge.run(edge.sourcePath, edge.targetPath, edge.relation, edge.specifier)
      for (const edge of model.symbolEdges) insertSymbolEdge.run(edge.sourceId, edge.targetId, edge.relation, edge.evidence)
      this.db.prepare('INSERT OR REPLACE INTO project_meta VALUES (?, ?)').run('last_indexed_at', String(timestamp))
      this.db.prepare('INSERT OR REPLACE INTO project_meta VALUES (?, ?)').run('schema_version', INDEX_SCHEMA_VERSION)
    })
    write()
    return this.exportGraphs()
  }

  fileGraph() {
    const files = this.db.prepare('SELECT path, name, language, size, line_count FROM files ORDER BY path').all()
    const edges = this.db.prepare('SELECT source_path, target_path, relation FROM file_edges ORDER BY source_path, target_path').all()
    const importsByPath = new Map(files.map((file) => [file.path, []]))
    const importedByPath = new Map(files.map((file) => [file.path, []]))
    for (const edge of edges) {
      importsByPath.get(edge.source_path)?.push(edge.target_path)
      importedByPath.get(edge.target_path)?.push(edge.source_path)
    }
    const cols = Math.max(3, Math.ceil(Math.sqrt(Math.max(files.length, 1))))
    const nodes = files.map((file, index) => ({
      id: `file:${file.path}`,
      type: 'file',
      position: { x: 80 + (index % cols) * 280, y: 60 + Math.floor(index / cols) * 190 },
      data: {
        id: `file:${file.path}`, label: file.name, path: file.path, folder: path.posix.dirname(file.path) === '.' ? undefined : path.posix.dirname(file.path),
        category: categoryFor(file.path), language: file.language, complexity: complexityFor(file), size: file.size < 1024 ? `${file.size} B` : `${(file.size / 1024).toFixed(1)} KB`,
        lines: file.line_count, imports: importsByPath.get(file.path) ?? [], importedBy: importedByPath.get(file.path) ?? [],
      },
    }))
    return {
      nodes,
      edges: edges.map((edge) => ({ id: `file-edge:${edge.source_path}:${edge.target_path}`, source: `file:${edge.source_path}`, target: `file:${edge.target_path}`, relation: edge.relation, type: 'smoothstep' })),
    }
  }

  symbolGraph() {
    const symbols = this.db.prepare('SELECT id, file_path, name, kind, line, end_line, exported FROM symbols ORDER BY file_path, line').all()
    const edges = this.db.prepare('SELECT source_id, target_id, relation, evidence FROM symbol_edges').all()
    return {
      nodes: symbols.map((symbol) => ({ id: symbol.id, label: symbol.name, kind: symbol.kind, filePath: symbol.file_path, line: symbol.line, endLine: symbol.end_line, exported: Boolean(symbol.exported) })),
      edges: edges.map((edge) => ({ id: `symbol-edge:${edge.source_id}:${edge.target_id}:${edge.relation}`, source: edge.source_id, target: edge.target_id, relation: edge.relation, evidence: edge.evidence })),
    }
  }

  async exportGraphs() {
    const files = this.fileGraph()
    const symbols = this.symbolGraph()
    await Promise.all([
      fs.writeFile(path.join(this.graphPath, 'files.json'), JSON.stringify(files, null, 2)),
      fs.writeFile(path.join(this.graphPath, 'symbols.json'), JSON.stringify(symbols, null, 2)),
    ])
    return { files, symbols }
  }

  getStatus() {
    const getCount = (table) => this.db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count
    const lastIndexedAt = this.db.prepare("SELECT value FROM project_meta WHERE key = 'last_indexed_at'").get()?.value ?? null
    return { rootPath: this.rootPath, indexedAt: lastIndexedAt ? Number(lastIndexedAt) : null, files: getCount('files'), chunks: getCount('chunks'), symbols: getCount('symbols'), fileEdges: getCount('file_edges'), symbolEdges: getCount('symbol_edges'), databasePath: this.dbPath }
  }

  getFiles({ includeContent = false } = {}) {
    const fields = includeContent
      ? 'path, name, language, sha256, size, mtime_ns AS mtimeNs, line_count AS lineCount, content'
      : 'path, name, language, sha256, size, mtime_ns AS mtimeNs, line_count AS lineCount'
    const files = this.db.prepare(`SELECT ${fields} FROM files ORDER BY path`).all()
    const importsByPath = new Map(files.map((file) => [file.path, []]))
    for (const edge of this.db.prepare('SELECT source_path, target_path FROM file_edges').all()) {
      importsByPath.get(edge.source_path)?.push(edge.target_path)
    }
    return files.map((file) => ({ ...file, imports: importsByPath.get(file.path) ?? [] }))
  }

  getFileContent(relativePath) {
    return this.db.prepare('SELECT path, content, language, sha256, line_count AS lineCount FROM files WHERE path = ?').get(relativePath) ?? null
  }

  analysisMap(scopePath) {
    const filter = scopeFilter('path', scopePath)
    const files = this.db.prepare(`SELECT path, sha256 FROM files WHERE ${filter.sql} ORDER BY path`).all(...filter.params)
    const indexedAt = this.db.prepare("SELECT value FROM project_meta WHERE key = 'last_indexed_at'").get()?.value
    return { files, indexedAt: indexedAt ? Number(indexedAt) : null }
  }

  analysisEdges(filePaths) {
    if (!filePaths.length) return []
    const placeholders = filePaths.map(() => '?').join(',')
    return this.db.prepare(`
      SELECT source_path AS source, target_path AS target FROM file_edges
      WHERE source_path IN (${placeholders}) AND target_path IN (${placeholders}) AND source_path <> target_path
      GROUP BY source_path, target_path ORDER BY source_path, target_path LIMIT 12
    `).all(...filePaths, ...filePaths)
  }

  retrieve(question, { targetPath, scopePath, anchorPaths = [], budget = 4000, limit = 8 } = {}) {
    const terms = retrievalTerms(question)
    const matchQuery = terms.map((term) => `"${term.replaceAll('"', '')}"`).join(' OR ')
    const normalizedTarget = typeof targetPath === 'string'
      ? targetPath.replaceAll('\\', '/').replace(/^\.\//, '')
      : null
    const candidates = new Map()

    const addCandidate = (hit, score, reason, evidenceKey = reason) => {
      if (!hit?.id) return
      if (scopePath && hit.filePath !== scopePath && !hit.filePath.startsWith(scopePath + '/')) return
      const existing = candidates.get(hit.id)
      if (!existing) {
        candidates.set(hit.id, { ...hit, score, reason, evidenceKeys: new Set([evidenceKey]) })
        return
      }
      const isNewEvidence = !existing.evidenceKeys.has(evidenceKey)
      existing.evidenceKeys.add(evidenceKey)
      if (score > existing.score) existing.reason = reason
      if (isNewEvidence) existing.score = Math.max(existing.score, score) + Math.min(30, score * 0.25)
      else existing.score = Math.max(existing.score, score)
    }

    if (matchQuery) {
      const filter = scopeFilter('c.file_path', scopePath)
      const textHits = this.db.prepare(`
        SELECT c.id, c.file_path AS filePath, c.start_line AS startLine, c.end_line AS endLine, c.text, c.token_count AS tokenCount
        FROM chunk_search JOIN chunks c ON c.id = chunk_search.chunk_id
        WHERE chunk_search MATCH ? AND ${filter.sql}
        ORDER BY bm25(chunk_search) ASC LIMIT ?
      `).all(matchQuery, ...filter.params, Math.max(limit * 2, 12))
      textHits.forEach((hit, index) => addCandidate(hit, 80 - index, 'Full-text match'))
    }

    const firstChunkForFile = this.db.prepare(`
      SELECT id, file_path AS filePath, start_line AS startLine, end_line AS endLine, text, token_count AS tokenCount
      FROM chunks WHERE file_path = ? ORDER BY ordinal LIMIT 1
    `)
    const chunkAtLine = this.db.prepare(`
      SELECT id, file_path AS filePath, start_line AS startLine, end_line AS endLine, text, token_count AS tokenCount
      FROM chunks WHERE file_path = ? AND start_line <= ? AND end_line >= ? ORDER BY ordinal LIMIT 1
    `)

    for (const term of terms) {
      const fileFilter = scopeFilter('path', scopePath)
      const pathMatches = this.db.prepare(`
        SELECT path, name FROM files
        WHERE lower(path) LIKE ? AND ${fileFilter.sql}
        ORDER BY CASE WHEN lower(name) = ? THEN 0 WHEN lower(name) LIKE ? THEN 1 ELSE 2 END, length(path)
        LIMIT 6
      `).all(`%${term}%`, ...fileFilter.params, term, `${term}.%`)
      pathMatches.forEach((file, index) => {
        const exactStem = file.name.toLowerCase().replace(/\.[^.]+$/, '') === term
        addCandidate(
          firstChunkForFile.get(file.path),
          (exactStem ? 190 : 150) - index,
          exactStem ? `Exact file-name match: ${file.name}` : `File-path match: ${term}`,
          `term:${term}`,
        )
      })

      const symbolFilter = scopeFilter('file_path', scopePath)
      const symbolMatches = this.db.prepare(`
        SELECT file_path AS filePath, name, line FROM symbols
        WHERE (lower(name) = ? OR lower(name) LIKE ?) AND ${symbolFilter.sql}
        ORDER BY CASE WHEN lower(name) = ? THEN 0 ELSE 1 END, length(name)
        LIMIT 12
      `).all(term, `%${term}%`, ...symbolFilter.params, term)
      symbolMatches.forEach((symbol, index) => {
        const exact = symbol.name.toLowerCase() === term
        const normalizedName = symbol.name.toLowerCase()
        const boundaryMatch = normalizedName.startsWith(term) || normalizedName.endsWith(term)
        const partialScore = boundaryMatch
          ? 160 - Math.min(10, normalizedName.length - term.length)
          : 140
        addCandidate(
          chunkAtLine.get(symbol.filePath, symbol.line, symbol.line),
          (exact ? 180 : partialScore) - index,
          exact ? `Exact symbol match: ${symbol.name}` : `Symbol match: ${symbol.name}`,
          `term:${term}`,
        )
      })
    }

    if (normalizedTarget) {
      const targetChunks = this.db.prepare(`
        SELECT id, file_path AS filePath, start_line AS startLine, end_line AS endLine, text, token_count AS tokenCount
        FROM chunks WHERE file_path = ? ORDER BY ordinal LIMIT 3
      `).all(normalizedTarget)
      targetChunks.forEach((hit, index) => addCandidate(hit, 240 - (index * 10), 'Active file'))
    }

    const anchors = anchorPaths.map((file) => firstChunkForFile.get(file)).filter(Boolean)
    for (const hit of anchors) addCandidate(hit, 45, 'Module starting point')
    const seededHits = [...candidates.values()].sort((a, b) => b.score - a.score).slice(0, Math.max(limit, 8))
    const neighborScores = new Map()
    for (const hit of seededHits) {
      const neighbors = this.db.prepare(`
        SELECT target_path AS path, relation FROM file_edges WHERE source_path = ?
        UNION
        SELECT source_path AS path, relation FROM file_edges WHERE target_path = ?
      `).all(hit.filePath, hit.filePath)
      for (const neighbor of neighbors) {
        const score = Math.max(25, Math.min(65, hit.score * 0.35))
        const existing = neighborScores.get(neighbor.path)
        if (!existing || score > existing.score) neighborScores.set(neighbor.path, { score, relation: neighbor.relation, seed: hit.filePath })
      }
    }
    for (const [neighborPath, metadata] of neighborScores) {
      const neighbor = firstChunkForFile.get(neighborPath)
      if (neighbor && !candidates.has(neighbor.id)) {
        addCandidate(neighbor, metadata.score, `Graph neighbor (${metadata.relation}) of ${metadata.seed}`)
      }
    }

    let used = 0
    const sections = []
    const rankedHits = [...candidates.values()].sort((a, b) => b.score - a.score)
    if (anchors.length > 1) {
      const leading = rankedHits.splice(0, Math.min(4, Math.floor(limit / 2)))
      const represented = new Set(leading.map((hit) => hit.filePath))
      const reserved = new Set(anchors.filter((hit) => !represented.has(hit.filePath)).map((hit) => hit.id))
      const remaining = rankedHits.splice(0)
      rankedHits.push(...leading, ...remaining.filter((hit) => reserved.has(hit.id)), ...remaining.filter((hit) => !reserved.has(hit.id)))
    }
    for (const hit of rankedHits) {
      if (sections.length >= limit) break
      const remaining = budget - used
      if (remaining < 80) break
      const isTrimmed = hit.tokenCount > remaining
      const content = isTrimmed ? hit.text.slice(0, remaining * 4) : hit.text
      const tokenCount = isTrimmed ? Math.ceil(content.length / 4) : hit.tokenCount
      const endLine = isTrimmed
        ? Math.min(hit.endLine, hit.startLine + content.split('\n').length - 1)
        : hit.endLine
      used += tokenCount
      sections.push({
        title: hit.filePath === normalizedTarget ? 'Target file' : 'Retrieved code',
        priority: hit.filePath === normalizedTarget ? 1 : 7,
        score: Math.round(hit.score * 100) / 100,
        reason: isTrimmed ? `${hit.reason} (trimmed to token budget)` : hit.reason,
        content,
        tokens: tokenCount,
        sources: [{ file: hit.filePath, startLine: hit.startLine, endLine, chunkId: hit.id }],
      })
    }
    return {
      sections,
      totalTokens: used,
      budget,
      budgetUsedPct: budget ? Math.round((used / budget) * 100) : 0,
      sources: sections.flatMap((section) => section.sources),
      retrieval: {
        strategy: 'FTS5 + path/symbol boosts + 1-hop graph expansion',
        queryTerms: terms,
        candidates: candidates.size,
        returned: sections.length,
      },
    }
  }

  contextFingerprint(bundle) {
    const material = (bundle?.sections ?? [])
      .filter((section) => section.kind !== 'generation')
      .map((section) => ({
        source: section.sources?.[0] ?? null,
        content: section.content,
      }))
    return hash(JSON.stringify(material))
  }

  retrieveGeneratedKnowledge(question, { targetPath, limit = 3, excludeIds = [] } = {}) {
    const excluded = new Set(excludeIds)
    const queryVector = localEmbedding(question)
    const vectorRows = this.db.prepare(`
      SELECT g.id, g.intent, g.target, g.question, g.content, g.title, g.asset_type AS assetType,
             g.analysis_type AS analysisType, g.model, g.provider, g.created_at AS createdAt, v.vector
      FROM generations g JOIN generation_vectors v ON v.generation_id = g.id
      WHERE g.deleted_at IS NULL AND g.stale = 0 AND g.status = 'success' AND g.content IS NOT NULL
      ORDER BY g.created_at DESC LIMIT 500
    `).all()

    const terms = retrievalTerms(question)
    const lexicalScores = new Map()
    if (terms.length) {
      const matchQuery = terms.map((term) => `"${term.replaceAll('"', '')}"`).join(' OR ')
      const hits = this.db.prepare(`
        SELECT generation_id AS id, bm25(generation_search) AS rank
        FROM generation_search WHERE generation_search MATCH ? LIMIT 30
      `).all(matchQuery)
      hits.forEach((hit, index) => lexicalScores.set(hit.id, Math.max(0, 1 - (index * 0.04))))
    }

    const normalizedTarget = String(targetPath ?? '').replaceAll('\\', '/')
    return vectorRows
      .filter((row) => !excluded.has(row.id))
      .map((row) => {
        const semantic = cosineFromBuffer(queryVector, row.vector)
        const lexical = lexicalScores.get(row.id) ?? 0
        const targetBoost = normalizedTarget && row.target === normalizedTarget ? 0.12 : 0
        return { ...row, score: (semantic * 0.72) + (lexical * 0.28) + targetBoost }
      })
      .filter((row) => row.score >= 0.13)
      .sort((left, right) => right.score - left.score)
      .slice(0, limit)
      .map(({ vector: _vector, ...row }) => row)
  }

  withGeneratedKnowledge(bundle, question, options = {}) {
    const knowledge = this.retrieveGeneratedKnowledge(question, options)
    if (!knowledge.length) return bundle
    const remainingBudget = Math.max(200, Number(options.generatedBudget ?? 1200))
    let used = 0
    const generatedSections = []
    for (const item of knowledge) {
      const remaining = remainingBudget - used
      if (remaining < 80) break
      const content = String(item.content ?? '').slice(0, Math.min(6000, remaining * 4))
      const tokens = Math.ceil(content.length / 4)
      used += tokens
      generatedSections.push({
        kind: 'generation',
        generationId: item.id,
        title: item.title || 'Past generated explanation',
        priority: 6,
        score: Math.round(item.score * 1000) / 1000,
        reason: `Related ${item.assetType} from ${new Date(item.createdAt).toISOString()}`,
        target: item.target,
        question: item.question,
        content,
        tokens,
        sources: [],
      })
    }
    return {
      ...bundle,
      sections: [...(bundle.sections ?? []), ...generatedSections],
      totalTokens: (bundle.totalTokens ?? 0) + used,
      budgetUsedPct: bundle.budget ? Math.round((((bundle.totalTokens ?? 0) + used) / bundle.budget) * 100) : 0,
      retrieval: { ...bundle.retrieval, generatedReturned: generatedSections.length },
    }
  }

  async findCachedGeneration(id) {
    const row = this.db.prepare(`
      SELECT id, intent, target, question, context_hash AS contextHash, template_ver AS templateVersion,
             model, provider, artifact_path AS artifactPath, content, audience_level AS audienceLevel,
             input_tokens AS inputTokens, output_tokens AS outputTokens, duration_ms AS durationMs,
             asset_type AS assetType, title, analysis_type AS analysisType, feedback,
             created_at AS createdAt, accessed_at AS accessedAt, access_count AS accessCount
      FROM generations WHERE id = ? AND deleted_at IS NULL AND stale = 0 AND status = 'success'
    `).get(id)
    if (!row) return null
    if (!row.content && row.artifactPath) {
      try { row.content = await fs.readFile(path.join(this.rootPath, row.artifactPath), 'utf8') } catch { return null }
    }
    const timestamp = now()
    this.db.prepare('UPDATE generations SET accessed_at = ?, access_count = access_count + 1 WHERE id = ?').run(timestamp, id)
    return { ...row, accessedAt: timestamp, accessCount: row.accessCount + 1 }
  }

  async saveGeneration({
    id, intent, target = null, question, contextHash, templateVersion = '2', model,
    provider = 'local-retriever', audienceLevel = 'mid', content, tokens = {}, durationMs = 0,
    assetType = 'chat', title = null, analysisType = null, verbosity = null,
  }) {
    const artifactRelative = path.posix.join('.cache', 'rag', 'generations', `${id}.md`)
    const artifactAbsolute = path.join(this.rootPath, artifactRelative)
    await fs.writeFile(artifactAbsolute, content, 'utf8')
    if (assetType === 'analysis') {
      await fs.writeFile(path.join(this.analysesPath, `${id}.md`), content, 'utf8')
    }
    const timestamp = now()
    const write = this.db.transaction(() => {
      this.db.prepare('DELETE FROM generation_search WHERE generation_id = ?').run(id)
      this.db.prepare(`
        INSERT INTO generations (
          id, intent, target, question, context_hash, template_ver, model, artifact_path, created_at,
          accessed_at, access_count, content, provider, audience_level, input_tokens, output_tokens,
          duration_ms, status, asset_type, title, analysis_type, feedback, stale, deleted_at, updated_at, question_norm
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, ?, 'success', ?, ?, ?, NULL, 0, NULL, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          content = excluded.content, provider = excluded.provider, input_tokens = excluded.input_tokens,
          output_tokens = excluded.output_tokens, duration_ms = excluded.duration_ms, artifact_path = excluded.artifact_path,
          updated_at = excluded.updated_at, stale = 0, deleted_at = NULL
      `).run(
        id, intent, target, question, contextHash, templateVersion, model, artifactRelative, timestamp,
        content, provider, audienceLevel, tokens.input ?? 0, tokens.output ?? 0, durationMs,
        assetType, title, analysisType, timestamp, normalizeQuestion(question),
      )
      if (assetType === 'analysis') this.db.prepare('UPDATE generations SET report_verbosity = ? WHERE id = ?').run(verbosity, id)
      this.db.prepare('INSERT INTO generation_search VALUES (?, ?, ?, ?)').run(id, question, content, target ?? '')
      this.db.prepare(`
        INSERT INTO generation_vectors (generation_id, dimensions, vector) VALUES (?, ?, ?)
        ON CONFLICT(generation_id) DO UPDATE SET dimensions = excluded.dimensions, vector = excluded.vector
      `).run(id, VECTOR_DIMENSIONS, localEmbedding(`${question}\n${title ?? ''}\n${content}`))
    })
    write()
    return this.getGeneration(id)
  }

  getGeneration(id) {
    return this.db.prepare(`
      SELECT id, intent, target, question, content, model, provider, audience_level AS audienceLevel,
             input_tokens AS inputTokens, output_tokens AS outputTokens, duration_ms AS durationMs,
             asset_type AS assetType, title, analysis_type AS analysisType, report_verbosity AS verbosity, feedback,
             artifact_path AS artifactPath, created_at AS createdAt, accessed_at AS accessedAt,
             access_count AS accessCount
      FROM generations WHERE id = ? AND deleted_at IS NULL
    `).get(id) ?? null
  }

  listAnalyses() {
    return this.db.prepare(`
      SELECT id, question AS prompt, content, model, provider, audience_level AS audienceLevel,
             input_tokens AS inputTokens, output_tokens AS outputTokens, duration_ms AS durationMs,
             title, analysis_type AS analysisType, report_verbosity AS verbosity, feedback, artifact_path AS artifactPath,
             created_at AS createdAt, accessed_at AS accessedAt, access_count AS accessCount, target
      FROM generations
      WHERE asset_type = 'analysis' AND deleted_at IS NULL AND status = 'success'
      ORDER BY created_at DESC
    `).all()
  }

  setGenerationFeedback(id, feedback) {
    const result = this.db.prepare('UPDATE generations SET feedback = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL').run(feedback, now(), id)
    return result.changes > 0 ? this.getGeneration(id) : null
  }

  deleteGeneration(id) {
    const result = this.db.prepare('UPDATE generations SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL').run(now(), now(), id)
    return result.changes > 0
  }

  async recordActivity({
    assetType = 'chat', action = 'generated', generationId = null, query = '', resultPreview = '',
    model = '', provider = '', status = 'success', tokens = {}, durationMs = 0, metadata = null,
    logCategory = 'tracking',
  }) {
    const entry = {
      id: randomUUID(), assetType, action, generationId, query, resultPreview: String(resultPreview ?? '').slice(0, 2000),
      model, provider, status, inputTokens: tokens.input ?? 0, outputTokens: tokens.output ?? 0,
      durationMs, metadata, logCategory, createdAt: now(),
    }
    this.db.prepare(`
      INSERT INTO activity_log (
        id, asset_type, action, generation_id, query, result_preview, model, provider, status,
        input_tokens, output_tokens, duration_ms, metadata, log_category, created_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    `).run(
      entry.id, entry.assetType, entry.action, entry.generationId, entry.query, entry.resultPreview,
      entry.model, entry.provider, entry.status, entry.inputTokens, entry.outputTokens,
      entry.durationMs, metadata ? JSON.stringify(metadata) : null, entry.logCategory, entry.createdAt,
    )
    const auditLine = JSON.stringify({ ...entry, project: path.basename(this.rootPath) }) + '\n'
    await fs.appendFile(this.auditPath, auditLine, 'utf8').catch(() => undefined)
    return entry
  }

  listHistory({ limit = 500 } = {}) {
    return this.db.prepare(`
      SELECT id, asset_type AS assetType, action, generation_id AS generationId, query,
             result_preview AS result, model, provider, status, input_tokens AS inputTokens,
             output_tokens AS outputTokens, duration_ms AS durationMs, metadata,
             log_category AS logCategory, created_at AS createdAt
      FROM activity_log WHERE deleted_at IS NULL AND log_category = 'tracking' ORDER BY created_at DESC LIMIT ?
    `).all(Math.min(Math.max(Number(limit) || 500, 1), 2000)).map((entry) => ({
      ...entry,
      metadata: entry.metadata ? JSON.parse(entry.metadata) : null,
    }))
  }

  deleteHistoryEntry(id) {
    return this.db.prepare('UPDATE activity_log SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(now(), id).changes > 0
  }

  ragStatus() {
    const dbSize = (() => { try { return this.db.prepare('PRAGMA page_count').get().page_count * this.db.prepare('PRAGMA page_size').get().page_size } catch { return 0 } })()
    const generations = this.db.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(access_count), 0) AS accesses FROM generations').get()
    return { ...this.getStatus(), databaseBytes: dbSize, generations: generations.count, generationAccesses: generations.accesses, retrieval: 'SQLite FTS5 + path/symbol boosts + 1-hop project graph + generated knowledge', embeddings: `local ${VECTOR_DIMENSIONS}-dimension feature vectors in SQLite` }
  }

  cacheKey({ intent, target = '', question = '', contextHash, templateVersion = '2', model = 'unconfigured', audienceLevel = 'mid' }) {
    return hash([intent, target, normalizeQuestion(question), contextHash, templateVersion, model, audienceLevel].join('\0'))
  }
}
