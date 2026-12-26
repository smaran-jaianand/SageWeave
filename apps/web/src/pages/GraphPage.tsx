import { useState, useMemo, useCallback, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import {
  GraphCanvas,
  GraphNodeData,
  NodeCategory,
  Language,
  Complexity,
  GraphEdgeMode,
} from '@/components/ui/GraphCanvas'
import { useProject } from '@/context/ProjectContext'
import { useProjectScopedState } from '@/hooks/useProjectScopedState'
import { buildScopedGraph, filterGraphLinks, normalizeGraphPath, type GraphScope } from '@/services/graph/scopedGraph'
import { buildAgentContext } from '@/services/graph/agentContext'
import { getFolderTheme } from '@/services/folderTheme'
import {
  X, ChevronRight,
  Search, Filter, GitBranch, Layers,
  FileCode2, Database, Lock, Settings2, FileText, Package,
  Circle, AlertCircle, CheckCircle,
  ArrowUpRight, ArrowDownLeft, FolderOpen, Home,
  List, Info, FileDown, Link2,
  type LucideIcon,
} from 'lucide-react'
import type { Edge } from 'reactflow'

/* ── Complexity pill ───────────────────────────── */
const COMPLEXITY_CONFIG: Record<Complexity, { label: string; color: string; bg: string; icon: LucideIcon }> = {
  Low:    { label: 'Low',    color: 'var(--color-signal)', bg: 'var(--color-signal-soft)', icon: CheckCircle },
  Medium: { label: 'Medium', color: 'var(--color-bronze)', bg: 'rgb(var(--bronze-rgb) / 12%)', icon: AlertCircle },
  High:   { label: 'High',   color: 'var(--color-red)', bg: 'rgb(var(--red-rgb) / 12%)', icon: Circle },
}

const CATEGORY_LABELS: Record<NodeCategory, { icon: LucideIcon, label: string }> = {
  entry:    { icon: Layers,    label: 'Entry Point' },
  module:   { icon: FileCode2, label: 'Module'      },
  config:   { icon: Settings2, label: 'Config'      },
  database: { icon: Database,  label: 'Database'    },
  auth:     { icon: Lock,      label: 'Auth'        },
  util:     { icon: FileText,  label: 'Utility'     },
  test:     { icon: Package,   label: 'Test'        },
}

/* ── Edge legend ───────────────────────────────── */
const EDGE_LEGEND = [
  { color: 'var(--color-graph-wire)', label: 'Contains', width: 1.5, dash: false },
  { color: 'var(--color-ink-muted)', label: 'Imports', width: 2.6, dash: false },
  { color: 'var(--color-bronze)', label: 'References', width: 2.4, dash: false },
  { color: 'var(--color-blue)', label: 'Cross-folder', width: 2, dash: true },
]

type LinkPin = {
  scope: GraphScope
  nodeId: string | null
  mode: GraphEdgeMode
  category: NodeCategory | 'all'
  language: Language | 'all'
  complexity: Complexity | 'all'
}

/* ── Helpers ───────────────────────────────────── */
function blastRadius(nodeId: string, edges: Edge[]): Set<string> {
  const affected = new Set<string>([nodeId])
  edges.forEach((e) => {
    if (e.source === nodeId) affected.add(e.target)
    if (e.target === nodeId) affected.add(e.source)
  })
  return affected
}

/* ── Breadcrumb component ──────────────────────── */
function ScopeBreadcrumb({
  scope,
  projectName,
  onNavigate,
}: {
  scope: GraphScope
  projectName: string
  onNavigate: (s: GraphScope) => void
}) {
  // Build segments from scope string
  const segments = useMemo<{ label: string; scope: GraphScope }[]>(() => {
    const list: { label: string; scope: GraphScope }[] = [
      { label: projectName || 'Project', scope: null },
    ]
    if (scope === null) return list
    if (scope === '') {
      list.push({ label: 'Root', scope: '' })
      return list
    }
    const parts = scope.replace(/\\/g, '/').split('/')
    let built = ''
    parts.forEach((part, i) => {
      built = i === 0 ? part : `${built}/${part}`
      list.push({ label: part, scope: built })
    })
    return list
  }, [scope, projectName])

  return (
    <div className="flex items-center gap-0.5 overflow-x-auto">
      {segments.map((seg, i) => {
        const isLast = i === segments.length - 1
        const isRoot = i === 0
        return (
          <div key={`${seg.scope ?? '__root__'}`} className="flex items-center gap-0.5 flex-shrink-0">
            {i > 0 && <ChevronRight size={10} strokeWidth={2.5} className="text-ink-muted flex-shrink-0" />}
            <button
              onClick={() => onNavigate(seg.scope)}
              disabled={isLast}
              className={`
                flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide
                transition-colors rounded-none
                ${isLast
                  ? 'text-ink cursor-default'
                  : 'text-accent-blue hover:bg-paper-dim cursor-pointer'
                }
              `}
            >
              {isRoot
                ? <Home size={9} strokeWidth={2.5} />
                : <FolderOpen size={9} strokeWidth={2.5} />
              }
              {seg.label}
            </button>
          </div>
        )
      })}
    </div>
  )
}

/* ── GraphPage ─────────────────────────────────── */
export function GraphPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { graphNodes, graphEdges, indexedFiles, project } = useProject()
  const [selectedId,    setSelectedId]    = useProjectScopedState<string | null>('graph.selected-node', null)
  const [scope,         setScope]         = useProjectScopedState<GraphScope>('graph.scope', null)
  const [searchQuery,   setSearchQuery]   = useProjectScopedState('graph.search-query', '')
  const [filterCat,     setFilterCat]     = useProjectScopedState<NodeCategory | 'all'>('graph.category-filter', 'all')
  const [filterLang,    setFilterLang]    = useProjectScopedState<Language | 'all'>('graph.language-filter', 'all')
  const [filterComplex, setFilterComplex] = useProjectScopedState<Complexity | 'all'>('graph.complexity-filter', 'all')
  const [blastMode,     setBlastMode]     = useProjectScopedState('graph.blast-mode', false)
  const [showFilters,   setShowFilters]   = useProjectScopedState('graph.filters-open', false)
  const [showLegend, setShowLegend] = useState(false)
  const [showNodeList, setShowNodeList] = useState(false)
  const [showInspector, setShowInspector] = useState(false)
  const [edgeMode,      setEdgeMode]      = useProjectScopedState<GraphEdgeMode>('graph.edge-mode', 'all')
  const [linkPin, setLinkPin] = useProjectScopedState<LinkPin | null>('graph.link-pin', null)
  const activePin = linkPin?.scope === scope ? linkPin : null
  const linkedOnly = activePin !== null
  const visibleMode = activePin?.mode ?? edgeMode
  const visibleCategory = activePin?.category ?? filterCat
  const visibleLanguage = activePin?.language ?? filterLang
  const visibleComplexity = activePin?.complexity ?? filterComplex

  /* ── scopeKey for fitView trigger ──────────────── */
  const scopeKey = scope === null ? '__root_overview__' : (scope || '__root__')

  const scopedGraph = useMemo(
    () => buildScopedGraph(graphNodes, graphEdges, scope, project?.name ?? 'Project Core'),
    [graphNodes, graphEdges, scope, project?.name],
  )

  const availableLanguages = useMemo<Language[]>(() => {
    const values = new Set<Language>()
    scopedGraph.nodes.forEach((node) => {
      if (node.data.kind === 'file') values.add(node.data.language)
      node.data.languages?.forEach((language) => values.add(language))
    })
    return [...values].sort((a, b) => a.localeCompare(b))
  }, [scopedGraph.nodes])

  useEffect(() => {
    if (!availableLanguages.length) return
    if (filterLang !== 'all' && !availableLanguages.includes(filterLang)) setFilterLang('all')
  }, [availableLanguages, filterLang, setFilterLang])

  const filteredNodes = useMemo(() => scopedGraph.nodes.filter((node) => {
    const data = node.data
    const categoryMatches = visibleCategory === 'all' || data.category === visibleCategory || data.categories?.includes(visibleCategory)
    const languageMatches = visibleLanguage === 'all' || data.language === visibleLanguage || data.languages?.includes(visibleLanguage)
    const complexityMatches = visibleComplexity === 'all' || data.complexity === visibleComplexity || data.complexities?.includes(visibleComplexity)
    return categoryMatches && languageMatches && complexityMatches
  }), [visibleCategory, visibleComplexity, visibleLanguage, scopedGraph.nodes])

  const activeFilterCount = Number(filterCat !== 'all') + Number(filterLang !== 'all') + Number(filterComplex !== 'all')

  const visibleGraph = useMemo(
    () => filterGraphLinks(filteredNodes, scopedGraph.edges, visibleMode, linkedOnly, activePin?.nodeId ?? null),
    [filteredNodes, scopedGraph.edges, visibleMode, linkedOnly, activePin?.nodeId],
  )
  const visibleContents = useMemo(
    () => visibleGraph.nodes.filter((node) => node.data.kind === 'folder' || node.data.kind === 'file'),
    [visibleGraph.nodes],
  )
  const visibleFolderCount = visibleContents.filter((node) => node.data.kind === 'folder').length
  const visibleFileCount = visibleContents.filter((node) => node.data.kind === 'file').length
  const displayFolderCount = linkedOnly && scope !== null ? visibleFolderCount : scopedGraph.folderCount
  const displayFileCount = linkedOnly && scope !== null ? visibleFileCount : scopedGraph.fileCount

  const navigateToScope = useCallback((nextScope: GraphScope) => {
    setScope(nextScope)
    setSelectedId(null)
    setBlastMode(false)
    setShowInspector(false)
  }, [setScope, setSelectedId, setBlastMode])

  useEffect(() => {
    const state = location.state as { nodeId?: unknown; filePath?: unknown } | null
    if (typeof state?.filePath !== 'string') return
    const target = graphNodes.find(node => node.data.path === state.filePath)
    if (!target) return
    const normalized = normalizeGraphPath(state.filePath)
    setScope(normalized.split('/').slice(0, -1).join('/'))
    setSelectedId('file:' + normalized)
    setBlastMode(false)
    setShowInspector(true)
  }, [graphNodes, location.key, location.state])

  useEffect(() => {
    if (!graphNodes.length) return
    if (scope && !graphNodes.some((node) => node.data.path?.replace(/\\/g, '/').startsWith(`${scope.replace(/\\/g, '/')}/`))) {
      setScope(null)
    }
  }, [graphNodes, scope, setScope])

  const openFileInExplorer = useCallback((filePath: string) => {
    navigate('/explorer', { state: { filePath } })
  }, [navigate])

  const selectNode = (node: GraphNodeData | null, inspect = false) => {
    setSelectedId(node?.id ?? null)
    setBlastMode(false)
    setShowInspector(inspect && node?.kind === 'file')
  }

  const openNode = (node: GraphNodeData) => {
    if (node.kind === 'scope' || node.kind === 'portal') {
      if (node.navigationTarget !== undefined) navigateToScope(node.navigationTarget)
    } else if (node.kind === 'folder' && node.path !== undefined) {
      navigateToScope(node.path)
    } else if (node.kind === 'file' && node.path) {
      openFileInExplorer(node.path)
    }
  }

  const inspectRelatedFile = useCallback((filePath: string) => {
    const target = graphNodes.find((node) => node.data.path === filePath)
    if (!target) return
    const nextScope = filePath.replace(/\\/g, '/').split('/').slice(0, -1).join('/')
    setScope(nextScope)
    setSelectedId('file:' + normalizeGraphPath(filePath))
    setBlastMode(false)
    setShowInspector(true)
  }, [graphNodes])

  const selectedNode = visibleGraph.nodes.find(node => node.id === selectedId)?.data
  const pinnedNode = scopedGraph.nodes.find(node => node.id === activePin?.nodeId)?.data
  const toggleLinkPin = () => {
    setLinkPin(linkedOnly ? null : {
      scope, nodeId: selectedNode?.id ?? null, mode: edgeMode,
      category: filterCat, language: filterLang, complexity: filterComplex,
    })
  }

  /* ── Search-filtered node IDs ──────────────────── */
  const searchHighlight = useMemo<Set<string> | undefined>(() => {
    if (!searchQuery.trim()) return undefined
    const q = searchQuery.toLowerCase()
    const ids = new Set<string>()
    scopedGraph.nodes.forEach((n) => {
      if (
        n.data.label.toLowerCase().includes(q) ||
        n.data.category.toLowerCase().includes(q) ||
        n.data.folder?.toLowerCase().includes(q)
      ) ids.add(n.id)
    })
    return ids
  }, [searchQuery, scopedGraph.nodes])

  /* ── Blast radius highlight ────────────────────── */
  const blastHighlight = useMemo<Set<string> | undefined>(() => {
    if (!blastMode || !selectedId) return undefined
    return blastRadius(selectedId, visibleGraph.edges.filter(edge => edge.data?.kind !== 'contains'))
  }, [blastMode, selectedId, visibleGraph.edges])

  const highlightedIds = blastHighlight ?? searchHighlight

  /* ── Stats ─────────────────────────────────────── */
  const stats = useMemo(() => {
    const byComplexity = { Low: 0, Medium: 0, High: 0 } as Record<Complexity, number>
    visibleGraph.nodes.forEach((node) => byComplexity[node.data.complexity]++)
    return { total: visibleGraph.nodes.length, byComplexity, edges: visibleGraph.edges.length }
  }, [visibleGraph])

  const detail = showInspector && selectedNode?.kind === 'file' ? selectedNode : null
  const createContext = () => {
    const focus = selectedNode?.kind === 'file' ? selectedNode : pinnedNode?.kind === 'file' ? pinnedNode : undefined
    const { markdown, filename } = buildAgentContext({
      projectName: project?.name ?? 'Project', scope, focusPath: focus?.path,
      files: indexedFiles, nodes: graphNodes, edges: graphEdges,
    })
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  /* ── Navigation hint text ──────────────────────── */
  const navHint = 'Click to highlight · Double-click to open'

  /* ── Render ─────────────────────────────────────── */
  return (
    <AppShell topbarTitle="Graph">
      <div className="relative flex h-full overflow-hidden">

        {/* ── LEFT: Graph canvas + toolbar ── */}
        <div className="flex-1 flex flex-col min-w-0 relative overflow-hidden">

          {/* Topbar */}
          <div className="relative z-20 shrink-0 border-b border-outline bg-paper-bright">

            {/* Row 1: title + search + actions */}
            <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 sm:px-4">
              <div className="flex items-center gap-2 mr-1">
                <GitBranch size={17} strokeWidth={1.8} className="text-accent-signal" />
                <h1 className="font-heading text-xl font-bold tracking-tight text-ink">
                  Context Graph
                </h1>
              </div>

              {/* Search */}
              <div className="relative min-w-[125px] max-w-xs flex-1">
                <Search size={13} strokeWidth={2} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
                <input
                  type="text"
                  placeholder="Search nodes..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="search-input py-1.5 pl-8 pr-6"
                />
                {searchQuery && (
                  <button className="absolute right-2 top-1/2 -translate-y-1/2" onClick={() => setSearchQuery('')}>
                    <X size={11} strokeWidth={2.5} className="text-ink-muted hover:text-ink" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {/* Edge density mode */}
                <div className="flex items-center gap-0.5 rounded border border-outline bg-paper p-0.5" aria-label="Relationship layer" role="group">
                  {([
                    ['dependencies', 'Project links'],
                    ['local', 'Local folder links'],
                    ['structure', 'Structure'],
                    ['all', 'All links'],
                  ] as [GraphEdgeMode, string][]).map(([mode, label]) => (
                    <button
                      key={mode}
                      disabled={linkedOnly}
                      onClick={() => setEdgeMode(mode)}
                      title={mode === 'local' ? 'Links between files directly in the active folder' : mode === 'dependencies' ? 'Project dependencies, including links across folders' : undefined}
                      aria-pressed={visibleMode === mode}
                      className={`rounded px-2 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed ${
                        visibleMode === mode ? 'bg-signal-soft text-accent-signal' : 'text-ink-muted enabled:hover:bg-paper-dim enabled:hover:text-ink'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className={'btn btn-outline gap-1.5 px-2 py-1 text-xs ' + (linkedOnly ? '!border-accent-signal/40 !bg-signal-soft !text-accent-signal' : '')}
                  aria-pressed={linkedOnly}
                  title={linkedOnly ? 'Restore the full graph view' : 'Pin the highlighted node and its direct links, or all linked files if nothing is highlighted'}
                  onClick={toggleLinkPin}
                >
                  <Link2 size={14} /> Linked files only
                </button>
                <button type="button" className="btn btn-primary gap-1.5 px-2 py-1 text-xs disabled:opacity-40"
                  disabled={indexedFiles.length === 0} onClick={createContext}
                  title="Download Markdown for an AI agent using the selected file or current scope">
                  <FileDown size={14} /> Create context
                </button>

                {/* Blast radius toggle */}
                <button
                  title="Blast radius — highlight all nodes connected to selected"
                  onClick={() => setBlastMode((p) => !p)}
                  disabled={!selectedNode}
                  aria-pressed={blastMode}
                  className={`
                    flex items-center gap-1.5 rounded border border-outline px-2 py-1 text-xs font-semibold
                    transition-colors disabled:cursor-not-allowed disabled:opacity-40
                    ${blastMode ? 'border-accent-signal/40 bg-signal-soft text-accent-signal' : 'text-ink hover:bg-paper-dim'}
                  `}
                >
                  <Circle size={11} strokeWidth={2.5} />
                  Impact
                </button>

                {/* Filters toggle */}
                <button
                  onClick={() => setShowFilters((p) => !p)}
                  disabled={linkedOnly}
                  aria-expanded={showFilters && !linkedOnly}
                  className={`
                    flex items-center gap-1.5 rounded border border-outline px-2 py-1 text-xs font-semibold transition-colors
                    disabled:cursor-not-allowed disabled:opacity-45
                    ${showFilters && !linkedOnly ? 'bg-signal-soft text-accent-signal' : 'text-ink hover:bg-paper-dim'}
                  `}
                >
                  <Filter size={11} strokeWidth={2.5} />
                  Filters
                  {activeFilterCount > 0 && (
                    <span className="min-w-4 h-4 px-1 bg-accent-yellow text-ink border border-ink flex items-center justify-center text-[9px]">
                      {activeFilterCount}
                    </span>
                  )}
                </button>
                <button type="button" className="btn btn-outline gap-1.5 px-2 py-1 text-xs" aria-expanded={showNodeList} onClick={() => setShowNodeList(open => !open)}>
                  <List size={14} /> Nodes
                </button>
                <button type="button" className="btn btn-outline gap-1.5 px-2 py-1 text-xs" aria-expanded={showLegend} onClick={() => setShowLegend(open => !open)}>
                  <Info size={14} /> Legend
                </button>
              </div>
            </div>

            {/* Row 2: Breadcrumb + nav hint */}
            <div className="flex items-center gap-4 px-5 py-1.5 border-t border-paper-muted bg-paper">
              <ScopeBreadcrumb
                scope={scope}
                projectName={project?.name ?? 'Project'}
                onNavigate={navigateToScope}
              />
              <span className="ml-auto font-mono text-[9px] text-ink-muted whitespace-nowrap hidden lg:block">
                {navHint}
              </span>
            </div>

            {/* Row 3: filter chips (collapsible) */}
            {showFilters && !linkedOnly && (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 px-5 py-2.5 border-t border-paper-muted bg-paper animate-fadein">
                <div className="flex items-center gap-2 w-full">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink">
                    Showing {visibleGraph.nodes.length} of {scopedGraph.nodes.length} nodes
                  </span>
                  {activeFilterCount > 0 && (
                    <span className="font-mono text-[9px] text-accent-blue">Edges update with the visible nodes</span>
                  )}
                </div>
                {/* Category */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-ink-muted mr-1">Category</span>
                  {(['all', 'entry', 'module', 'config', 'database', 'auth', 'util', 'test'] as const).map((c) => (
                    <button
                      key={c}
                      onClick={() => setFilterCat(c)}
                      className={`
                        px-2 py-0.5 text-[10px] font-mono font-semibold border tracking-wider uppercase
                        ${filterCat === c ? 'bg-ink text-paper-bright border-ink' : 'bg-paper-bright text-ink border-paper-muted hover:border-ink'}
                      `}
                    >
                      {c}
                    </button>
                  ))}
                </div>

                <div className="w-px h-5 bg-paper-muted" />

                {/* Complexity */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-ink-muted mr-1">Complexity</span>
                  {(['all', 'Low', 'Medium', 'High'] as const).map((c) => (
                    <button
                      key={c}
                      onClick={() => setFilterComplex(c)}
                      className={`
                        px-2 py-0.5 text-[10px] font-mono font-semibold border tracking-wider uppercase
                        ${filterComplex === c ? 'bg-ink text-paper-bright border-ink' : 'bg-paper-bright text-ink border-paper-muted hover:border-ink'}
                      `}
                    >
                      {c}
                    </button>
                  ))}
                </div>

                <div className="w-px h-5 bg-paper-muted" />

                {/* Language */}
                <div className="flex flex-wrap items-center gap-1.5 max-w-full">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-ink-muted mr-1">Language</span>
                  {(['all', ...availableLanguages] as const).map((l) => (
                    <button
                      key={l}
                      onClick={() => setFilterLang(l)}
                      className={`
                        px-2 py-0.5 text-[10px] font-mono font-semibold border tracking-wider uppercase
                        ${filterLang === l ? 'bg-ink text-paper-bright border-ink' : 'bg-paper-bright text-ink border-paper-muted hover:border-ink'}
                      `}
                    >
                      {l}
                    </button>
                  ))}
                </div>

                {/* Reset */}
                <button
                  onClick={() => { setFilterCat('all'); setFilterLang('all'); setFilterComplex('all') }}
                  disabled={activeFilterCount === 0}
                  className="ml-auto text-[10px] font-mono text-ink-muted underline hover:text-ink disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  Reset all
                </button>
              </div>
            )}
          </div>

          {/* Graph canvas */}
          <div className="flex-1 relative overflow-hidden">
            <GraphCanvas
              key={scopeKey}
              nodes={visibleGraph.nodes}
              edges={visibleGraph.edges}
              selectedId={selectedNode?.id}
              linksPinned={linkedOnly}
              onNodeSelect={selectNode}
              onNodeOpen={openNode}
              highlightedIds={highlightedIds}
              onNavigate={navigateToScope}
              scopeKey={JSON.stringify([scopeKey, visibleMode, visibleCategory, visibleLanguage, visibleComplexity, activePin])}
            />

            {scope !== null && visibleGraph.edges.length === 0 && (linkedOnly || visibleMode === 'local' || visibleMode === 'dependencies') && (
              <p role="status" className="pointer-events-none absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded border border-outline bg-paper-bright px-3 py-2 text-xs text-ink-muted shadow-sm">
                No links match this view.
              </p>
            )}

            {/* Empty-state overlay when no nodes */}
            {graphNodes.length === 0 && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-paper/80 z-20 pointer-events-none">
                <GitBranch size={40} strokeWidth={1.2} className="text-ink-muted/40" />
                <div className="text-center">
                  <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted font-semibold">No graph data</p>
                  <p className="font-body text-[12px] text-ink-muted mt-1 max-w-xs leading-snug">
                    Open a project and run the indexer to generate a dependency graph.
                  </p>
                </div>
              </div>
            )}

            {/* Scope info overlay — top-left of canvas */}
            <div className="absolute top-3 left-3 z-10 flex flex-col gap-1.5 pointer-events-none">
              <div className="flex items-center gap-2 rounded-md border border-outline bg-paper-bright px-3 py-1.5 shadow-sm">
                <FolderOpen size={11} strokeWidth={2} className="text-ink-muted" />
                <span className="font-mono text-[9px] font-bold text-accent-blue tracking-wide">
                  /{scopedGraph.label}
                </span>
                <span className="font-mono text-[9px] text-ink-muted">
                  {displayFolderCount > 0 && `${displayFolderCount} folder${displayFolderCount !== 1 ? 's' : ''}`}
                  {displayFolderCount > 0 && displayFileCount > 0 && ' · '}
                  {displayFileCount > 0 && `${displayFileCount} file${displayFileCount !== 1 ? 's' : ''}`}
                </span>
              </div>
              {linkedOnly && (
                <p role="status" className="max-w-[240px] truncate rounded border border-accent-signal/30 bg-signal-soft px-2 py-1 text-xs font-semibold text-accent-signal shadow-sm">
                  {pinnedNode ? `Pinned to ${pinnedNode.label}` : 'Linked files pinned'}
                </p>
              )}
              {selectedNode && (
                <div className="pointer-events-auto flex w-fit items-center gap-1 rounded border border-outline bg-paper-bright p-1 shadow-sm">
                  <button type="button" className="rounded px-2 py-1 text-xs font-semibold hover:bg-paper-dim" onClick={() => openNode(selectedNode)}>
                    {selectedNode.kind === 'file' ? 'Open in Explorer' : selectedNode.kind === 'scope' ? 'Open parent' : 'Open folder'}
                  </button>
                  {selectedNode.kind === 'file' && (
                    <button type="button" className="rounded px-2 py-1 text-xs font-semibold hover:bg-paper-dim" onClick={() => setShowInspector(true)}>
                      Inspect file
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Edge legend overlay — bottom-left */}
            {showLegend && <div className="absolute bottom-4 left-14 z-10 max-w-[calc(100%-72px)] rounded-md border border-outline bg-paper-bright p-3 shadow-md">
              <div className="mb-2.5 border-b border-paper-muted pb-2">
                <p className="font-mono text-[9px] font-bold uppercase tracking-widest text-ink">Click to Explore</p>
                <p className="font-mono text-[9px] text-ink-muted mt-0.5 leading-relaxed">
                  Click to highlight · Double-click to open
                </p>
                <p className="font-mono text-[9px] text-ink-muted leading-relaxed">
                  Hover to see a node’s links · Use Linked files only to pin them
                </p>
              </div>
              <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-2 font-semibold">Edge Legend</p>
              <div className="flex flex-col gap-1.5">
                {EDGE_LEGEND.map((e) => (
                  <div key={e.label} className="flex items-center gap-2">
                    <svg width="28" height="10">
                      <line
                        x1="0" y1="5" x2="28" y2="5"
                        stroke={e.color}
                        strokeWidth={e.width}
                        strokeDasharray={e.dash ? '4 3' : undefined}
                      />
                    </svg>
                    <span className="font-mono text-[10px] text-ink-dim">{e.label}</span>
                  </div>
                ))}
              </div>
            </div>}

            {/* Stats overlay — top-right */}
            {showNodeList && <div className="absolute right-3 top-3 z-10 flex max-h-[calc(100%-24px)] max-w-[calc(100%-24px)] flex-col gap-1.5 overflow-y-auto">
              <div className="rounded-md border border-outline bg-paper-bright px-3 py-2 shadow-sm">
                <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-1">Graph Stats</p>
                <div className="flex items-center gap-3">
                  <div className="text-center">
                    <p className="font-heading font-bold text-[18px] text-ink leading-none">{stats.total}</p>
                    <p className="font-mono text-[9px] text-ink-muted mt-0.5">nodes</p>
                  </div>
                  <div className="w-px h-8 bg-paper-muted" />
                  <div className="text-center">
                    <p className="font-heading font-bold text-[18px] text-ink leading-none">{stats.edges}</p>
                    <p className="font-mono text-[9px] text-ink-muted mt-0.5">edges</p>
                  </div>
                </div>
              </div>

              <div className="rounded-md border border-outline bg-paper-bright px-3 py-2 shadow-sm">
                <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-2">Complexity</p>
                {(['Low', 'Medium', 'High'] as Complexity[]).map((c) => {
                  const cfg = COMPLEXITY_CONFIG[c]
                  const count = stats.byComplexity[c]
                  const pct = stats.total ? Math.round((count / stats.total) * 100) : 0
                  return (
                    <div key={c} className="mb-1.5 last:mb-0">
                      <div className="flex items-center justify-between mb-0.5">
                        <span className="font-mono text-[9px]" style={{ color: cfg.color }}>{c}</span>
                        <span className="font-mono text-[9px] text-ink-muted">{count}</span>
                      </div>
                      <div className="h-1.5 bg-paper-dim w-full">
                        <div className="h-full transition-all duration-500" style={{ width: `${pct}%`, background: cfg.color }} />
                      </div>
                    </div>
                  )
                })}
              </div>

              <div className="flex max-h-[260px] w-[230px] max-w-full flex-col overflow-hidden rounded-md border border-outline bg-paper-bright shadow-sm">
                <div className="px-3 py-2 border-b border-paper-muted bg-paper-dim flex items-center justify-between">
                  <p className="font-mono text-[9px] uppercase tracking-widest text-ink font-bold">Visible Contents</p>
                  <span className="font-mono text-[9px] text-ink-muted">
                    {visibleFolderCount} folder{visibleFolderCount === 1 ? '' : 's'} · {visibleFileCount} file{visibleFileCount === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="overflow-y-auto min-h-0">
                  {visibleContents.map((node) => (
                      <button
                        key={node.id}
                        onClick={() => selectNode(node.data)}
                        onDoubleClick={() => openNode(node.data)}
                        className="w-full flex items-center gap-2 px-3 py-2 border-b border-paper-muted text-left hover:bg-paper-dim transition-colors"
                        title={node.data.path}
                      >
                        {node.data.kind === 'folder'
                          ? <FolderOpen size={11} className="flex-shrink-0" style={{ color: getFolderTheme(node.data.path ?? node.data.label).color }} />
                          : <FileCode2 size={11} className="text-ink-muted flex-shrink-0" />
                        }
                        <span className="font-mono text-[10px] text-ink truncate flex-1">{node.data.label}</span>
                        <span className="font-mono text-[8px] uppercase text-ink-muted">{node.data.kind}</span>
                      </button>
                    ))}
                  {visibleContents.length === 0 && (
                    <p className="font-mono text-[9px] text-ink-muted px-3 py-3">No items match the active filters.</p>
                  )}
                </div>
              </div>
            </div>}
          </div>
        </div>

        {/* ── RIGHT: Detail panel ── */}
        <div
          className={`
            shrink-0 flex-col overflow-hidden bg-paper-bright
            ${detail ? 'absolute inset-y-0 right-0 z-[25] flex w-[min(300px,100%)] border-l border-outline shadow-lg xl:static xl:shadow-none' : 'hidden'}
          `}
          aria-hidden={!detail}
        >
          {detail && (
            <div className="flex h-full flex-col overflow-hidden">

              {/* Panel header */}
              <div className="flex shrink-0 items-start justify-between border-b border-outline bg-signal-soft px-4 py-3">
                <div className="min-w-0 mr-2">
                  <p className="break-all font-heading text-lg font-bold leading-tight tracking-tight text-ink">
                    {detail.label}
                  </p>
                  <p className="font-mono text-[10px] text-ink-dim mt-0.5">{detail.folder ?? detail.path ?? 'src'}/</p>
                </div>
                <button
                  className="icon-button"
                  onClick={() => setShowInspector(false)}
                  title="Close"
                >
                  <X size={13} strokeWidth={2.5} className="text-ink" />
                </button>
              </div>

              {/* Category + language */}
              <div className="flex-shrink-0 border-b-2 border-ink px-4 py-3 flex items-center gap-3">
                {(() => {
                  const cfg = CATEGORY_LABELS[detail.category]
                  const Icon = cfg.icon
                  return (
                    <div className="flex items-center gap-1.5 border border-ink px-2 py-1 bg-paper-bright">
                      <Icon size={12} strokeWidth={2} />
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-wider">{cfg.label}</span>
                    </div>
                  )
                })()}
                <div className="border border-ink px-2 py-1 bg-paper-bright">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-accent-blue">{detail.language}</span>
                </div>
              </div>

              {/* Size + Complexity */}
              <div className="flex-shrink-0 grid grid-cols-2 border-b-2 border-ink divide-x-2 divide-ink">
                <div className="p-4">
                  <p className="font-mono text-[9px] tracking-widest uppercase text-ink-muted mb-1">Size</p>
                  <p className="font-heading font-bold text-[22px] text-ink">{detail.size}</p>
                  {detail.lines && (
                    <p className="font-mono text-[10px] text-ink-muted mt-0.5">{detail.lines} lines</p>
                  )}
                </div>
                <div className="p-4 bg-paper-dim">
                  <p className="font-mono text-[9px] tracking-widest uppercase text-ink-muted mb-1">Complexity</p>
                  {(() => {
                    const cfg = COMPLEXITY_CONFIG[detail.complexity]
                    const Icon = cfg.icon
                    return (
                      <div className="flex items-center gap-2 mt-1">
                        <Icon size={18} strokeWidth={2} style={{ color: cfg.color }} />
                        <p className="font-heading font-bold text-[18px]" style={{ color: cfg.color }}>
                          {detail.complexity}
                        </p>
                      </div>
                    )
                  })()}
                </div>
              </div>

              {/* Scrollable body */}
              <div className="flex-1 overflow-y-auto">

                {/* Imports */}
                <div className="border-b-2 border-ink">
                  <div className="flex items-center gap-2 px-4 py-2 bg-paper-dim border-b border-paper-muted">
                    <ArrowUpRight size={13} strokeWidth={2} className="text-ink" />
                    <span className="font-mono text-[10px] font-semibold tracking-widest uppercase text-ink">
                      Imports <span className="text-ink-muted">({detail.imports.length})</span>
                    </span>
                  </div>
                  {detail.imports.length === 0 ? (
                    <p className="font-mono text-[11px] text-ink-muted px-4 py-3">No imports</p>
                  ) : detail.imports.map((imp) => {
                    const targetNode = graphNodes.find((n) => n.data.path === imp || n.data.label === imp)
                    return (
                      <button
                        key={imp}
                        className="flex items-center justify-between w-full px-4 py-2.5 border-b border-paper-muted hover:bg-paper-dim text-left transition-colors"
                        onClick={() => targetNode && inspectRelatedFile(imp)}
                      >
                        <span className="font-mono text-[11px] text-ink">{imp}</span>
                        <ChevronRight size={12} strokeWidth={2} className="text-ink-muted flex-shrink-0" />
                      </button>
                    )
                  })}
                </div>

                {/* Imported by */}
                <div className="border-b-2 border-ink">
                  <div className="flex items-center gap-2 px-4 py-2 bg-paper-dim border-b border-paper-muted">
                    <ArrowDownLeft size={13} strokeWidth={2} className="text-ink" />
                    <span className="font-mono text-[10px] font-semibold tracking-widest uppercase text-ink">
                      Imported By <span className="text-ink-muted">({detail.importedBy.length})</span>
                    </span>
                  </div>
                  {detail.importedBy.length === 0 ? (
                    <p className="font-mono text-[11px] text-ink-muted px-4 py-3">Not imported anywhere</p>
                  ) : detail.importedBy.map((file) => {
                    const targetNode = graphNodes.find((n) => n.data.path === file || n.data.label === file)
                    return (
                      <button
                        key={file}
                        className="flex items-center justify-between w-full px-4 py-2.5 border-b border-paper-muted hover:bg-paper-dim text-left transition-colors"
                        onClick={() => targetNode && inspectRelatedFile(file)}
                      >
                        <span className="font-mono text-[11px] text-ink">{file}</span>
                        <ChevronRight size={12} strokeWidth={2} className="text-ink-muted flex-shrink-0" />
                      </button>
                    )
                  })}
                </div>

                {/* Blast radius button */}
                <div className="p-4">
                  <button
                    onClick={() => setBlastMode((p) => !p)}
                    className={`
                      w-full flex items-center justify-center gap-2 px-4 py-2.5 border-2 border-ink
                      font-mono text-[11px] font-semibold uppercase tracking-wider transition-colors
                      ${blastMode ? 'bg-accent-red text-white border-accent-red' : 'bg-paper-bright text-ink hover:bg-paper-dim'}
                    `}
                  >
                    <Circle size={13} strokeWidth={2.5} />
                    {blastMode ? 'Exit Blast View' : 'Blast Radius'}
                  </button>
                  <p className="font-mono text-[10px] text-ink-muted mt-2 text-center leading-relaxed">
                    Highlight all nodes directly connected to <em>{detail.label}</em>
                  </p>
                </div>

              </div>

              {/* Footer CTA */}
              <div className="flex-shrink-0 border-t-2 border-ink p-4 space-y-2">
                <button
                  onClick={() => setBlastMode(true)}
                  className="btn btn-primary w-full justify-center text-[11px] py-2.5"
                >
                  Analyze Connections
                </button>
                <button
                  onClick={() => detail.path && openFileInExplorer(detail.path)}
                  className="btn btn-outline w-full justify-center text-[11px] py-2.5"
                >
                  Open in Explorer
                </button>
              </div>
            </div>
          )}

          {/* Empty state hint when closed */}
          {!detail && (
            <div className="flex-1 flex items-center justify-center">
              <p className="font-mono text-[11px] text-ink-muted rotate-90 whitespace-nowrap select-none">
                ← Select a file to inspect
              </p>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  )
}
