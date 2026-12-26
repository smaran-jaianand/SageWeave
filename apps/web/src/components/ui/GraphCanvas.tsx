import { useRef, useEffect, useMemo, useState } from 'react'
import ReactFlow, {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  useNodesState,
  useReactFlow,
  ReactFlowProvider,
  BaseEdge,
  type EdgeProps,
  Node,
  Edge,
  NodeTypes,
  Handle,
  Position,
  NodeProps,
  MarkerType,
} from 'reactflow'
import 'reactflow/dist/style.css'
import {
  FileCode2, FileJson, Settings2, Database, Lock,
  FileText, Layers, Package, FolderOpen, ArrowUpRight,
  type LucideIcon,
} from 'lucide-react'
import { getFolderTheme } from '@/services/folderTheme'

/* ── Types ─────────────────────────────────────────── */
export type NodeCategory = 'entry' | 'module' | 'config' | 'database' | 'auth' | 'util' | 'test'
export type Complexity   = 'Low' | 'Medium' | 'High'
export type GraphEdgeMode = 'dependencies' | 'local' | 'structure' | 'all'
export type Language     =
  | 'TypeScript' | 'JavaScript' | 'JSON' | 'Python' | 'CSS' | 'Markdown'
  | 'Swift' | 'Kotlin' | 'Go' | 'Rust' | 'Java' | 'Ruby' | 'C' | 'C++'
  | 'C#' | 'Shell' | 'HTML' | 'XML' | 'Other'

export interface GraphContentItem {
  name: string
  path: string
  kind: 'file' | 'folder'
}

export interface GraphNodeData {
  id:         string
  label:      string
  path?:      string
  kind?:      'file' | 'folder' | 'scope' | 'portal'
  navigationTarget?: string | null
  category:   NodeCategory
  language:   Language
  complexity: Complexity
  size:       string
  imports:    string[]
  importedBy: string[]
  lines?:     number
  folder?:    string
  contents?:  GraphContentItem[]
  languages?: Language[]
  categories?: NodeCategory[]
  complexities?: Complexity[]
  fileCount?: number
  folderCount?: number
  linkCount?: number
}

export interface GraphEdgeData {
  kind?: 'import' | 'reference' | 'contains' | 'call' | 'type'
  local?: boolean
  spineX?: number
  sourceRowY?: number
  navigationTarget?: string
}

/* ── Category → visual config ────────────────────── */
const CATEGORY_ICONS: Record<NodeCategory, LucideIcon> = {
  entry: Layers,
  module: FileCode2,
  config: Settings2,
  database: Database,
  auth: Lock,
  util: FileText,
  test: Package,
}

const COMPLEXITY_COLORS: Record<Complexity, string> = {
  Low:    '#16A34A',
  Medium: '#C29F60',
  High:   '#E63B2E',
}

const LANGUAGE_ICONS: Record<Language, LucideIcon> = {
  TypeScript:  FileCode2,
  JavaScript:  FileCode2,
  JSON:        FileJson,
  Python:      FileCode2,
  CSS:         FileText,
  Markdown:    FileText,
  Swift:       FileCode2,
  Kotlin:      FileCode2,
  Go:          FileCode2,
  Rust:        FileCode2,
  Java:        FileCode2,
  Ruby:        FileCode2,
  C:           FileCode2,
  'C++':       FileCode2,
  'C#':        FileCode2,
  Shell:       FileCode2,
  HTML:        FileCode2,
  XML:         FileCode2,
  Other:       FileText,
}

/* ── Portal Node — viewport-edge ghost indicator ── */
function PortalNode({ data, selected }: NodeProps<GraphNodeData>) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        border: selected ? '2px solid var(--color-signal)' : '1px dashed var(--color-blue)',
        borderRadius: 6,
        background: 'var(--color-paper-bright)',
        padding: '6px 10px',
        fontFamily: 'var(--font-mono)',
        cursor: 'pointer',
        transition: 'background 0.15s',
        minWidth: 100,
        maxWidth: 160,
      }}
      title={`Jump to: ${data.navigationTarget ?? data.path}`}
    >
      <Handle type="target" position={Position.Left}  style={{ background: 'var(--color-blue)', width: 7, height: 7, border: '1px solid var(--color-paper)', top: '38%' }} />
      <Handle type="source" position={Position.Left}  style={{ background: 'var(--color-blue)', width: 7, height: 7, border: '1px solid var(--color-paper)', top: '68%' }} />
      <ArrowUpRight size={13} strokeWidth={2.5} color="var(--color-blue)" style={{ flexShrink: 0 }} />
      <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'var(--color-blue)', wordBreak: 'break-all' }}>
        {data.label}
      </span>
      {(data.linkCount ?? 0) > 1 && (
        <span style={{ fontSize: 8, color: 'var(--color-blue)', opacity: 0.7, whiteSpace: 'nowrap' }}>{data.linkCount} links</span>
      )}
    </div>
  )
}

/* ── Folder Node ──────────────────────────────────── */
function FolderNode({ data, selected }: NodeProps<GraphNodeData>) {
  const isRoot = data.category === 'entry'
  const folderTheme = getFolderTheme(data.path || data.label)
  const visibleContents = data.contents?.slice(0, 5) ?? []
  const remainingContents = Math.max(0, (data.contents?.length ?? 0) - visibleContents.length)
  return (
    <div
      className={selected ? 'graph-card is-selected' : 'graph-card'}
      style={{
        minWidth: 190,
        maxWidth: 230,
        cursor: 'pointer',
        transition: 'box-shadow 0.12s, border-color 0.12s',
        fontFamily: 'var(--font-mono)',
      }}
    >
      <Handle type="target" position={Position.Top}    style={{ background: 'var(--color-ink-muted)', width: 7, height: 7, border: '1px solid var(--color-paper)' }} />
      <Handle type="source" position={Position.Bottom} style={{ background: 'var(--color-ink-muted)', width: 7, height: 7, border: '1px solid var(--color-paper)' }} />

      {/* Top strip */}
      <div className={isRoot ? 'graph-card-label is-root' : 'graph-card-label'} style={{ padding: '4px 10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 8, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--color-ink)' }}>
          {isRoot ? 'PROJECT ROOT' : folderTheme.label}
        </span>
        <ArrowUpRight size={9} strokeWidth={2.5} color="var(--color-ink-muted)" style={{ opacity: 0.6 }} />
      </div>

      {/* Body */}
      <div style={{ padding: '10px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <FolderOpen size={20} strokeWidth={1.8} color={isRoot ? 'var(--color-signal)' : folderTheme.color} />
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-ink)', wordBreak: 'break-all', lineHeight: 1.25 }}>
            {data.label}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span style={{ fontSize: 9, color: 'var(--color-ink-muted)', whiteSpace: 'nowrap' }}>
              {data.fileCount ?? data.size} {data.fileCount !== undefined ? `file${data.fileCount === 1 ? '' : 's'}` : ''}
            </span>
            {data.folderCount !== undefined && (
              <span style={{ display: 'flex', alignItems: 'center', gap: 3, fontSize: 9, color: isRoot ? 'var(--color-signal)' : folderTheme.color, whiteSpace: 'nowrap' }}>
                <FolderOpen size={9} strokeWidth={2} />
                {data.folderCount} folder{data.folderCount === 1 ? '' : 's'}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            <div style={{ width: 6, height: 6, borderRadius: '50%', background: COMPLEXITY_COLORS[data.complexity] ?? '#ADADAD' }} />
            <span style={{ fontSize: 9, color: 'var(--color-ink-muted)' }}>{data.complexity}</span>
          </div>
        </div>
        {visibleContents.length > 0 && (
          <div style={{ marginTop: 8, borderTop: '1px solid var(--color-outline)', paddingTop: 6, display: 'flex', flexDirection: 'column', gap: 3 }}>
            {visibleContents.map((item) => (
              <div key={item.path} style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }} title={item.path}>
                {item.kind === 'folder'
                  ? <FolderOpen size={9} strokeWidth={2} color={isRoot ? 'var(--color-signal)' : getFolderTheme(item.path).color} style={{ flexShrink: 0 }} />
                  : <FileText size={9} strokeWidth={2} color={'var(--color-ink-muted)'} style={{ flexShrink: 0 }} />
                }
                <span style={{ color: 'var(--color-ink)', fontSize: 8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item.name}
                </span>
              </div>
            ))}
            {remainingContents > 0 && (
              <span style={{ color: 'var(--color-ink-muted)', fontSize: 8 }}>
                +{remainingContents} more item{remainingContents === 1 ? '' : 's'}
              </span>
            )}
          </div>
        )}
        {/* Click hint */}
        <div style={{ marginTop: 6, borderTop: '1px solid var(--color-outline)', paddingTop: 5 }}>
          <span style={{ fontSize: 8, color: 'var(--color-ink-muted)', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
            Double-click to open →
          </span>
        </div>
      </div>
    </div>
  )
}

/* ── File Node ─────────────────────────────────────── */
function FileNode({ data, selected }: NodeProps<GraphNodeData>) {
  // Defensive fallbacks — backend may send unknown category/language values
  const Icon     = CATEGORY_ICONS[data.category] ?? FileCode2
  const LangIcon = LANGUAGE_ICONS[data.language] ?? FileText
  const isEntry  = data.category === 'entry'

  return (
    <div
      className={selected ? 'graph-card is-selected' : 'graph-card'}
      style={{
        minWidth:  120,
        maxWidth:  160,
        cursor:    'pointer',
        transition: 'box-shadow 0.12s, border-color 0.12s',
        fontFamily: 'var(--font-mono)',
      }}
    >
      <Handle type="target" position={Position.Top}    style={{ background: 'var(--color-ink-muted)', width: 7, height: 7, border: '1px solid var(--color-paper)' }} />
      <Handle type="source" position={Position.Bottom} style={{ background: 'var(--color-ink-muted)', width: 7, height: 7, border: '1px solid var(--color-paper)' }} />

      {/* Category badge strip */}
      <div className={isEntry ? 'graph-card-label is-root' : 'graph-card-label'} style={{ padding: '3px 10px' }}>
        <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--color-ink)' }}>
          {data.category}
        </span>
      </div>

      {/* Body */}
      <div style={{ padding: '10px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <Icon size={18} strokeWidth={1.8} color={isEntry ? 'var(--color-signal)' : 'var(--color-ink)'} />
          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--color-ink)', wordBreak: 'break-all', lineHeight: 1.3 }}>
            {data.label}
          </span>
        </div>

        {/* Meta row */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <LangIcon size={10} strokeWidth={2} color={'var(--color-ink-muted)'} />
            <span style={{ fontSize: 9, color: 'var(--color-ink-muted)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              {data.language}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            <div style={{ width: 6, height: 6, borderRadius: '50%', background: COMPLEXITY_COLORS[data.complexity] ?? '#ADADAD' }} />
            <span style={{ fontSize: 9, color: 'var(--color-ink-muted)' }}>{data.complexity}</span>
          </div>
        </div>

        {/* Size */}
        <div style={{ marginTop: 6, borderTop: '1px solid var(--color-outline)', paddingTop: 6 }}>
          <span style={{ fontSize: 9, color: 'var(--color-ink-muted)' }}>{data.size}</span>
          {data.lines && (
            <span style={{ fontSize: 9, color: 'var(--color-ink-muted)', marginLeft: 8 }}>
              {data.lines} lines
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

/* ── Dispatcher: routes to folder, portal, or file node ── */
function GraphNode(props: NodeProps<GraphNodeData>) {
  try {
    if (props.data.kind === 'portal') return <PortalNode {...props} />
    if (props.data.kind === 'folder' || props.data.kind === 'scope') return <FolderNode {...props} />
    return <FileNode {...props} />
  } catch {
    // Hard fallback — render a plain label so one bad node can't crash the whole canvas
    return (
      <div style={{ border: '2px solid #E63B2E', background: '#fff', padding: '8px 12px', fontFamily: 'monospace', fontSize: 10 }}>
        <Handle type="target" position={Position.Top} />
        <Handle type="source" position={Position.Bottom} />
        {props.data.label}
      </div>
    )
  }
}

const NODE_TYPES: NodeTypes = { file: GraphNode }

/* ── Default graph data ──────────────────────────── */
function WiringEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, style, markerEnd }: EdgeProps<GraphEdgeData>) {
  const fromPortal = sourcePosition === Position.Left
  const toPortal = targetPosition === Position.Left
  const rowChannel = data?.sourceRowY === undefined ? sourceY : data.sourceRowY + 218
  const exitY = fromPortal ? sourceY : Math.max(sourceY + 16, Math.min(sourceY + 144, rowChannel))
  const entryY = toPortal ? targetY : targetY - 22
  const towardTarget = targetX < sourceX - 60 ? -1 : 1
  const nextRowInSameColumn = !fromPortal && !toPortal && entryY >= exitY
    && Math.abs(targetX - sourceX) < 16 && targetY - sourceY < 170
  const lane = data?.spineX ?? (nextRowInSameColumn ? sourceX
    : fromPortal ? sourceX - 28
    : toPortal ? targetX - 28
    : sourceX + towardTarget * 132)
  const path = `M ${sourceX} ${sourceY} V ${exitY} H ${lane} V ${entryY} H ${targetX} V ${targetY}`
  return <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} />
}

const EDGE_TYPES = { wiring: WiringEdge }

/* ── FitViewOnChange — must live inside ReactFlow tree ── */
function FitViewOnChange({ scopeKey }: { scopeKey: string }) {
  const { fitView } = useReactFlow()
  const prevKey = useRef(scopeKey)
  useEffect(() => {
    if (prevKey.current !== scopeKey) {
      prevKey.current = scopeKey
      // Small delay so nodes are laid out before fitting
      const t = setTimeout(() => fitView({ padding: 0.22, duration: 420 }), 60)
      return () => clearTimeout(t)
    }
  }, [scopeKey, fitView])
  return null
}

/* ── Props ──────────────────────────────────────── */
interface GraphCanvasProps {
  nodes:           Node<GraphNodeData>[]
  edges:           Edge<GraphEdgeData>[]
  onNodeSelect:    (node: GraphNodeData | null, inspect?: boolean) => void
  onNodeOpen:      (node: GraphNodeData) => void
  selectedId?:     string
  linksPinned:     boolean
  highlightedIds?: Set<string>
  onNavigate?:     (path: string | null) => void
  scopeKey?:       string
}

/* ── Inner canvas (inside ReactFlowProvider) ─────── */
function InnerGraphCanvas({
  nodes:        initialNodes,
  edges:        initialEdges,
  onNodeSelect,
  onNodeOpen,
  selectedId,
  linksPinned,
  highlightedIds,
  onNavigate,
  scopeKey = '',
}: GraphCanvasProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes)
  const [hoveredId, setHoveredId] = useState<string | null>(null)

  useEffect(() => {
    setNodes(previous => {
      const previousPositions = new Map(previous.map(node => [node.id, node.position]))
      return initialNodes.map(node => ({
        ...node,
        position: previousPositions.get(node.id) ?? node.position,
        selected: node.id === selectedId,
        style: {
          ...node.style,
          opacity: node.id === selectedId || !highlightedIds || highlightedIds.has(node.id) ? 1 : 0.16,
          transition: 'opacity 0.22s ease',
        },
      }))
    })
  }, [selectedId, highlightedIds, initialNodes, setNodes])
  const focusId = !linksPinned && hoveredId && initialNodes.some(node => node.id === hoveredId) ? hoveredId : null
  const shownEdges = useMemo(() => initialEdges.map(edge => ({
    ...edge,
    hidden: focusId !== null && edge.source !== focusId && edge.target !== focusId,
    style: edge.source === selectedId || edge.target === selectedId
      ? { ...edge.style, stroke: 'var(--color-signal)', opacity: 1 }
      : focusId ? { ...edge.style, opacity: 1 } : edge.style,
  })), [initialEdges, focusId, selectedId])

  return (
    <div className="w-full h-full graph-grid">
      <ReactFlow
        nodes={nodes}
        edges={shownEdges}
        onNodesChange={changes => {
          const selection = changes.find(change => change.type === 'select' && change.selected)
          if (selection?.type === 'select') {
            const node = nodes.find(item => item.id === selection.id)
            if (node) onNodeSelect(node.data)
          }
          onNodesChange(changes.filter(change => change.type !== 'select'))
        }}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        nodesConnectable={false}
        onNodeMouseEnter={(_event, node) => setHoveredId(node.id)}
        onNodeMouseLeave={() => setHoveredId(null)}
        onPaneMouseLeave={() => setHoveredId(null)}
        onNodeClick={(event, node) => onNodeSelect(node.data, event.shiftKey)}
        onNodeDoubleClick={(_event, node) => onNodeOpen(node.data)}
        onPaneClick={() => onNodeSelect(null)}
        onEdgeClick={(_event, edge) => {
          const target = (edge.data as { navigationTarget?: string } | undefined)?.navigationTarget
          if (target !== undefined) onNavigate?.(target)
        }}
        fitView
        fitViewOptions={{ padding: 0.22 }}
        zoomOnScroll={true}
        panOnScroll={false}
        zoomOnPinch={true}
        zoomOnDoubleClick={false}
        minZoom={0.15}
        maxZoom={3}
        defaultEdgeOptions={{
          type: 'smoothstep',
          markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: 'var(--color-ink)' },
        }}
        proOptions={{ hideAttribution: true }}
      >
        <FitViewOnChange scopeKey={scopeKey} />
        <Background
          variant={BackgroundVariant.Dots}
          gap={24}
          size={1}
          color="rgb(var(--ink-muted-rgb) / 26%)"
        />
        <Controls
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            background: 'var(--color-paper-bright)',
            border: '1px solid var(--color-outline)',
            borderRadius: 6,
            boxShadow: 'var(--shadow-raised)',
          }}
        />
        <MiniMap
          nodeColor={(n) => {
            const d = n.data as GraphNodeData
            if (n.id === selectedId) return 'var(--color-signal)'
            if (d?.kind === 'portal' || d?.category === 'database') return 'var(--color-blue)'
            if (d?.kind === 'folder' || d?.category === 'entry') return 'var(--color-ink-muted)'
            if (d?.category === 'auth') return 'var(--color-bronze)'
            if (d?.category === 'test') return 'var(--color-red)'
            return 'var(--color-paper-muted)'
          }}
          style={{
            background: 'var(--color-paper-bright)',
            border: '1px solid var(--color-outline)',
            borderRadius: 6,
          }}
          maskColor="rgb(var(--ink-rgb) / 8%)"
        />
      </ReactFlow>
    </div>
  )
}

/* ── Public export — wraps with ReactFlowProvider ── */
export function GraphCanvas(props: GraphCanvasProps) {
  return (
    <ReactFlowProvider>
      <InnerGraphCanvas {...props} />
    </ReactFlowProvider>
  )
}
