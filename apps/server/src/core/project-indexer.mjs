import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

const IGNORED_DIRECTORIES = new Set([
  '.git', '.cache', 'node_modules', '.pnpm', '.venv', 'venv', 'env',
  '__pycache__', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt',
  '.tox', '.eggs', 'target', '.idea', '.vscode',
])

const BINARY_EXTENSIONS = new Set([
  '.7z', '.avi', '.bmp', '.class', '.dll', '.doc', '.docx', '.dylib', '.exe',
  '.gif', '.gz', '.ico', '.jar', '.jpeg', '.jpg', '.lock', '.mp3', '.mp4',
  '.pdf', '.png', '.pyc', '.so', '.tar', '.ttf', '.wasm', '.woff', '.woff2', '.zip',
])

const LANGUAGE_BY_EXTENSION = new Map([
  ['.ts', 'TypeScript'], ['.tsx', 'TypeScript'], ['.mts', 'TypeScript'], ['.cts', 'TypeScript'],
  ['.js', 'JavaScript'], ['.jsx', 'JavaScript'], ['.mjs', 'JavaScript'], ['.cjs', 'JavaScript'],
  ['.py', 'Python'], ['.json', 'JSON'], ['.css', 'CSS'], ['.scss', 'CSS'], ['.less', 'CSS'],
  ['.md', 'Markdown'], ['.go', 'Go'], ['.rs', 'Rust'], ['.java', 'Java'], ['.rb', 'Ruby'],
  ['.c', 'C'], ['.h', 'C'], ['.cpp', 'C++'], ['.cc', 'C++'], ['.hpp', 'C++'],
  ['.swift', 'Swift'], ['.kt', 'Kotlin'], ['.kts', 'Kotlin'], ['.cs', 'C#'],
  ['.sh', 'Shell'], ['.bash', 'Shell'], ['.zsh', 'Shell'], ['.html', 'HTML'], ['.htm', 'HTML'],
  ['.xml', 'XML'], ['.xaml', 'XML'], ['.vue', 'JavaScript'], ['.svelte', 'JavaScript'],
])

const MAX_FILE_BYTES = 5 * 1024 * 1024

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

function asPosix(value) {
  return value.split(path.sep).join('/')
}

function isSensitivePath(relativePath) {
  const basename = path.basename(relativePath).toLowerCase()
  return basename === '.env' || basename.startsWith('.env.') || basename.endsWith('.pem') || basename.endsWith('.key')
}

function isLikelyBinary(buffer) {
  return buffer.includes(0)
}

function parseIgnoreFile(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && !line.startsWith('!'))
}

function matchesIgnoredPattern(relativePath, patterns) {
  const normalized = asPosix(relativePath)
  const basename = path.basename(normalized)
  return patterns.some((pattern) => {
    const cleaned = pattern.replace(/^\//, '')
    if (cleaned.endsWith('/')) return normalized === cleaned.slice(0, -1) || normalized.startsWith(cleaned)
    if (cleaned.startsWith('*.')) return basename.endsWith(cleaned.slice(1))
    return normalized === cleaned || normalized.startsWith(`${cleaned}/`) || basename === cleaned
  })
}

export function detectLanguage(relativePath) {
  return LANGUAGE_BY_EXTENSION.get(path.extname(relativePath).toLowerCase()) ?? 'Other'
}

function extractImports(content, language) {
  const imports = []
  const lines = content.split('\n')
  for (const line of lines) {
    if (language === 'Python') {
      const match = line.match(/^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/)
      if (match) imports.push(match[1] ?? match[2])
      continue
    }
    const esMatch = line.match(/^\s*(?:import(?:[\s\S]*?from\s+)?|export[\s\S]*?from\s+)['"]([^'"]+)['"]|^\s*import[\s\S]*?from\s+['"]([^'"]+)['"]|^\s*const\s+.*?=\s*require\(['"]([^'"]+)['"]\)/)
    const includeMatch = line.match(/^\s*#include\s*[<"]([^>"]+)[>"]/)
    const specifier = esMatch?.[1] ?? esMatch?.[2] ?? esMatch?.[3] ?? includeMatch?.[1]
    if (specifier) imports.push(specifier)
  }
  return [...new Set(imports)]
}

function symbolCandidates(content, language) {
  const candidates = []
  const lines = content.split('\n')
  const patterns = language === 'Python'
    ? [
        { kind: 'class', re: /^\s*class\s+([A-Za-z_]\w*)/ },
        { kind: 'function', re: /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/ },
      ]
    : [
        { kind: 'class', re: /^\s*(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/ },
        { kind: 'interface', re: /^\s*(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/ },
        { kind: 'type', re: /^\s*(?:export\s+)?type\s+([A-Za-z_$][\w$]*)\s*=/ },
        { kind: 'function', re: /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/ },
        { kind: 'function', re: /^\s*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/ },
        { kind: 'const', re: /^\s*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=/ },
      ]

  lines.forEach((line, index) => {
    for (const { kind, re } of patterns) {
      const match = line.match(re)
      if (match) {
        candidates.push({ name: match[1], kind, line: index + 1, exported: /^\s*export\b/.test(line) || (language === 'Python' && !match[1].startsWith('_')) })
        break
      }
    }
  })

  return candidates.map((symbol, index) => ({
    ...symbol,
    endLine: (candidates[index + 1]?.line ?? lines.length + 1) - 1,
  }))
}

export function parseSource(relativePath, content) {
  const language = detectLanguage(relativePath)
  const symbols = symbolCandidates(content, language)
  return { language, imports: extractImports(content, language), symbols }
}

function resolveImport(filePath, specifier, filesByPath, language) {
  if (language === 'Python') {
    const pythonPath = `${specifier.replaceAll('.', '/')}.py`
    return filesByPath.has(pythonPath) ? pythonPath : null
  }
  if (!specifier.startsWith('.')) return null

  const base = path.posix.dirname(filePath)
  const target = path.posix.normalize(path.posix.join(base, specifier))
  const candidates = [
    target,
    ...['.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs', '.py', '.json'].map((extension) => `${target}${extension}`),
    ...['index.ts', 'index.tsx', 'index.js', 'index.mjs', 'index.py'].map((name) => `${target}/${name}`),
  ]
  return candidates.find((candidate) => filesByPath.has(candidate)) ?? null
}

function chunkFile(file, symbols, maxLines = 120, overlap = 20) {
  const lines = file.content.split('\n')
  const chunks = []
  for (let start = 0; start < lines.length; start += maxLines - overlap) {
    const end = Math.min(start + maxLines, lines.length)
    const text = lines.slice(start, end).join('\n')
    chunks.push({
      id: sha256(`${file.path}\0${start + 1}\0${file.sha256}`),
      filePath: file.path,
      ordinal: chunks.length,
      startLine: start + 1,
      endLine: end,
      text,
      tokenCount: Math.ceil(text.length / 4),
      symbols: symbols.filter((symbol) => symbol.line >= start + 1 && symbol.line <= end).map((symbol) => symbol.name),
    })
    if (end === lines.length) break
  }
  return chunks
}

function extractCalls(file, symbols, globalSymbols) {
  const edges = []
  const lines = file.content.split('\n')
  for (const source of symbols) {
    const text = lines.slice(source.line - 1, source.endLine).join('\n')
    const calls = new Set([...text.matchAll(/\b([A-Za-z_$][\w$]*)\s*\(/g)].map((match) => match[1]))
    calls.delete(source.name)
    for (const name of calls) {
      const targets = globalSymbols.get(name) ?? []
      if (targets.length === 1 && targets[0].id !== source.id) {
        edges.push({ sourceId: source.id, targetId: targets[0].id, relation: 'calls', evidence: `${file.path}:${source.line}` })
      }
    }
  }
  return edges
}

export async function scanProject(rootPath) {
  const root = path.resolve(rootPath)
  const rootStat = await fs.stat(root)
  if (!rootStat.isDirectory()) throw new Error('rootPath must point to a directory')

  const ignoreTexts = await Promise.all(['.gitignore', '.aillocalignore'].map(async (name) => {
    try { return await fs.readFile(path.join(root, name), 'utf8') } catch { return '' }
  }))
  const ignorePatterns = ignoreTexts.flatMap(parseIgnoreFile)
  const files = []

  async function walk(directory) {
    const entries = await fs.readdir(directory, { withFileTypes: true })
    for (const entry of entries) {
      const absolutePath = path.join(directory, entry.name)
      const relativePath = asPosix(path.relative(root, absolutePath))
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORIES.has(entry.name) && !matchesIgnoredPattern(`${relativePath}/`, ignorePatterns)) await walk(absolutePath)
        continue
      }
      if (!entry.isFile() || isSensitivePath(relativePath) || matchesIgnoredPattern(relativePath, ignorePatterns)) continue
      if (BINARY_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue

      const stat = await fs.stat(absolutePath)
      if (stat.size > MAX_FILE_BYTES) continue
      const sample = await fs.readFile(absolutePath)
      if (isLikelyBinary(sample.subarray(0, 8192))) continue
      const content = sample.toString('utf8')
      const parsed = parseSource(relativePath, content)
      files.push({
        path: relativePath,
        name: entry.name,
        content,
        sha256: sha256(sample),
        size: stat.size,
        // `Stats.mtimeNs` is only available when callers request bigint stats;
        // preserve the schema's nanosecond field using the universally exposed mtimeMs.
        mtimeNs: String(Math.round(stat.mtimeMs * 1_000_000)),
        lineCount: content.split('\n').length,
        ...parsed,
      })
    }
  }

  await walk(root)
  files.sort((a, b) => a.path.localeCompare(b.path))
  return { root, files }
}

export function buildProjectModel(files) {
  const byPath = new Map(files.map((file) => [file.path, file]))
  const symbols = []
  for (const file of files) {
    file.symbols.forEach((symbol) => {
      symbols.push({
        ...symbol,
        id: sha256(`${file.path}\0${symbol.kind}\0${symbol.name}\0${symbol.line}`),
        filePath: file.path,
      })
    })
  }

  const symbolsByFile = new Map(files.map((file) => [file.path, symbols.filter((symbol) => symbol.filePath === file.path)]))
  const fileEdges = []
  for (const file of files) {
    for (const specifier of file.imports) {
      const targetPath = resolveImport(file.path, specifier, byPath, file.language)
      if (targetPath) fileEdges.push({ sourcePath: file.path, targetPath, relation: 'imports', specifier })
    }
  }

  // Many ecosystems (notably Swift, Kotlin and C#) refer to types without a
  // relative import path. Link a source file to a uniquely named file when its
  // basename appears as an identifier in the source. This adds useful graph
  // relationships without guessing when multiple files share the same name.
  const filesByStem = new Map()
  for (const file of files) {
    const stem = path.posix.basename(file.path, path.posix.extname(file.path))
    if (stem.length < 3) continue
    filesByStem.set(stem, [...(filesByStem.get(stem) ?? []), file])
  }
  const linkedPairs = new Set(fileEdges.map((edge) => `${edge.sourcePath}\0${edge.targetPath}`))
  for (const file of files) {
    const identifiers = new Set([...file.content.matchAll(/\b[A-Za-z_$][\w$]{2,}\b/g)].map((match) => match[0]))
    let referencesAdded = 0
    for (const identifier of identifiers) {
      const targets = filesByStem.get(identifier) ?? []
      if (targets.length !== 1 || targets[0].path === file.path) continue
      const pairKey = `${file.path}\0${targets[0].path}`
      if (linkedPairs.has(pairKey)) continue
      fileEdges.push({ sourcePath: file.path, targetPath: targets[0].path, relation: 'references', specifier: identifier })
      linkedPairs.add(pairKey)
      referencesAdded += 1
      if (referencesAdded >= 50) break
    }
  }

  const globalSymbols = new Map()
  for (const symbol of symbols) globalSymbols.set(symbol.name, [...(globalSymbols.get(symbol.name) ?? []), symbol])
  const symbolEdges = [
    ...symbols.map((symbol) => ({ sourceId: `file:${symbol.filePath}`, targetId: symbol.id, relation: 'defines', evidence: `${symbol.filePath}:${symbol.line}` })),
    ...files.flatMap((file) => extractCalls(file, symbolsByFile.get(file.path) ?? [], globalSymbols)),
  ]

  const chunks = files.flatMap((file) => chunkFile(file, symbolsByFile.get(file.path) ?? []))
  return { files, symbols, chunks, fileEdges, symbolEdges }
}
