import { MarkerType, type Edge, type Node } from 'reactflow'
import type { GraphEdgeData, GraphEdgeMode, GraphNodeData } from '@/components/ui/GraphCanvas'

export type GraphScope = string | null

export interface ScopedGraph {
  nodes: Node<GraphNodeData>[]
  edges: Edge<GraphEdgeData>[]
  label: string
  parentScope: GraphScope
  folderCount: number
  fileCount: number
}

export function filterGraphLinks(
  nodes: Node<GraphNodeData>[],
  edges: Edge<GraphEdgeData>[],
  mode: GraphEdgeMode,
  linkedOnly: boolean,
  selectedId: string | null,
) {
  const nodeIds = new Set(nodes.map(node => node.id))
  const candidates = edges.filter(edge => nodeIds.has(edge.source) && nodeIds.has(edge.target))
  const structural = candidates.filter(edge => edge.data?.kind === 'contains')
  const dependencies = candidates.filter(edge => edge.data?.kind !== 'contains')
  const chosen = mode === 'local' ? dependencies.filter(edge => edge.data?.local) : dependencies

  if (linkedOnly) {
    const focus = selectedId ? nodes.find(node => node.id === selectedId) : undefined
    const eligible = mode === 'structure' || (mode === 'all' && focus?.data.kind === 'scope') ? structural : chosen
    const connections = selectedId ? eligible.filter(edge => edge.source === selectedId || edge.target === selectedId) : eligible
    const linkedIds = new Set(connections.flatMap(edge => [edge.source, edge.target]))
    const overview = nodes.length === 1 && nodes[0].data.kind === 'folder'
    return {
      edges: connections,
      nodes: overview ? nodes : nodes
        .filter(node => linkedIds.has(node.id) || node.id === focus?.id)
        .map(node => node.data.contents ? { ...node, data: { ...node.data, contents: undefined } } : node),
    }
  }

  const visibleEdges = mode === 'structure' ? structural : mode === 'all' ? candidates : chosen
  const portals = new Set(visibleEdges.flatMap(edge => [edge.source, edge.target]))
  return { edges: visibleEdges, nodes: nodes.filter(node => node.data.kind !== 'portal' || portals.has(node.id)) }
}

export const normalizeGraphPath = (value: string) => value.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+|\/+$/g, '')
const parent = (value: string) => {
  const normalized = normalizeGraphPath(value)
  const index = normalized.lastIndexOf('/')
  return index === -1 ? '' : normalized.slice(0, index)
}
const basename = (value: string) => normalizeGraphPath(value).split('/').filter(Boolean).pop() ?? value
const isDescendant = (value: string, scope: string) => !scope || value.startsWith(`${scope}/`) || value === scope

function directChild(path: string, scope: string) {
  const normalized = normalizeGraphPath(path)
  const prefix = scope ? `${scope}/` : ''
  const remainder = normalized.slice(prefix.length)
  return remainder.split('/')[0] ?? remainder
}

function nodePosition(index: number, total: number, yOffset = 90) {
  const columns = Math.max(2, Math.min(4, Math.ceil(Math.sqrt(total || 1))))
  return { x: 90 + (index % columns) * 280, y: yOffset + Math.floor(index / columns) * 250 }
}

function immediateContents(folderPath: string, files: Node<GraphNodeData>[]) {
  const items = new Map<string, { name: string; path: string; kind: 'file' | 'folder' }>()
  const prefix = folderPath ? `${folderPath}/` : ''
  files.forEach((file) => {
    const filePath = normalizeGraphPath(file.data.path ?? '')
    if (folderPath && !filePath.startsWith(prefix)) return
    const remainder = filePath.slice(prefix.length)
    if (!remainder) return
    const firstPart = remainder.split('/')[0]
    const isFolder = remainder.includes('/')
    const itemPath = folderPath ? `${folderPath}/${firstPart}` : firstPart
    items.set(itemPath, { name: firstPart, path: itemPath, kind: isFolder ? 'folder' : 'file' })
  })
  return [...items.values()].sort((a, b) => a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'folder' ? -1 : 1)
}

function folderNode(folderPath: string, files: Node<GraphNodeData>[], index: number, total: number, yOffset = 90): Node<GraphNodeData> {
  const children = folderPath
    ? files.filter((file) => normalizeGraphPath(file.data.path ?? '').startsWith(`${folderPath}/`))
    : files
  const lines = children.reduce((sum, child) => sum + (child.data.lines ?? 0), 0)
  const contents = immediateContents(folderPath, files)
  return {
    id: `folder:${folderPath || '__root__'}`,
    type: 'file',
    position: nodePosition(index, total, yOffset),
    data: {
      id: `folder:${folderPath || '__root__'}`,
      label: folderPath ? basename(folderPath) : 'Project Core',
      path: folderPath,
      kind: 'folder',
      category: folderPath ? 'module' : 'entry',
      language: 'Other',
      complexity: children.some((child) => child.data.complexity === 'High') ? 'High' : children.some((child) => child.data.complexity === 'Medium') ? 'Medium' : 'Low',
      size: `${children.length} file${children.length === 1 ? '' : 's'}`,
      lines,
      imports: [],
      importedBy: [],
      contents,
      languages: [...new Set(children.map((child) => child.data.language))],
      categories: [...new Set(children.map((child) => child.data.category))],
      complexities: [...new Set(children.map((child) => child.data.complexity))],
      fileCount: children.length,
      folderCount: contents.filter((item) => item.kind === 'folder').length,
    },
  }
}

function portalNode(targetPath: string, position: { x: number; y: number }, navigationTarget: string): Node<GraphNodeData> {
  return {
    id: `portal:${targetPath}`,
    type: 'file',
    position,
    data: {
      id: `portal:${targetPath}`,
      label: `↗ ${basename(targetPath)}`,
      path: targetPath,
      navigationTarget,
      kind: 'portal',
      category: 'config',
      language: 'Other',
      complexity: 'Low',
      size: 'outside this view',
      imports: [],
      importedBy: [],
      linkCount: 0,
    },
  }
}

export function indexedFileLinks(nodes: Node<GraphNodeData>[], edges: Edge[]) {
  const paths = new Map<string, string>()
  for (const node of nodes) {
    if (!node.data.path) continue
    const path = normalizeGraphPath(node.data.path)
    paths.set(node.id, path)
    paths.set('file:' + path, path)
  }

  return edges.flatMap((edge) => {
    const sourcePath = paths.get(edge.source)
    const targetPath = paths.get(edge.target)
    if (!sourcePath || !targetPath || sourcePath === targetPath) return []
    const relation = (edge as Edge & { relation?: string }).relation ?? 'imports'
    return [{ sourcePath, targetPath, relation: relation === 'references' ? 'references' as const : 'imports' as const }]
  })
}

/**
 * Produces a progressive graph. Overview is a single project-core folder;
 * each deeper level exposes only immediate folders/files. Cross-scope imports
 * terminate on right-edge portal nodes that navigate to their destination.
 */
export function buildScopedGraph(
  allNodes: Node<GraphNodeData>[],
  allEdges: Edge[],
  scope: GraphScope,
  projectName: string,
): ScopedGraph {
  // Normalize all file paths; only nodes with a path participate
  const files = allNodes
    .filter((node) => !!node.data.path)
    .map((node) => ({ ...node, data: { ...node.data, path: normalizeGraphPath(node.data.path ?? '') } }))

  if (scope === null) {
    const root = folderNode('', files, 0, 1)
    root.data.label = projectName || 'Project Core'
    return { nodes: [root], edges: [], label: 'Project Core', parentScope: null, folderCount: 1, fileCount: files.length }
  }

  const currentScope = normalizeGraphPath(scope)
  const visibleFiles = files.filter((file) => parent(file.data.path ?? '') === currentScope)
  const folderPaths = [...new Set(
    files
      .filter((file) => isDescendant(file.data.path ?? '', currentScope) && parent(file.data.path ?? '') !== currentScope)
      .map((file) => currentScope
        ? `${currentScope}/${directChild(file.data.path ?? '', currentScope)}`
        : directChild(file.data.path ?? '', currentScope),
      ),
  )].sort()

  const directNodeCount = folderPaths.length + visibleFiles.length
  const folders = folderPaths.map((folderPath, index) =>
    folderNode(folderPath, files, index, directNodeCount, 280),
  )

  // Assign stable path-based IDs so edges can always resolve against them
  const fileNodes = visibleFiles.map((file, index) => ({
    ...file,
    id: `file:${file.data.path}`,
    position: nodePosition(folderPaths.length + index, directNodeCount, 280),
    data: { ...file.data, id: `file:${file.data.path}`, kind: 'file' as const },
  }))

  const scopeAnchor = folderNode(currentScope, files, 0, 1)
  scopeAnchor.id = `scope:${currentScope || '__root__'}`
  scopeAnchor.position = { x: Math.max(90, ((Math.min(4, Math.max(2, Math.ceil(Math.sqrt(directNodeCount || 1)))) - 1) * 280) / 2 + 90), y: 20 }
  scopeAnchor.data = {
    ...scopeAnchor.data,
    id: scopeAnchor.id,
    label: currentScope ? basename(currentScope) : projectName || 'Project root',
    kind: 'scope',
    navigationTarget: currentScope ? parent(currentScope) : null,
  }

  const contentNodes = [...folders, ...fileNodes]
  const nodes = [scopeAnchor, ...contentNodes]

  const visibleTargetFor = (filePath: string): string | null => {
    if (!isDescendant(filePath, currentScope)) return null
    if (parent(filePath) === currentScope) return 'file:' + filePath
    const child = directChild(filePath, currentScope)
    return 'folder:' + (currentScope ? currentScope + '/' : '') + child
  }

  const edgeMap = new Map<string, Edge<GraphEdgeData>>()
  const portals = new Map<string, Node<GraphNodeData>>()
  const columns = Math.max(2, Math.min(4, Math.ceil(Math.sqrt(directNodeCount || 1))))
  const portalX = 90 + columns * 280 + 56
  const rowTops = new Map(contentNodes.map(node => [node.id, node.position.y]))

  const getPortal = (path: string) => {
    const folder = parent(path)
    const portalPath = folder || path
    let existing = portals.get(portalPath)
    if (!existing) {
      existing = portalNode(portalPath, { x: portalX, y: 250 + portals.size * 82 }, folder)
      portals.set(portalPath, existing)
    }
    existing.data.linkCount = (existing.data.linkCount ?? 0) + 1
    return existing.id
  }

  for (const { sourcePath, targetPath, relation } of indexedFileLinks(allNodes, allEdges)) {
    const visibleSource = visibleTargetFor(sourcePath)
    const visibleTarget = visibleTargetFor(targetPath)
    if (visibleSource === visibleTarget) continue

    const external = !visibleSource || !visibleTarget
    const source = visibleSource ?? getPortal(sourcePath)
    const target = visibleTarget ?? getPortal(targetPath)
    const id = ['link', source, target].join('|')
    const references = relation === 'references'
    if (edgeMap.has(id) && references) continue

    const stroke = external ? 'var(--color-blue)' : references ? 'var(--color-bronze)' : 'var(--color-ink-muted)'
    edgeMap.set(id, {
      id, source, target, type: 'wiring',
      style: { stroke, strokeWidth: references ? 1.5 : 1.8, strokeDasharray: external ? '5 4' : undefined },
      markerEnd: { type: MarkerType.ArrowClosed, width: 15, height: 15, color: stroke },
      data: {
        kind: references ? 'reference' : 'import',
        local: parent(sourcePath) === currentScope && parent(targetPath) === currentScope,
        navigationTarget: external ? parent(visibleSource ? targetPath : sourcePath) : undefined,
        sourceRowY: rowTops.get(source),
      },
    })
  }

  const spineX = 90 + Math.floor(columns / 2) * 280 - 24
  const containmentEdges: Edge<GraphEdgeData>[] = contentNodes.map(node => ({
    id: 'contains:' + node.id,
    source: scopeAnchor.id,
    target: node.id,
    type: 'wiring',
    style: { stroke: 'var(--color-graph-wire)', strokeWidth: 1.5, opacity: 0.68 },
    data: { kind: 'contains', spineX },
  }))

  return {
    nodes: [...nodes, ...portals.values()],
    edges: [...containmentEdges, ...edgeMap.values()],
    label: currentScope || 'Project root',
    parentScope: currentScope ? parent(currentScope) : null,
    folderCount: folders.length,
    fileCount: fileNodes.length,
  }
}
