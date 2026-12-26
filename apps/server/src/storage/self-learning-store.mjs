import Database from 'better-sqlite3'
import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

const now = () => Date.now()
const VECTOR_DIMENSIONS = 384

function tokens(value) {
  return String(value ?? '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z_$][\w$-]{1,}/g) ?? []
}

function fnv1a(value) {
  let state = 2166136261
  for (let index = 0; index < value.length; index += 1) { state ^= value.charCodeAt(index); state = Math.imul(state, 16777619) }
  return state >>> 0
}

function embedding(value) {
  const words = tokens(value)
  const vector = new Float32Array(VECTOR_DIMENSIONS)
  const features = [...words]
  for (let index = 0; index < words.length - 1; index += 1) features.push(`${words[index]}:${words[index + 1]}`)
  for (const word of words) for (let index = 0; word.length >= 5 && index <= word.length - 3; index += 1) features.push(`#${word.slice(index, index + 3)}`)
  for (const feature of features) {
    const hashed = fnv1a(feature)
    vector[hashed % VECTOR_DIMENSIONS] += (hashed & 0x80000000) === 0 ? 1 : -1
  }
  const magnitude = Math.sqrt(vector.reduce((sum, item) => sum + item * item, 0))
  if (magnitude) for (let index = 0; index < vector.length; index += 1) vector[index] /= magnitude
  const out = Buffer.allocUnsafe(VECTOR_DIMENSIONS * 4)
  for (let index = 0; index < vector.length; index += 1) out.writeFloatLE(vector[index], index * 4)
  return out
}

function cosine(left, right) {
  if (!left || !right || left.length !== right.length) return 0
  let score = 0
  for (let offset = 0; offset < left.length; offset += 4) score += left.readFloatLE(offset) * right.readFloatLE(offset)
  return score
}

function chunkText(text, { chunkSize = 1_000, overlap = 160 } = {}) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const parts = []
  let start = 0
  while (start < clean.length) {
    let end = Math.min(clean.length, start + chunkSize)
    if (end < clean.length) {
      const sentence = clean.lastIndexOf('. ', end)
      if (sentence > start + 300) end = sentence + 1
    }
    parts.push(clean.slice(start, end).trim())
    if (end >= clean.length) break
    start = Math.max(start + 1, end - overlap)
  }
  return parts.filter(Boolean)
}

function safeJson(value, fallback) {
  try { return value ? JSON.parse(value) : fallback } catch { return fallback }
}

function safeName(value) {
  return String(value ?? 'source').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || 'source'
}

function videoIdFromUrl(value) {
  try {
    const url = new URL(String(value))
    if (url.hostname.includes('youtu.be')) return url.pathname.slice(1).split('/')[0] || null
    if (url.hostname.includes('youtube.com')) return url.searchParams.get('v') || url.pathname.match(/\/(?:embed|shorts)\/([^/?]+)/)?.[1] || null
  } catch { /* validation happens at the route boundary */ }
  return null
}

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS topics (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, completed_at INTEGER, paused_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS sources (
    id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, name TEXT NOT NULL, mime_type TEXT, asset_name TEXT, external_url TEXT,
    youtube_id TEXT, content_text TEXT, page_count INTEGER NOT NULL DEFAULT 0, word_count INTEGER NOT NULL DEFAULT 0,
    duration_seconds REAL NOT NULL DEFAULT 0, progress_percent REAL NOT NULL DEFAULT 0,
    indexed_at INTEGER, index_status TEXT NOT NULL DEFAULT 'ready', error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS chunks (
    id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    source_id TEXT REFERENCES sources(id) ON DELETE CASCADE, kind TEXT NOT NULL, title TEXT NOT NULL,
    locator TEXT, text TEXT NOT NULL, token_count INTEGER NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE VIRTUAL TABLE IF NOT EXISTS learning_chunk_search USING fts5(chunk_id UNINDEXED, topic_id UNINDEXED, text, title, locator);
  CREATE TABLE IF NOT EXISTS chunk_vectors (chunk_id TEXT PRIMARY KEY REFERENCES chunks(id) ON DELETE CASCADE, dimensions INTEGER NOT NULL, vector BLOB NOT NULL);
  CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    title TEXT NOT NULL, content TEXT NOT NULL DEFAULT '', parent_id TEXT REFERENCES notes(id) ON DELETE SET NULL, is_folder INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS bookmarks (
    id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    source_id TEXT REFERENCES sources(id) ON DELETE CASCADE, title TEXT NOT NULL, comment TEXT NOT NULL DEFAULT '', locator TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS annotations (
    id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    source_id TEXT REFERENCES sources(id) ON DELETE CASCADE, kind TEXT NOT NULL, locator TEXT, quote_text TEXT, comment TEXT NOT NULL DEFAULT '',
    color TEXT, data TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS strokes (
    id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    source_id TEXT REFERENCES sources(id) ON DELETE CASCADE, surface TEXT NOT NULL, locator TEXT,
    color TEXT NOT NULL, width REAL NOT NULL, points TEXT NOT NULL, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS layouts (topic_id TEXT PRIMARY KEY REFERENCES topics(id) ON DELETE CASCADE, layout TEXT NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS kanban_cards (
    id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', column_name TEXT NOT NULL DEFAULT 'backlog', position INTEGER NOT NULL DEFAULT 0,
    source_ref TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS flashcards (
    id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    front TEXT NOT NULL, back TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '', difficulty TEXT NOT NULL DEFAULT 'intermediate',
    learning_style TEXT NOT NULL DEFAULT 'recall', source_ref TEXT, generated INTEGER NOT NULL DEFAULT 0,
    review_count INTEGER NOT NULL DEFAULT 0, correct_count INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    role TEXT NOT NULL, content TEXT NOT NULL, citations TEXT, provider TEXT, model TEXT, created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS activity_log (
    id TEXT PRIMARY KEY, topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', metadata TEXT, created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sources_topic ON sources(topic_id);
  CREATE INDEX IF NOT EXISTS idx_chunks_topic ON chunks(topic_id);
  CREATE INDEX IF NOT EXISTS idx_notes_topic ON notes(topic_id);
  CREATE INDEX IF NOT EXISTS idx_activity_topic ON activity_log(topic_id, created_at DESC);
`

const KNOWLEDGE_INDEX_SCHEMA = `
  CREATE INDEX IF NOT EXISTS idx_chunks_owner ON chunks(topic_id, kind, owner_id);
  CREATE TRIGGER IF NOT EXISTS study_chunk_delete AFTER DELETE ON chunks BEGIN
    DELETE FROM learning_chunk_search WHERE chunk_id = OLD.id;
  END;
  CREATE TRIGGER IF NOT EXISTS study_note_delete AFTER DELETE ON notes BEGIN
    DELETE FROM chunks WHERE topic_id = OLD.topic_id AND kind = 'note' AND owner_id = OLD.id;
  END;
  CREATE TRIGGER IF NOT EXISTS study_bookmark_delete AFTER DELETE ON bookmarks BEGIN
    DELETE FROM chunks WHERE topic_id = OLD.topic_id AND kind = 'bookmark' AND owner_id = OLD.id;
  END;
  CREATE TRIGGER IF NOT EXISTS study_annotation_delete AFTER DELETE ON annotations BEGIN
    DELETE FROM chunks WHERE topic_id = OLD.topic_id AND kind = 'annotation' AND owner_id = OLD.id;
  END;
`

export class SelfLearningStore {
  constructor(basePath) {
    this.basePath = basePath
    this.assetsPath = path.join(basePath, 'assets')
    this.dbPath = path.join(basePath, 'self-learning.sqlite')
    this.db = null
  }

  async open() {
    await fs.mkdir(this.assetsPath, { recursive: true })
    this.db = new Database(this.dbPath)
    this.db.exec(SCHEMA)
    // Existing local study databases predate folders. Keep the migration additive
    // so no notes or indexed knowledge are lost when the app is updated.
    const noteColumns = this.db.prepare('PRAGMA table_info(notes)').all()
    if (!noteColumns.some((column) => column.name === 'parent_id')) this.db.exec('ALTER TABLE notes ADD COLUMN parent_id TEXT')
    if (!noteColumns.some((column) => column.name === 'is_folder')) this.db.exec('ALTER TABLE notes ADD COLUMN is_folder INTEGER NOT NULL DEFAULT 0')
    const flashcardColumns = this.db.prepare('PRAGMA table_info(flashcards)').all()
    if (!flashcardColumns.some((column) => column.name === 'review_count')) this.db.exec('ALTER TABLE flashcards ADD COLUMN review_count INTEGER NOT NULL DEFAULT 0')
    if (!flashcardColumns.some((column) => column.name === 'correct_count')) this.db.exec('ALTER TABLE flashcards ADD COLUMN correct_count INTEGER NOT NULL DEFAULT 0')
    this.db.transaction(() => {
      const needsMigration = !this.db.prepare('PRAGMA table_info(chunks)').all().some(column => column.name === 'owner_id')
      if (needsMigration) this.db.exec('ALTER TABLE chunks ADD COLUMN owner_id TEXT')
      this.db.exec(KNOWLEDGE_INDEX_SCHEMA)
      if (!needsMigration) return

      // Rebuild from current notebook rows because legacy chunks lacked owner IDs.
      this.db.exec(`
        DELETE FROM chunks WHERE source_id IS NULL AND kind IN ('note', 'bookmark', 'annotation', 'generated');
        DELETE FROM learning_chunk_search WHERE chunk_id NOT IN (SELECT id FROM chunks);
      `)
      for (const row of this.db.prepare('SELECT * FROM notes WHERE is_folder = 0').all()) this.indexItem('note', row)
      for (const row of this.db.prepare('SELECT * FROM bookmarks').all()) this.indexItem('bookmark', row)
      for (const row of this.db.prepare('SELECT * FROM annotations').all()) this.indexItem('annotation', row)
    }).immediate()
    return this
  }

  close() { this.db?.close(); this.db = null }

  async writeAsset(sourceId, filename, buffer) {
    const assetName = `${sourceId}-${safeName(filename)}`
    await fs.writeFile(path.join(this.assetsPath, assetName), buffer)
    return assetName
  }

  assetPath(assetName) {
    if (typeof assetName !== 'string' || !/^[a-zA-Z0-9_-]+-[a-zA-Z0-9._-]+$/.test(assetName) || assetName.length > 255) return null
    return path.join(this.assetsPath, assetName)
  }

  record(topicId, action, detail = '', metadata = null) {
    this.db.prepare('INSERT INTO activity_log VALUES (?, ?, ?, ?, ?, ?)').run(randomUUID(), topicId, action, String(detail).slice(0, 500), metadata ? JSON.stringify(metadata) : null, now())
    this.db.prepare('UPDATE topics SET updated_at = ? WHERE id = ?').run(now(), topicId)
  }

  createTopic({ title, youtubeUrl = null }) {
    const cleanTitle = String(title ?? '').trim().slice(0, 160)
    if (!cleanTitle) throw new Error('A topic name is required')
    const timestamp = now(); const id = randomUUID()
    this.db.prepare('INSERT INTO topics VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, cleanTitle, 'active', timestamp, timestamp, null, null)
    if (youtubeUrl) this.createVideoSource(id, youtubeUrl)
    this.record(id, 'topic_created', cleanTitle)
    return this.getTopic(id)
  }

  listTopics() {
    return this.db.prepare(`SELECT t.*, COALESCE((SELECT COUNT(*) FROM sources s WHERE s.topic_id = t.id), 0) AS source_count,
      COALESCE((SELECT MAX(created_at) FROM activity_log a WHERE a.topic_id = t.id), t.updated_at) AS last_activity
      FROM topics t ORDER BY t.updated_at DESC`).all().map((topic) => ({ ...topic, progress: this.topicProgress(topic.id) }))
  }

  topicProgress(topicId) {
    const sources = this.db.prepare('SELECT kind, page_count, word_count, duration_seconds, progress_percent FROM sources WHERE topic_id = ?').all(topicId)
    if (!sources.length) return 0
    let total = 0; let current = 0
    for (const source of sources) {
      const weight = source.kind === 'video' ? Math.max(60, source.duration_seconds || 0)
        : source.page_count > 0 ? source.page_count * 120 : Math.max(60, (source.word_count || 0) / 200 * 60)
      total += weight; current += weight * Math.max(0, Math.min(100, source.progress_percent || 0)) / 100
    }
    const topic = this.db.prepare('SELECT status FROM topics WHERE id = ?').get(topicId)
    return topic?.status === 'completed' ? 100 : total ? Math.round(current / total * 100) : 0
  }

  getTopic(id) {
    const topic = this.db.prepare('SELECT * FROM topics WHERE id = ?').get(id)
    if (!topic) return null
    const sources = this.db.prepare('SELECT id, kind, name, mime_type AS mimeType, external_url AS externalUrl, youtube_id AS youtubeId, page_count AS pageCount, word_count AS wordCount, duration_seconds AS durationSeconds, progress_percent AS progressPercent, indexed_at AS indexedAt, index_status AS indexStatus, error, created_at AS createdAt FROM sources WHERE topic_id = ? ORDER BY created_at').all(id)
    const rows = (table, order = 'created_at') => this.db.prepare(`SELECT * FROM ${table} WHERE topic_id = ? ORDER BY ${order}`).all(id)
    return {
      ...topic, progress: this.topicProgress(id), sources,
      notes: rows('notes', 'updated_at DESC'), bookmarks: rows('bookmarks'), annotations: rows('annotations').map((row) => ({ ...row, data: safeJson(row.data, null) })),
      strokes: rows('strokes').map((row) => ({ ...row, points: safeJson(row.points, []) })), kanbanCards: rows('kanban_cards', 'position, updated_at'),
      flashcards: rows('flashcards', 'updated_at DESC'), messages: rows('chat_messages'), activity: rows('activity_log', 'created_at DESC').slice(0, 80),
      dailyActivity: this.db.prepare(`SELECT date(created_at / 1000, 'unixepoch', 'localtime') AS date, COUNT(*) AS count
        FROM activity_log WHERE topic_id = ? AND created_at >= ? GROUP BY date ORDER BY date`).all(id, now() - 90 * 24 * 60 * 60 * 1000),
      layout: safeJson(this.db.prepare('SELECT layout FROM layouts WHERE topic_id = ?').get(id)?.layout, null),
    }
  }

  updateTopic(id, update) {
    const topic = this.db.prepare('SELECT * FROM topics WHERE id = ?').get(id)
    if (!topic) return null
    const status = ['active', 'paused', 'completed'].includes(update.status) ? update.status : topic.status
    const title = typeof update.title === 'string' && update.title.trim() ? update.title.trim().slice(0, 160) : topic.title
    const timestamp = now()
    this.db.prepare('UPDATE topics SET title = ?, status = ?, updated_at = ?, paused_at = ?, completed_at = ? WHERE id = ?').run(title, status, timestamp, status === 'paused' ? timestamp : null, status === 'completed' ? timestamp : null, id)
    this.record(id, status === topic.status ? 'topic_updated' : `topic_${status}`, title)
    return this.getTopic(id)
  }

  deleteTopic(id) {
    const topic = this.getTopic(id)
    if (!topic) return false
    const assets = this.db.prepare('SELECT asset_name FROM sources WHERE topic_id = ?').all(id)
    this.db.prepare('DELETE FROM topics WHERE id = ?').run(id)
    for (const { asset_name: assetName } of assets) if (assetName) fs.unlink(this.assetPath(assetName)).catch(() => undefined)
    return true
  }

  createVideoSource(topicId, externalUrl) {
    const youtubeId = videoIdFromUrl(externalUrl)
    if (!youtubeId) throw new Error('Enter a valid YouTube URL')
    const id = randomUUID(); const timestamp = now()
    this.db.prepare('INSERT INTO sources VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, topicId, 'video', 'YouTube video', null, null, externalUrl, youtubeId, null, 0, 0, 0, 0, null, 'ready', null, timestamp, timestamp)
    this.record(topicId, 'video_added', externalUrl)
    return this.getSource(id)
  }

  getSource(id) { return this.db.prepare('SELECT * FROM sources WHERE id = ?').get(id) ?? null }

  addExtractedSource({ topicId, kind, name, mimeType, assetName, extracted }) {
    const id = randomUUID(); const timestamp = now()
    const sourceKind = kind === 'transcript' ? 'transcript' : 'document'
    this.db.prepare('INSERT INTO sources VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, topicId, sourceKind, String(name).slice(0, 240), mimeType ?? null, assetName ?? null, null, null, extracted.text, extracted.pageCount || 0, extracted.wordCount || 0, 0, 0, null, 'indexing', null, timestamp, timestamp)
    this.indexSource(id, extracted.sections)
    this.record(topicId, `${sourceKind}_added`, name, { sourceId: id, words: extracted.wordCount })
    return this.getSource(id)
  }

  indexSource(sourceId, sections = null) {
    const source = this.getSource(sourceId)
    if (!source) throw new Error('Study source not found')
    const timestamp = now()
    try {
      const sourceSections = sections ?? [{ locator: source.kind === 'transcript' ? 'Transcript' : 'Document', text: source.content_text }]
      const write = this.db.transaction(() => {
        this.db.prepare('DELETE FROM chunks WHERE source_id = ?').run(sourceId)
        const insertChunk = this.db.prepare('INSERT INTO chunks (id, topic_id, source_id, kind, title, locator, text, token_count, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        const insertSearch = this.db.prepare('INSERT INTO learning_chunk_search VALUES (?, ?, ?, ?, ?)')
        const insertVector = this.db.prepare('INSERT INTO chunk_vectors VALUES (?, ?, ?)')
        for (const section of sourceSections) for (const text of chunkText(section.text)) {
          const id = randomUUID(); const wordTokens = tokens(text)
          insertChunk.run(id, source.topic_id, sourceId, source.kind, source.name, section.locator, text, wordTokens.length, timestamp)
          insertSearch.run(id, source.topic_id, text, source.name, section.locator ?? '')
          insertVector.run(id, VECTOR_DIMENSIONS, embedding(`${source.name}\n${section.locator ?? ''}\n${text}`))
        }
      })
      write()
      this.db.prepare('UPDATE sources SET index_status = ?, indexed_at = ?, error = NULL, updated_at = ? WHERE id = ?').run('ready', timestamp, timestamp, sourceId)
    } catch (error) {
      this.db.prepare('UPDATE sources SET index_status = ?, error = ?, updated_at = ? WHERE id = ?').run('error', String(error.message).slice(0, 500), timestamp, sourceId)
      throw error
    }
  }

  deleteSource(topicId, sourceId) {
    const source = this.db.prepare('SELECT * FROM sources WHERE id = ? AND topic_id = ?').get(sourceId, topicId)
    if (!source) return false
    this.db.prepare('DELETE FROM sources WHERE id = ?').run(sourceId)
    if (source.asset_name) fs.unlink(this.assetPath(source.asset_name)).catch(() => undefined)
    this.record(topicId, 'source_deleted', source.name)
    return true
  }

  setSourceProgress(topicId, sourceId, percent) {
    const source = this.db.prepare('SELECT * FROM sources WHERE id = ? AND topic_id = ?').get(sourceId, topicId)
    if (!source) return null
    const progress = Math.max(0, Math.min(100, Number(percent) || 0))
    this.db.prepare('UPDATE sources SET progress_percent = ?, updated_at = ? WHERE id = ?').run(progress, now(), sourceId)
    this.record(topicId, 'source_progress', `${source.name}: ${Math.round(progress)}%`, { sourceId, progress })
    return { sourceId, progress, topicProgress: this.topicProgress(topicId) }
  }

  retrieve(topicId, question, { limit = 8 } = {}) {
    const searchTerms = tokens(question).filter((word) => word.length > 2).slice(0, 10)
    const fts = []
    if (searchTerms.length) {
      try {
        const query = searchTerms.map((word) => `${word}*`).join(' OR ')
        fts.push(...this.db.prepare(`SELECT c.*, -bm25(learning_chunk_search) AS score FROM learning_chunk_search JOIN chunks c ON c.id = learning_chunk_search.chunk_id WHERE learning_chunk_search MATCH ? AND c.topic_id = ? ORDER BY score DESC LIMIT 30`).all(query, topicId))
      } catch { /* semantic retrieval still works for unusual input */ }
    }
    const queryVector = embedding(question)
    const semantic = this.db.prepare('SELECT c.*, v.vector FROM chunks c JOIN chunk_vectors v ON v.chunk_id = c.id WHERE c.topic_id = ?').all(topicId)
      .map((row) => ({ ...row, score: cosine(queryVector, row.vector) * 8 }))
      .filter((row) => row.score > 0)
      .sort((left, right) => right.score - left.score).slice(0, 30)
    const combined = new Map()
    for (const row of [...fts, ...semantic]) {
      const prior = combined.get(row.id)
      combined.set(row.id, prior ? { ...row, score: Math.max(prior.score, row.score) } : row)
    }
    const items = [...combined.values()].sort((left, right) => right.score - left.score).slice(0, limit)
    return {
      sections: items.map((item) => ({ title: item.title, content: item.text, locator: item.locator, sourceId: item.source_id, kind: item.kind, score: Number(item.score.toFixed(3)) })),
      retrieval: { strategy: 'SQLite FTS5 + local vectors', candidates: combined.size, returned: items.length },
    }
  }

  saveChat({ topicId, question, answer, citations, provider, model }) {
    const timestamp = now()
    this.db.prepare('INSERT INTO chat_messages VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(randomUUID(), topicId, 'user', question, null, null, null, timestamp)
    this.db.prepare('INSERT INTO chat_messages VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(randomUUID(), topicId, 'assistant', answer, JSON.stringify(citations ?? []), provider ?? null, model ?? null, timestamp)
    this.record(topicId, 'ai_query', question.slice(0, 500), { provider, model, citations: citations?.length ?? 0 })
  }

  indexItem(kind, row) {
    this.db.prepare('DELETE FROM chunks WHERE topic_id = ? AND kind = ? AND owner_id = ?').run(row.topic_id, kind, row.id)
    if (kind === 'note' && !row.is_folder) {
      this.writeItemChunks(row, kind, `Note: ${row.title}`, row.content, 'Notebook')
    }
    if (kind === 'bookmark') {
      this.writeItemChunks(row, kind, `Bookmark: ${row.title}`, row.comment || row.title, row.locator)
    }
    if (kind === 'annotation') {
      this.writeItemChunks(row, kind, `Annotation: ${row.locator || 'Study source'}`, `${row.quote_text || ''}\n${row.comment || ''}`, row.locator)
    }
  }

  writeItemChunks(row, kind, title, text, locator) {
    const chunks = chunkText(text)
    const timestamp = now()
    const insertChunk = this.db.prepare('INSERT INTO chunks (id, topic_id, source_id, kind, title, locator, text, token_count, created_at, owner_id) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)')
    const insertSearch = this.db.prepare('INSERT INTO learning_chunk_search VALUES (?, ?, ?, ?, ?)')
    const insertVector = this.db.prepare('INSERT INTO chunk_vectors VALUES (?, ?, ?)')
    for (const content of chunks) {
      const id = randomUUID()
      insertChunk.run(id, row.topic_id, kind, title, locator, content, tokens(content).length, timestamp, row.id)
      insertSearch.run(id, row.topic_id, content, title, locator ?? '')
      insertVector.run(id, VECTOR_DIMENSIONS, embedding(`${title}\n${content}`))
    }
  }

  saveNote(topicId, value) {
    const timestamp = now(); const id = value.id || randomUUID(); const title = String(value.title || 'Untitled note').slice(0, 160); const content = String(value.content || ''); const isFolder = Number(Boolean(value.is_folder ?? value.isFolder))
    const candidateParent = typeof value.parent_id === 'string' ? value.parent_id : typeof value.parentId === 'string' ? value.parentId : null
    const parentId = candidateParent && candidateParent !== id && this.db.prepare('SELECT id FROM notes WHERE id = ? AND topic_id = ?').get(candidateParent, topicId) ? candidateParent : null
    return this.db.transaction(() => {
      if (value.id) this.db.prepare('UPDATE notes SET title = ?, content = ?, parent_id = ?, is_folder = ?, updated_at = ? WHERE id = ? AND topic_id = ?').run(title, content, parentId, isFolder, timestamp, id, topicId)
      else this.db.prepare('INSERT INTO notes (id, topic_id, title, content, parent_id, is_folder, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, topicId, title, content, parentId, isFolder, timestamp, timestamp)
      const row = this.db.prepare('SELECT * FROM notes WHERE id = ? AND topic_id = ?').get(id, topicId)
      if (!row) return null
      this.indexItem('note', row)
      this.record(topicId, isFolder ? 'folder_saved' : 'note_saved', title, { noteId: id })
      return row
    })()
  }

  deleteNote(topicId, id) {
    const items = this.db.prepare(`WITH RECURSIVE note_tree(id) AS (
      SELECT id FROM notes WHERE id = ? AND topic_id = ?
      UNION
      SELECT notes.id FROM notes JOIN note_tree ON notes.parent_id = note_tree.id WHERE notes.topic_id = ?
    ) SELECT id FROM note_tree`).all(id, topicId, topicId)
    if (!items.length) return false
    const remove = this.db.transaction(() => {
      const statement = this.db.prepare('DELETE FROM notes WHERE id = ? AND topic_id = ?')
      for (const item of items) statement.run(item.id, topicId)
    })
    remove()
    this.record(topicId, 'notes_deleted', id, { count: items.length })
    return true
  }

  deleteItem(table, topicId, id) {
    const result = this.db.prepare(`DELETE FROM ${table} WHERE id = ? AND topic_id = ?`).run(id, topicId)
    if (result.changes) this.record(topicId, `${table}_deleted`, id)
    return Boolean(result.changes)
  }

  saveBookmark(topicId, value) {
    const id = value.id || randomUUID(); const timestamp = now()
    const title = String(value.title || 'Bookmark').slice(0, 160)
    return this.db.transaction(() => {
      if (value.id) this.db.prepare('UPDATE bookmarks SET title = ?, comment = ?, locator = ? WHERE id = ? AND topic_id = ?').run(title, String(value.comment || ''), value.locator || null, id, topicId)
      else this.db.prepare('INSERT INTO bookmarks VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, topicId, value.sourceId || null, title, String(value.comment || ''), value.locator || null, timestamp)
      const row = this.db.prepare('SELECT * FROM bookmarks WHERE id = ? AND topic_id = ?').get(id, topicId)
      if (!row) return null
      this.indexItem('bookmark', row)
      this.record(topicId, 'bookmark_saved', title)
      return row
    })()
  }

  saveAnnotation(topicId, value) {
    const id = value.id || randomUUID(); const timestamp = now(); const data = value.data ? JSON.stringify(value.data) : null
    return this.db.transaction(() => {
      if (value.id) this.db.prepare('UPDATE annotations SET kind = ?, locator = ?, quote_text = ?, comment = ?, color = ?, data = ?, updated_at = ? WHERE id = ? AND topic_id = ?').run(value.kind || 'highlight', value.locator || null, value.quoteText || null, value.comment || '', value.color || null, data, timestamp, id, topicId)
      else this.db.prepare('INSERT INTO annotations VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, topicId, value.sourceId || null, value.kind || 'highlight', value.locator || null, value.quoteText || null, value.comment || '', value.color || null, data, timestamp, timestamp)
      const row = this.db.prepare('SELECT * FROM annotations WHERE id = ? AND topic_id = ?').get(id, topicId)
      if (!row) return null
      this.indexItem('annotation', row)
      this.record(topicId, 'annotation_saved', value.locator || 'Study source')
      return row
    })()
  }

  saveStroke(topicId, value) {
    const id = value.id || randomUUID(); const timestamp = now()
    if (value.id) this.db.prepare('UPDATE strokes SET color = ?, width = ?, points = ?, locator = ? WHERE id = ? AND topic_id = ?').run(value.color || '#0055ff', Number(value.width) || 3, JSON.stringify(value.points || []), value.locator || null, id, topicId)
    else this.db.prepare('INSERT INTO strokes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, topicId, value.sourceId || null, value.surface || 'whiteboard', value.locator || null, value.color || '#0055ff', Number(value.width) || 3, JSON.stringify(value.points || []), timestamp)
    this.record(topicId, 'drawing_saved', value.surface || 'whiteboard')
    return this.db.prepare('SELECT * FROM strokes WHERE id = ?').get(id)
  }

  setLayout(topicId, layout) {
    this.db.prepare('INSERT INTO layouts VALUES (?, ?, ?) ON CONFLICT(topic_id) DO UPDATE SET layout = excluded.layout, updated_at = excluded.updated_at').run(topicId, JSON.stringify(layout), now())
    return layout
  }

  saveKanban(topicId, value) {
    const id = value.id || randomUUID(); const timestamp = now(); const requestedColumn = value.columnName || value.column_name; const column = ['backlog', 'next', 'in_progress', 'review', 'done'].includes(requestedColumn) ? requestedColumn : 'backlog'
    const sourceRef = value.sourceRef || value.source_ref || null
    if (value.id) this.db.prepare('UPDATE kanban_cards SET title = ?, description = ?, column_name = ?, position = ?, source_ref = ?, updated_at = ? WHERE id = ? AND topic_id = ?').run(String(value.title || 'Untitled task').slice(0, 180), String(value.description || ''), column, Number(value.position) || 0, sourceRef, timestamp, id, topicId)
    else this.db.prepare('INSERT INTO kanban_cards VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, topicId, String(value.title || 'Untitled task').slice(0, 180), String(value.description || ''), column, Number(value.position) || 0, sourceRef, timestamp, timestamp)
    this.record(topicId, 'kanban_saved', value.title || 'Untitled task')
    return this.db.prepare('SELECT * FROM kanban_cards WHERE id = ?').get(id)
  }

  saveFlashcard(topicId, value) {
    const id = value.id || randomUUID(); const timestamp = now(); const difficulty = ['beginner', 'intermediate', 'advanced'].includes(value.difficulty) ? value.difficulty : 'intermediate'; const style = ['recall', 'understanding', 'application'].includes(value.learningStyle) ? value.learningStyle : 'recall'
    if (!String(value.front || '').trim() || !String(value.back || '').trim()) throw new Error('Flashcards need both a front and back')
    const sourceRef = value.sourceRef || value.source_ref || null
    if (value.id) this.db.prepare('UPDATE flashcards SET front = ?, back = ?, tags = ?, difficulty = ?, learning_style = ?, source_ref = ?, updated_at = ? WHERE id = ? AND topic_id = ?').run(value.front, value.back, value.tags || '', difficulty, style, sourceRef, timestamp, id, topicId)
    else this.db.prepare('INSERT INTO flashcards (id, topic_id, front, back, tags, difficulty, learning_style, source_ref, generated, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, topicId, value.front, value.back, value.tags || '', difficulty, style, sourceRef, Number(Boolean(value.generated)), timestamp, timestamp)
    this.record(topicId, 'flashcard_saved', value.front.slice(0, 160))
    return this.db.prepare('SELECT * FROM flashcards WHERE id = ?').get(id)
  }

  reviewFlashcard(topicId, id, correct) {
    const timestamp = now()
    const result = this.db.prepare('UPDATE flashcards SET review_count = review_count + 1, correct_count = correct_count + ?, updated_at = ? WHERE id = ? AND topic_id = ?').run(correct ? 1 : 0, timestamp, id, topicId)
    if (!result.changes) return null
    this.record(topicId, 'flashcard_reviewed', correct ? 'correct' : 'needs_review', { flashcardId: id })
    return this.db.prepare('SELECT * FROM flashcards WHERE id = ?').get(id)
  }

  flashcardsCsv(topicId, ids = null) {
    let cards = this.db.prepare('SELECT id, front, back, tags FROM flashcards WHERE topic_id = ? ORDER BY created_at').all(topicId)
    if (Array.isArray(ids) && ids.length) { const selected = new Set(ids); cards = cards.filter((card) => selected.has(card.id)) }
    const cell = (value) => `"${String(value ?? '').replace(/"/g, '""').replace(/\r?\n/g, '<br>')}"`
    return `\uFEFFFront,Back,Tags\r\n${cards.map((card) => [card.front, card.back, card.tags].map(cell).join(',')).join('\r\n')}`
  }

  sourceMaterial(topicId, sourceIds = null, limit = 18_000) {
    let rows = this.db.prepare('SELECT id, name, content_text FROM sources WHERE topic_id = ? AND content_text IS NOT NULL ORDER BY created_at').all(topicId)
    if (Array.isArray(sourceIds) && sourceIds.length) {
      const requested = new Set(sourceIds)
      rows = rows.filter((row) => requested.has(row.id))
    }
    let used = 0
    return rows.map((row) => {
      const remaining = Math.max(0, limit - used)
      const text = String(row.content_text || '').slice(0, remaining)
      used += text.length
      return { sourceId: row.id, name: row.name, text }
    }).filter((row) => row.text)
  }

  activity(topicId) { return this.db.prepare('SELECT * FROM activity_log WHERE topic_id = ? ORDER BY created_at DESC LIMIT 100').all(topicId) }
}

export function selfLearningStoragePath() {
  const root = process.env.SAGEWEAVE_DATA_DIR || process.env.LOCALAPPDATA || process.env.APPDATA || path.join(process.cwd(), '.sageweave')
  return path.join(root, 'SageWeave', 'self-learning')
}
