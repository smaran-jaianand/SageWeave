import type { Node, Edge } from 'reactflow'
import type { GraphNodeData, NodeCategory, Language, Complexity } from '@/components/ui/GraphCanvas'
import type { ProjectStats } from '@/types/chat'

export interface IndexedFile {
  id: string
  path: string
  name: string
  content: string
  language: Language
  sizeBytes: number
  lineCount: number
  symbols: CodeSymbol[]
  imports: string[]
  exports: string[]
}

export interface CodeSymbol {
  name: string
  kind: 'function' | 'class' | 'interface' | 'type' | 'const' | 'module'
  line: number
  exported: boolean
}

export interface RAGChunk {
  id: string
  fileId: string
  filePath: string
  startLine: number
  endLine: number
  text: string
  symbols: string[]
  tokens: number
}

export interface IndexResult {
  stats: ProjectStats
  files: IndexedFile[]
  chunks: RAGChunk[]
  graphNodes: Node<GraphNodeData>[]
  graphEdges: Edge[]
}

// ── Language detector ──────────────────────────────────────────────────────────
export function detectLanguage(filename: string): Language {
  const ext = filename.split('.').pop()?.toLowerCase()
  switch (ext) {
    case 'ts':
    case 'tsx':
      return 'TypeScript'
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
      return 'JavaScript'
    case 'py':
      return 'Python'
    case 'json':
      return 'JSON'
    case 'css':
    case 'scss':
    case 'less':
      return 'CSS'
    case 'md':
      return 'Markdown'
    case 'swift':
      return 'Swift'
    case 'kt':
    case 'kts':
      return 'Kotlin'
    case 'go':
      return 'Go'
    case 'rs':
      return 'Rust'
    case 'java':
      return 'Java'
    case 'rb':
      return 'Ruby'
    case 'c':
    case 'h':
      return 'C'
    case 'cpp':
    case 'cc':
    case 'hpp':
      return 'C++'
    case 'cs':
      return 'C#'
    case 'sh':
    case 'bash':
    case 'zsh':
      return 'Shell'
    case 'html':
    case 'htm':
      return 'HTML'
    case 'xml':
    case 'xaml':
      return 'XML'
    default:
      return 'Other'
  }
}

export const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: '#3178C6',
  JavaScript: '#F7DF1E',
  Python: '#3572A5',
  JSON: '#CBCB41',
  CSS: '#563D7C',
  Markdown: '#083fa1',
  Swift: '#F05138',
  Kotlin: '#A97BFF',
  Go: '#00ADD8',
  Rust: '#DEA584',
  Java: '#B07219',
  Ruby: '#701516',
  C: '#555555',
  'C++': '#F34B7D',
  'C#': '#178600',
  Shell: '#89E051',
  HTML: '#E34C26',
  XML: '#0060AC',
  Other: '#ADADAD',
}

// ── Symbol and import parser (fast AST-like regex scanner) ────────────────────
export function parseSourceFile(content: string, language: Language): {
  symbols: CodeSymbol[]
  imports: string[]
  exports: string[]
} {
  const symbols: CodeSymbol[] = []
  const imports: string[] = []
  const exports: string[] = []
  const lines = content.split('\n')

  lines.forEach((line, idx) => {
    const lineNum = idx + 1
    const trimmed = line.trim()

    // Imports
    // e.g. import { x } from './utils' or import * as y from 'react'
    const importMatch = trimmed.match(/import\s+(?:(?:{[^}]+}|\*\s+as\s+[\w$]+|[\w$]+)\s+from\s+)?['"]([^'"]+)['"]/)
    if (importMatch) {
      imports.push(importMatch[1])
    }

    // Python imports
    const pyImportMatch = trimmed.match(/(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/)
    if (pyImportMatch && language === 'Python') {
      imports.push(pyImportMatch[1] || pyImportMatch[2])
    }

    // Functions
    const fnMatch = trimmed.match(/(?:export\s+)?(?:async\s+)?function\s+([a-zA-Z0-9_$]+)/)
    if (fnMatch) {
      symbols.push({
        name: fnMatch[1],
        kind: 'function',
        line: lineNum,
        exported: trimmed.startsWith('export'),
      })
    }

    // Arrow functions / const declarations
    const constFnMatch = trimmed.match(/(?:export\s+)?const\s+([a-zA-Z0-9_$]+)\s*=\s*(?:async\s*)?\(/)
    if (constFnMatch) {
      symbols.push({
        name: constFnMatch[1],
        kind: 'function',
        line: lineNum,
        exported: trimmed.startsWith('export'),
      })
    }

    // Classes
    const classMatch = trimmed.match(/(?:export\s+)?(?:abstract\s+)?class\s+([a-zA-Z0-9_$]+)/)
    if (classMatch) {
      symbols.push({
        name: classMatch[1],
        kind: 'class',
        line: lineNum,
        exported: trimmed.startsWith('export'),
      })
    }

    // Interfaces / Types
    const ifaceMatch = trimmed.match(/(?:export\s+)?interface\s+([a-zA-Z0-9_$]+)/)
    if (ifaceMatch) {
      symbols.push({
        name: ifaceMatch[1],
        kind: 'interface',
        line: lineNum,
        exported: trimmed.startsWith('export'),
      })
    }

    const typeMatch = trimmed.match(/(?:export\s+)?type\s+([a-zA-Z0-9_$]+)\s*=/)
    if (typeMatch) {
      symbols.push({
        name: typeMatch[1],
        kind: 'type',
        line: lineNum,
        exported: trimmed.startsWith('export'),
      })
    }

    // Python def / class
    if (language === 'Python') {
      const pyDef = trimmed.match(/^def\s+([a-zA-Z0-9_]+)/)
      if (pyDef) {
        symbols.push({ name: pyDef[1], kind: 'function', line: lineNum, exported: !pyDef[1].startsWith('_') })
      }
      const pyClass = trimmed.match(/^class\s+([a-zA-Z0-9_]+)/)
      if (pyClass) {
        symbols.push({ name: pyClass[1], kind: 'class', line: lineNum, exported: true })
      }
    }
  })

  return { symbols, imports, exports }
}

// ── Chunk generator for RAG ───────────────────────────────────────────────────
export function chunkFile(file: IndexedFile, maxLines = 40): RAGChunk[] {
  const lines = file.content.split('\n')
  const chunks: RAGChunk[] = []
  let currentStart = 0

  while (currentStart < lines.length) {
    const end = Math.min(currentStart + maxLines, lines.length)
    const chunkText = lines.slice(currentStart, end).join('\n')
    const chunkSymbols = file.symbols
      .filter((s) => s.line >= currentStart + 1 && s.line <= end)
      .map((s) => s.name)

    chunks.push({
      id: `${file.id}-chunk-${chunks.length}`,
      fileId: file.id,
      filePath: file.path,
      startLine: currentStart + 1,
      endLine: end,
      text: chunkText,
      symbols: chunkSymbols,
      tokens: Math.ceil(chunkText.length / 4),
    })

    currentStart += maxLines - 5 // 5 lines overlap
    if (currentStart >= lines.length - 5) break
  }

  return chunks
}

// ── Graph Builder ─────────────────────────────────────────────────────────────
export function buildGraphFromFiles(files: IndexedFile[]): { nodes: Node<GraphNodeData>[]; edges: Edge[] } {
  const nodes: Node<GraphNodeData>[] = []
  const edges: Edge[] = []

  const fileMap = new Map<string, IndexedFile>()
  files.forEach((f) => {
    fileMap.set(f.path, f)
    fileMap.set(f.name, f)
  })

  // Position layout grid
  const cols = Math.max(3, Math.ceil(Math.sqrt(files.length)))
  const spacingX = 280
  const spacingY = 190

  files.forEach((file, index) => {
    const row = Math.floor(index / cols)
    const col = index % cols

    // Determine category
    let category: NodeCategory = 'module'
    const lowerPath = file.path.toLowerCase()
    if (lowerPath.includes('main') || lowerPath.includes('index') || lowerPath.includes('app')) {
      category = 'entry'
    } else if (lowerPath.includes('config') || lowerPath.includes('setting') || lowerPath.endsWith('.json')) {
      category = 'config'
    } else if (lowerPath.includes('auth') || lowerPath.includes('security') || lowerPath.includes('jwt')) {
      category = 'auth'
    } else if (lowerPath.includes('db') || lowerPath.includes('schema') || lowerPath.includes('model') || lowerPath.includes('sql')) {
      category = 'database'
    } else if (lowerPath.includes('util') || lowerPath.includes('helper') || lowerPath.includes('lib')) {
      category = 'util'
    } else if (lowerPath.includes('test') || lowerPath.includes('spec')) {
      category = 'test'
    }

    // Determine complexity
    let complexity: Complexity = 'Low'
    if (file.lineCount > 300 || file.symbols.length > 12) {
      complexity = 'High'
    } else if (file.lineCount > 100 || file.symbols.length > 5) {
      complexity = 'Medium'
    }

    // Resolve dependencies
    const resolvedImports: string[] = []
    file.imports.forEach((imp) => {
      const impClean = imp.replace(/^\.\//, '').replace(/^\.\.\//, '')
      for (const target of fileMap.values()) {
        if (target.path !== file.path && (target.path.includes(impClean) || target.name.startsWith(impClean))) {
          resolvedImports.push(target.name)
          break
        }
      }
    })

    const sizeStr = file.sizeBytes < 1024
      ? `${file.sizeBytes} B`
      : `${(file.sizeBytes / 1024).toFixed(1)} KB`

    const nodeData: GraphNodeData = {
      id: file.id,
      label: file.name,
      path: file.path,
      kind: 'file',
      category,
      language: file.language,
      complexity,
      size: sizeStr,
      lines: file.lineCount,
      folder: file.path.includes('/') ? file.path.substring(0, file.path.lastIndexOf('/')) : undefined,
      imports: Array.from(new Set(resolvedImports)),
      importedBy: [],
    }

    nodes.push({
      id: file.id,
      type: 'file',
      position: { x: 80 + col * spacingX, y: 60 + row * spacingY },
      data: nodeData,
    })
  })

  // Populate importedBy and generate Edges
  nodes.forEach((sourceNode) => {
    sourceNode.data.imports.forEach((impName) => {
      const targetNode = nodes.find((n) => n.data.label === impName)
      if (targetNode && targetNode.id !== sourceNode.id) {
        targetNode.data.importedBy.push(sourceNode.data.label)

        const edgeColor = sourceNode.data.category === 'database' ? '#0055FF'
          : sourceNode.data.category === 'auth' ? '#C29F60'
          : sourceNode.data.category === 'test' ? '#E63B2E'
          : '#1A1A1A'

        edges.push({
          id: `edge-${sourceNode.id}-${targetNode.id}`,
          source: sourceNode.id,
          target: targetNode.id,
          type: 'smoothstep',
          style: { stroke: edgeColor, strokeWidth: 1.8 },
          label: 'imports',
          labelStyle: { fontSize: 8, fontFamily: 'JetBrains Mono', fill: '#747878' },
        })
      }
    })
  })

  return { nodes, edges }
}

// ── Default starter files for newly initialized projects ───────────────────────
export function getStarterProjectFiles(projectName: string): { path: string; content: string }[] {
  return [
    {
      path: 'src/main.ts',
      content: `import { createServer } from './server'
import { config } from './config'
import { logger } from './utils/logger'

export async function bootstrap() {
  logger.info(\`Starting \${config.appName} on port \${config.port}...\`)
  const server = createServer(config)
  await server.listen()
  logger.info('System initialized and ready for requests.')
}

bootstrap().catch((err) => {
  logger.error('Fatal boot error', err)
})`,
    },
    {
      path: 'src/server.ts',
      content: `import { authMiddleware } from './middleware/auth'
import { dbPool } from './db/pool'
import { AppConfig } from './config'

export interface ServerInstance {
  listen: () => Promise<void>
  close: () => Promise<void>
}

export function createServer(config: AppConfig): ServerInstance {
  return {
    async listen() {
      await dbPool.connect()
      console.log(\`HTTP server listening on \${config.port}\`)
    },
    async close() {
      await dbPool.disconnect()
    },
  }
}`,
    },
    {
      path: 'src/config.ts',
      content: `export interface AppConfig {
  appName: string
  port: number
  env: 'development' | 'production' | 'test'
  jwtSecret: string
}

export const config: AppConfig = {
  appName: '${projectName || 'SageWeave Project'}',
  port: 8080,
  env: 'development',
  jwtSecret: 'super-secure-local-secret',
}`,
    },
    {
      path: 'src/middleware/auth.ts',
      content: `import { config } from '../config'

export interface UserSession {
  userId: string
  role: 'admin' | 'user' | 'guest'
}

export function authMiddleware(authHeader?: string): UserSession | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null
  }
  const token = authHeader.substring(7)
  return token ? { userId: 'usr_01', role: 'admin' } : null
}`,
    },
    {
      path: 'src/db/pool.ts',
      content: `export const dbPool = {
  connected: false,
  async connect() {
    this.connected = true
    console.log('Database pool connected.')
  },
  async disconnect() {
    this.connected = false
    console.log('Database pool disconnected.')
  },
  async query(sql: string) {
    return [{ id: 1, query: sql, status: 'ok' }]
  },
}`,
    },
    {
      path: 'src/utils/logger.ts',
      content: `export const logger = {
  info: (msg: string, ...args: unknown[]) => console.log(\`[INFO] \${msg}\`, ...args),
  warn: (msg: string, ...args: unknown[]) => console.warn(\`[WARN] \${msg}\`, ...args),
  error: (msg: string, ...args: unknown[]) => console.error(\`[ERR]  \${msg}\`, ...args),
}`,
    },
    {
      path: 'package.json',
      content: `{
  "name": "${(projectName || 'project').toLowerCase().replace(/\s+/g, '-')}",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "tsx src/main.ts",
    "build": "tsc"
  },
  "dependencies": {
    "typescript": "^5.5.0"
  }
}`,
    },
  ]
}

// ── Main Indexer Runner ────────────────────────────────────────────────────────
export async function runProjectIndexing(
  rawFiles: { path: string; content: string }[],
  onProgress?: (pct: number) => void
): Promise<IndexResult> {
  const files: IndexedFile[] = []
  let totalLines = 0
  const langCounter = new Map<string, number>()

  onProgress?.(10)

  rawFiles.forEach((raw, i) => {
    const filename = raw.path.split('/').pop() || raw.path
    const language = detectLanguage(filename)
    const { symbols, imports, exports } = parseSourceFile(raw.content, language)
    const lineCount = raw.content.split('\n').length
    const sizeBytes = new TextEncoder().encode(raw.content).length

    totalLines += lineCount
    langCounter.set(language, (langCounter.get(language) || 0) + lineCount)

    files.push({
      id: `file-${i}-${filename}`,
      path: raw.path,
      name: filename,
      content: raw.content,
      language,
      sizeBytes,
      lineCount,
      symbols,
      imports,
      exports,
    })
  })

  onProgress?.(40)

  // Chunk all files for RAG
  const allChunks: RAGChunk[] = []
  files.forEach((f) => {
    const fileChunks = chunkFile(f)
    allChunks.push(...fileChunks)
  })

  onProgress?.(70)

  // Generate Knowledge Graph
  const { nodes: graphNodes, edges: graphEdges } = buildGraphFromFiles(files)

  onProgress?.(90)

  // Calculate language distribution
  const languages: { name: string; pct: number; color: string }[] = []
  for (const [lang, count] of langCounter.entries()) {
    const pct = totalLines > 0 ? Math.round((count / totalLines) * 100) : 0
    languages.push({
      name: lang,
      pct,
      color: LANGUAGE_COLORS[lang] || '#ADADAD',
    })
  }

  // Detect tech stacks
  const techStack: string[] = []
  const fullText = rawFiles.map((r) => r.content).join(' ')
  if (fullText.includes('react') || fullText.includes('useState')) techStack.push('React')
  if (fullText.includes('typescript') || files.some((f) => f.language === 'TypeScript')) techStack.push('TypeScript')
  if (fullText.includes('vite')) techStack.push('Vite')
  if (fullText.includes('fastapi') || fullText.includes('python')) techStack.push('FastAPI')
  if (fullText.includes('express') || fullText.includes('createServer')) techStack.push('Node.js')

  const now = new Date()
  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  const stats: ProjectStats = {
    totalFiles: files.length,
    sourceLines: totalLines > 1000 ? `${(totalLines / 1000).toFixed(1)}k` : `${totalLines}`,
    languages,
    techStack,
    indexingStatus: 'complete',
    indexingProgress: 100,
    lastIndexed: timeStr,
  }

  onProgress?.(100)

  return {
    stats,
    files,
    chunks: allChunks,
    graphNodes,
    graphEdges,
  }
}
