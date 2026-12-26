import type { Edge, Node } from 'reactflow'
import type { GraphNodeData } from '@/components/ui/GraphCanvas'
import type { IndexedFile } from '@/services/rag/indexer'
import { indexedFileLinks, normalizeGraphPath, type GraphScope } from './scopedGraph'

const MAX_FILES = 48
const MAX_LINKS = 120
const MAX_SYMBOLS = 6

function code(value: string): string {
  const text = value.replace(/[\r\n\t]/g, ' ')
  const fenceLength = Math.max(0, ...Array.from(text.matchAll(/\x60+/g), match => match[0].length)) + 1
  const fence = String.fromCharCode(96).repeat(fenceLength)
  return fence + ' ' + text + ' ' + fence
}

interface AgentContextInput {
  projectName: string
  scope: GraphScope
  focusPath?: string
  files: IndexedFile[]
  nodes: Node<GraphNodeData>[]
  edges: Edge[]
}

export function buildAgentContext({ projectName, scope, focusPath, files, nodes, edges }: AgentContextInput) {
  const byPath = new Map(files.map(file => [normalizeGraphPath(file.path), file]))
  const normalizedFocus = focusPath ? normalizeGraphPath(focusPath) : undefined
  const focus = normalizedFocus && byPath.has(normalizedFocus) ? normalizedFocus : undefined
  const folder = scope ? normalizeGraphPath(scope) : ''
  const scopedPaths = new Set(focus ? [focus] : [...byPath.keys()].filter(path => !folder || path.startsWith(folder + '/')))
  const links = indexedFileLinks(nodes, edges).filter(link => scopedPaths.has(link.sourcePath) || scopedPaths.has(link.targetPath))
  const degree = new Map<string, number>()
  for (const { sourcePath, targetPath } of links) {
    degree.set(sourcePath, (degree.get(sourcePath) ?? 0) + 1)
    degree.set(targetPath, (degree.get(targetPath) ?? 0) + 1)
  }
  const entryPoints = new Set(nodes.filter(node => node.data.category === 'entry' && node.data.path).map(node => normalizeGraphPath(node.data.path ?? '')))
  const paths = [...new Set([...scopedPaths, ...degree.keys()])].filter(path => byPath.has(path))
  const score = (path: string) => path === focus ? 4
    : Number(scopedPaths.has(path)) * 2 + Number(entryPoints.has(path))
  paths.sort((a, b) => score(b) - score(a) || (degree.get(b) ?? 0) - (degree.get(a) ?? 0) || a.localeCompare(b, 'en'))
  const included = paths.slice(0, MAX_FILES)
  const includedPaths = new Set(included)
  const listedLinks = links.filter(link => includedPaths.has(link.sourcePath) && includedPaths.has(link.targetPath)).slice(0, MAX_LINKS)

  const lines = [
    '# Agent context',
    '',
    'Project ' + code(projectName),
    'Scope ' + (focus ? 'file ' + code(focus) + ' and its direct links' : folder ? 'folder ' + code(folder) : 'project'),
    'Index evidence is a snapshot. Resolve paths from the project root and verify relationships and line numbers in source before editing.',
    '',
    '## Files',
    'Listed ' + included.length + ' of ' + paths.length + ' relevant indexed files. Symbols are capped at ' + MAX_SYMBOLS + ' per file.',
  ]
  for (const path of included) {
    const file = byPath.get(path)!
    const symbols = [...file.symbols]
      .sort((a, b) => Number(b.exported) - Number(a.exported) || a.line - b.line)
      .slice(0, MAX_SYMBOLS)
      .map(symbol => code(symbol.name + ':' + symbol.line))
    lines.push('- ' + code(path) + ' · ' + file.language + ' · ' + file.lineCount + ' lines' + (symbols.length ? ' · symbols ' + symbols.join(', ') : ''))
  }
  lines.push('', '## Directed links', 'Listed ' + listedLinks.length + ' of ' + links.length + ' indexed links in scope. Read each row from source to target.')
  for (const link of listedLinks) lines.push('- ' + code(link.sourcePath) + ' ' + link.relation + ' ' + code(link.targetPath))

  const stem = (projectName + (focus ? '-' + focus.split('/').pop() : folder ? '-' + folder.split('/').pop() : ''))
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 90) || 'project'
  return { markdown: lines.join('\n') + '\n', filename: stem + '-agent-context.md' }
}
