import type { Edge, Node } from 'reactflow'
import type { GraphNodeData, Language } from '@/components/ui/GraphCanvas'
import type { ProjectStats } from '@/types/chat'
import type { CodeSymbol, IndexedFile } from './indexer'

import { LOCAL_API_URL as API_BASE } from '@/services/localEndpoints'

interface BackendFile {
  path: string
  name: string
  language: string
  sha256: string
  size: number
  mtimeNs: string
  lineCount: number
  content: string
  imports: string[]
}

interface BackendGraph {
  nodes: Node<GraphNodeData>[]
  edges: Edge[]
}

export interface BackendContextBundle {
  sections: {
    title: string
    priority: number
    score?: number
    reason?: string
    content: string
    tokens: number
    sources: { file: string; startLine: number; endLine: number; chunkId: string }[]
  }[]
  totalTokens: number
  budget: number
  budgetUsedPct: number
  sources: { file: string; startLine: number; endLine: number; chunkId: string }[]
  retrieval?: {
    strategy: string
    queryTerms: string[]
    candidates: number
    returned: number
  }
}

export interface ChatProviderConfig {
  id: 'anthropic' | 'openai' | 'google' | 'mistral' | 'groq' | 'cohere' | 'azure' | 'ollama' | 'custom'
  model?: string | null
  apiKey?: string
  endpoint?: string
}

export interface BackendChatResponse {
  answer: string
  citations: { file: string; startLine: number; endLine: number }[]
  retrieval?: BackendContextBundle['retrieval']
  contextTokens: number
  provider: string
  model: string
  tokens: { input: number; output: number }
  durationMs: number
  generationId: string | null
  cache: { hit: boolean; kind: 'exact' | null }
}

export type AnalysisType = 'architecture' | 'performance' | 'security' | 'quality' | 'dependencies' | 'documentation' | 'onboarding'
export type AnalysisVerbosity = 'concise' | 'guided' | 'detailed'

export interface BackendAnalysis {
  id: string
  prompt?: string
  question?: string
  content: string
  model: string
  provider: string
  audienceLevel: string
  inputTokens: number
  outputTokens: number
  durationMs: number
  title: string
  analysisType: AnalysisType
  verbosity?: AnalysisVerbosity | null
  feedback: null | 'up' | 'down'
  artifactPath: string
  createdAt: number
  accessedAt: number | null
  accessCount: number
  target: string | null
}

export interface BackendHistoryEntry {
  id: string
  assetType: 'analysis' | 'graph' | 'chat' | 'explain' | 'explorer' | 'git' | 'tracking'
  action: string
  generationId: string | null
  query: string
  result: string
  model: string
  provider: string
  status: 'success' | 'error' | 'stopped'
  inputTokens: number
  outputTokens: number
  durationMs: number
  metadata: Record<string, unknown> | null
  createdAt: number
  logCategory: 'tracking'
}

export type BackendGitChangeKind = 'untracked' | 'conflicted' | 'added' | 'deleted' | 'renamed' | 'copied' | 'type-changed' | 'modified'

export interface BackendGitChange {
  path: string
  displayPath: string
  originalPath: string | null
  indexStatus: string
  worktreeStatus: string
  staged: boolean
  unstaged: boolean
  kind: BackendGitChangeKind
  label: string
  status: string
}

export interface BackendGitOverview {
  repository: {
    isRepository: boolean
    rootPath?: string
    activeRoot: string
    scopePath?: string | null
    name?: string
    gitVersion?: string
  }
  branch: null | {
    head: string | null
    oid: string | null
    upstream: string | null
    ahead: number
    behind: number
    detached: boolean
    initial: boolean
  }
  summary: null | {
    total: number
    staged: number
    unstaged: number
    untracked: number
    conflicts: number
    added: number
    modified: number
    deleted: number
    renamed: number
  }
  changes: BackendGitChange[]
  readOnly: true
  refreshedAt?: number
}

export interface BackendGitCommit {
  hash: string
  shortHash: string
  author: string
  authorEmail?: string
  authoredAt: string
  parents: string[]
  decorations: string[]
  subject: string
  body?: string
  files?: { status: string; path: string; originalPath: string | null }[]
}

export interface BackendGitRefs {
  branches: { name: string; ref: string; shortHash: string; upstream: string; updatedAt: string; subject: string; type: 'local' | 'remote' }[]
  tags: { name: string; shortHash: string; createdAt: string; subject: string }[]
  stashes: { reference: string; hash: string; createdAt: string; message: string; subject: string }[]
  remotes: { name: string; fetchUrl: string | null; pushUrl: string | null }[]
}

export interface BackendGitDiff {
  path: string
  mode: 'working' | 'staged' | 'head' | 'untracked'
  content: string
  truncated: boolean
  isUntracked: boolean
}

export interface BackendGitBlameLine {
  hash: string
  originalLine: number
  line: number
  author: string
  authorTime: number
  summary: string
  content: string
}

export interface BackendRagStatus {
  rootPath: string
  indexedAt: number | null
  files: number
  chunks: number
  symbols: number
  fileEdges: number
  symbolEdges: number
  databasePath: string
  databaseBytes: number
  generations: number
  generationAccesses: number
  retrieval: string
  embeddings: string
}

function normalizeLanguage(language: string): Language {
  return [
    'TypeScript', 'JavaScript', 'JSON', 'Python', 'CSS', 'Markdown',
    'Swift', 'Kotlin', 'Go', 'Rust', 'Java', 'Ruby', 'C', 'C++',
    'C#', 'Shell', 'HTML', 'XML', 'Other',
  ].includes(language)
    ? language as Language
    : 'Other'
}

function symbolsFromContent(content: string): CodeSymbol[] {
  const symbols: CodeSymbol[] = []
  content.split('\n').forEach((line, index) => {
    const match = line.match(/^(?:\s*export\s+)?\s*(?:async\s+)?(?:function|class|interface|type|const)\s+([A-Za-z_$][\w$]*)/)
    if (!match) return
    const kind = line.includes('class') ? 'class'
      : line.includes('interface') ? 'interface'
      : line.includes('type') ? 'type'
      : line.includes('const') ? 'const'
      : 'function'
    symbols.push({ name: match[1], kind, line: index + 1, exported: /^\s*export\b/.test(line) })
  })
  return symbols
}

function toIndexedFile(file: BackendFile): IndexedFile {
  return {
    id: `file:${file.path}`,
    path: file.path,
    name: file.name,
    content: file.content,
    language: normalizeLanguage(file.language),
    sizeBytes: file.size,
    lineCount: file.lineCount,
    symbols: symbolsFromContent(file.content),
    imports: file.imports,
    exports: [],
  }
}

function statsFromFiles(files: IndexedFile[], indexedAt: number): ProjectStats {
  const totalLines = files.reduce((total, file) => total + file.lineCount, 0)
  const linesByLanguage = new Map<string, number>()
  files.forEach((file) => linesByLanguage.set(file.language, (linesByLanguage.get(file.language) ?? 0) + file.lineCount))
  const colors: Record<string, string> = { TypeScript: '#3178C6', JavaScript: '#F7DF1E', Python: '#3572A5', JSON: '#CBCB41', CSS: '#563D7C', Other: '#ADADAD' }
  const fullText = files.map((file) => file.content).join('\n').toLowerCase()
  const techStack = [
    fullText.includes('react') && 'React',
    files.some((file) => file.language === 'TypeScript') && 'TypeScript',
    fullText.includes('vite') && 'Vite',
    fullText.includes('fastify') && 'Fastify',
    fullText.includes('fastapi') && 'FastAPI',
  ].filter(Boolean) as string[]
  return {
    totalFiles: files.length,
    sourceLines: totalLines > 1000 ? `${(totalLines / 1000).toFixed(1)}k` : String(totalLines),
    languages: [...linesByLanguage.entries()].map(([name, count]) => ({ name, pct: totalLines ? Math.round((count / totalLines) * 100) : 0, color: colors[name] ?? colors.Other })),
    techStack,
    indexingStatus: 'complete',
    indexingProgress: 100,
    lastIndexed: new Date(indexedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  }
}

async function request<T>(pathname: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${pathname}`, init)
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null
    throw new Error(body?.error ?? `Backend request failed (${response.status})`)
  }
  return response.json() as Promise<T>
}

/** Ask the local server to open the operating system's folder browser. */
export async function chooseBackendProjectFolder(): Promise<{ name: string; path: string } | null> {
  const result = await request<{ folder: { name: string; path: string } | null }>('/api/project/choose-folder', {
    method: 'POST',
  })
  return result.folder
}

function rootQuery(rootPath: string, extra = '') {
  return `?rootPath=${encodeURIComponent(rootPath)}${extra}`
}

/**
 * Ticks `onProgress` from `from` toward `to` at `intervalMs` intervals,
 * advancing by roughly (to - from) / steps each tick. Returns a cancel fn.
 */
function tickProgress(
  from: number,
  to: number,
  onProgress: (pct: number) => void,
  intervalMs = 600,
): () => void {
  let current = from
  // We move ~70% of the remaining gap each tick so it decelerates naturally
  const id = setInterval(() => {
    current += (to - current) * 0.18
    onProgress(Math.min(Math.round(current), to - 1)) // never reach `to` until real completion
  }, intervalMs)
  return () => clearInterval(id)
}

export async function indexBackendProject(rootPath: string, onProgress?: (progress: number) => void): Promise<{
  files: IndexedFile[]
  graphNodes: Node<GraphNodeData>[]
  graphEdges: Edge[]
  stats: ProjectStats
}> {
  onProgress?.(18)

  // Tick progress from 18 → 60 while the backend indexes the project (slow POST)
  const stopIndexTick = onProgress
    ? tickProgress(18, 60, onProgress)
    : () => undefined

  let indexed: { indexedAt: number }
  try {
    indexed = await request<{ indexedAt: number }>('/api/project/index', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rootPath }),
    })
  } finally {
    stopIndexTick()
  }

  onProgress?.(62)

  // Tick progress from 62 → 88 while fetching files + graph in parallel
  const stopFetchTick = onProgress
    ? tickProgress(62, 88, onProgress)
    : () => undefined

  let fileResponse: { files: BackendFile[] }
  let graph: BackendGraph
  try {
    ;[fileResponse, graph] = await Promise.all([
      request<{ files: BackendFile[] }>(`/api/files${rootQuery(rootPath, '&includeContent=true')}`),
      request<BackendGraph>(`/api/graph${rootQuery(rootPath, '&layer=file')}`),
    ])
  } finally {
    stopFetchTick()
  }

  onProgress?.(90)
  const files = fileResponse.files.map(toIndexedFile)
  onProgress?.(100)
  return { files, graphNodes: graph.nodes, graphEdges: graph.edges, stats: statsFromFiles(files, indexed.indexedAt) }
}

export async function retrieveBackendContext(rootPath: string, question: string, targetPath?: string): Promise<BackendContextBundle> {
  return request<BackendContextBundle>('/api/context/retrieve', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rootPath, question, targetPath, budget: 4000 }),
  })
}

export async function chatWithBackend(input: {
  rootPath: string
  question: string
  targetPath?: string
  history?: { role: 'user' | 'assistant'; content: string }[]
  provider?: ChatProviderConfig | null
  audienceLevel?: 'junior' | 'mid' | 'senior' | 'expert'
  selection?: { file: string; startLine: number; endLine: number; text: string }
  intent?: 'chat' | 'explain'
  persist?: boolean
}, signal?: AbortSignal): Promise<BackendChatResponse> {
  return request<BackendChatResponse>('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal,
  })
}

export async function listBackendAnalyses(rootPath: string): Promise<BackendAnalysis[]> {
  return (await request<{ analyses: BackendAnalysis[] }>(`/api/analyses${rootQuery(rootPath)}`)).analyses
}

export async function createBackendAnalysis(input: {
  rootPath: string
  type: AnalysisType
  prompt: string
  targetPath?: string
  verbosity?: AnalysisVerbosity
  provider?: ChatProviderConfig | null
  audienceLevel?: 'junior' | 'mid' | 'senior' | 'expert'
}): Promise<{ analysis: BackendAnalysis; cache: { hit: boolean; kind: 'exact' | null } }> {
  return request('/api/analyses', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  })
}

export async function setBackendAnalysisFeedback(
  rootPath: string,
  id: string,
  feedback: null | 'up' | 'down',
): Promise<BackendAnalysis> {
  return (await request<{ analysis: BackendAnalysis }>(`/api/analyses/${encodeURIComponent(id)}/feedback`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rootPath, feedback }),
  })).analysis
}

export async function deleteBackendAnalysis(rootPath: string, id: string): Promise<void> {
  await request(`/api/analyses/${encodeURIComponent(id)}${rootQuery(rootPath)}`, { method: 'DELETE' })
}

export async function downloadBackendAnalysis(rootPath: string, analysis: BackendAnalysis): Promise<void> {
  const response = await fetch(`${API_BASE}/api/analyses/${encodeURIComponent(analysis.id)}/export${rootQuery(rootPath)}`)
  if (!response.ok) throw new Error(`Could not export analysis (${response.status})`)
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `analysis-${analysis.analysisType}-${analysis.id.slice(0, 8)}.md`
  anchor.click()
  URL.revokeObjectURL(url)
}

export async function listBackendHistory(rootPath: string): Promise<BackendHistoryEntry[]> {
  return (await request<{ history: BackendHistoryEntry[] }>(`/api/history${rootQuery(rootPath)}`)).history
}

export async function recordBackendHistory(input: {
  rootPath: string
  assetType: BackendHistoryEntry['assetType']
  action: string
  query: string
  resultPreview?: string
  model?: string
  provider?: string
  status: BackendHistoryEntry['status']
  durationMs?: number
  metadata?: Record<string, unknown>
}): Promise<void> {
  await request('/api/history', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  })
}

export async function deleteBackendHistoryEntry(rootPath: string, id: string): Promise<void> {
  await request(`/api/history/${encodeURIComponent(id)}${rootQuery(rootPath)}`, { method: 'DELETE' })
}

export async function getBackendGitOverview(rootPath: string): Promise<BackendGitOverview> {
  return request<BackendGitOverview>(`/api/git/overview${rootQuery(rootPath)}`)
}

export async function listBackendGitCommits(rootPath: string, limit = 80): Promise<BackendGitCommit[]> {
  return (await request<{ commits: BackendGitCommit[] }>(`/api/git/commits${rootQuery(rootPath, `&limit=${limit}`)}`)).commits
}

export async function getBackendGitCommit(rootPath: string, revision: string): Promise<BackendGitCommit> {
  return (await request<{ commit: BackendGitCommit }>(`/api/git/commits/${encodeURIComponent(revision)}${rootQuery(rootPath)}`)).commit
}

export async function getBackendGitRefs(rootPath: string): Promise<BackendGitRefs> {
  return request<BackendGitRefs>(`/api/git/refs${rootQuery(rootPath)}`)
}

export async function getBackendGitDiff(
  rootPath: string,
  filePath: string,
  mode: 'working' | 'staged' | 'head',
): Promise<BackendGitDiff> {
  return (await request<{ diff: BackendGitDiff }>(`/api/git/diff${rootQuery(rootPath, `&path=${encodeURIComponent(filePath)}&mode=${mode}`)}`)).diff
}

export async function listBackendGitFileHistory(rootPath: string, filePath: string, limit = 50): Promise<BackendGitCommit[]> {
  return (await request<{ commits: BackendGitCommit[] }>(`/api/git/file-history${rootQuery(rootPath, `&path=${encodeURIComponent(filePath)}&limit=${limit}`)}`)).commits
}

export async function getBackendGitBlame(rootPath: string, filePath: string, start = 1, end = 200): Promise<BackendGitBlameLine[]> {
  return (await request<{ blame: { lines: BackendGitBlameLine[] } }>(`/api/git/blame${rootQuery(rootPath, `&path=${encodeURIComponent(filePath)}&start=${start}&end=${end}`)}`)).blame.lines
}

export async function getBackendRagStatus(rootPath: string): Promise<BackendRagStatus> {
  return request<BackendRagStatus>(`/api/rag/status${rootQuery(rootPath)}`)
}

export async function listOllamaModels(): Promise<string[]> {
  const response = await request<{ models: string[] }>('/api/providers/ollama/models')
  return response.models
}

export async function backendHealth(): Promise<boolean> {
  try {
    const response = await request<{ status: string }>('/health')
    return response.status === 'ok'
  } catch {
    return false
  }
}
