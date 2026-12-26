import { useState, useCallback, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import { ResizableSidebar } from '@/components/ui/ResizablePanel'
import { useProject } from '@/context/ProjectContext'
import {
  deleteBackendHistoryEntry,
  listBackendHistory,
  type BackendHistoryEntry,
} from '@/services/rag/backendClient'
import {
  Download, Search, X, Clock, BarChart2,
  MessageSquare, GitFork, Layers, Trash2, RotateCcw,
  ChevronDown, ChevronRight, ArrowUpRight, CheckCircle, FolderOpen, Timer, GitBranch,
} from 'lucide-react'

// ─── Types ────────────────────────────────────────────────────────────────────
type AssetType = 'analysis' | 'graph' | 'chat' | 'explain' | 'explorer' | 'git' | 'tracking'

interface QueryEntry {
  id:        string
  timestamp: string    // ISO string
  query:     string
  assetType: AssetType
  duration:  string    // e.g. "1.2s"
  durationMs: number
  tokens:    number
  model:     string
  status:    'success' | 'error' | 'stopped'
  result?:   string    // Short preview of result
  action:    string
  generationId: string | null
  metadata: Record<string, unknown> | null
}

function toQueryEntry(entry: BackendHistoryEntry): QueryEntry {
  return {
    id: entry.id,
    timestamp: new Date(entry.createdAt).toISOString(),
    query: entry.query,
    assetType: entry.assetType,
    duration: entry.durationMs >= 1000 ? `${(entry.durationMs / 1000).toFixed(1)}s` : `${entry.durationMs}ms`,
    durationMs: entry.durationMs,
    tokens: entry.inputTokens + entry.outputTokens,
    model: entry.model || entry.provider || 'local',
    status: entry.status,
    result: entry.result,
    action: entry.action,
    generationId: entry.generationId,
    metadata: entry.metadata,
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
const ASSET_META: Record<AssetType, { label: string; icon: React.ReactNode; bg: string; text: string }> = {
  analysis: { label: 'Analysis',  icon: <Layers size={11} />,       bg: 'bg-accent-yellow',          text: 'text-ink' },
  graph:    { label: 'Graph',     icon: <GitFork size={11} />,      bg: 'bg-[#0055FF]',              text: 'text-white' },
  chat:     { label: 'Chat',      icon: <MessageSquare size={11} />, bg: 'bg-[#2D9E58]',             text: 'text-white' },
  explain:  { label: 'Explain',   icon: <BarChart2 size={11} />,    bg: 'bg-[#6B3FA0]',              text: 'text-white' },
  explorer: { label: 'Explorer',  icon: <FolderOpen size={11} />,   bg: 'bg-[#B45309]',              text: 'text-white' },
  git:      { label: 'Git',       icon: <GitBranch size={11} />,    bg: 'bg-[#0055FF]',              text: 'text-white' },
  tracking: { label: 'Wall Time', icon: <Timer size={11} />,        bg: 'bg-ink',                    text: 'text-accent-yellow' },
}

const STATUS_META = {
  success: { label: 'Success', icon: <CheckCircle size={11} />, cls: 'text-[#2D9E58]' },
  error:   { label: 'Error',   icon: <X size={11} />,           cls: 'text-accent-red' },
  stopped: { label: 'Stopped', icon: <RotateCcw size={11} />,  cls: 'text-ink-muted' },
}

function fmtDate(iso: string) {
  const d = new Date(iso)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}
function fmtTime(iso: string) {
  const d = new Date(iso)
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
}

const ASSET_FILTERS = ['All', 'analysis', 'graph', 'chat', 'explain', 'explorer', 'git', 'tracking'] as const
const STATUS_FILTERS = ['All', 'success', 'error', 'stopped'] as const

// ─── Entry row ────────────────────────────────────────────────────────────────
function LogRow({
  entry, selected, onClick,
}: { entry: QueryEntry; selected: boolean; onClick: () => void }) {
  const asset  = ASSET_META[entry.assetType]
  const status = STATUS_META[entry.status]

  return (
    <button
      onClick={onClick}
      className={`
        group flex w-full items-start gap-3 border-b border-outline px-3 py-3.5 text-left transition-colors sm:px-4
        ${selected ? 'bg-signal-soft shadow-[inset_3px_0_var(--color-signal)]' : 'hover:bg-paper-dim'}
      `}
      aria-pressed={selected}
    >
      {/* Type badge */}
      <span className={`mt-0.5 flex shrink-0 items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold ${asset.bg} ${asset.text}`}>
        {asset.icon}
        {asset.label}
      </span>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <p className="line-clamp-2 text-sm font-semibold leading-snug text-ink">
          {entry.query}
        </p>
        <div className="flex items-center gap-3 mt-1.5">
          <span className={`flex items-center gap-1 font-mono text-[10px] ${status.cls}`}>
            {status.icon} {status.label}
          </span>
          <span className="font-mono text-[10px] text-ink-muted">
            {fmtTime(entry.timestamp)}
          </span>
          <span className="font-mono text-[10px] text-ink-muted">
            {entry.tokens > 0 ? `${entry.tokens} tok` : '—'}
          </span>
        </div>
      </div>

      <ChevronRight size={14} className={`mt-1 shrink-0 ${selected ? 'text-accent-signal' : 'text-ink-muted'}`} />
    </button>
  )
}

// ─── Detail panel ─────────────────────────────────────────────────────────────
function LogDetail({
  entry, onDelete, onRerun, onOpenInChat,
}: {
  entry: QueryEntry | null
  onDelete: (id: string) => void
  onRerun: (entry: QueryEntry) => void
  onOpenInChat: (entry: QueryEntry) => void
}) {
  if (!entry) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center px-8">
        <Clock size={32} className="text-ink-muted/30" />
        <p className="font-mono text-[12px] text-ink-muted">Select an entry to view details</p>
      </div>
    )
  }

  const asset  = ASSET_META[entry.assetType]
  const status = STATUS_META[entry.status]

  return (
    <div className="flex-1 overflow-y-auto">
      {/* Header */}
      <div className="px-5 py-4 border-b border-ink/20">
        <div className="flex items-center justify-between mb-3">
          <span className={`flex items-center gap-1.5 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-widest ${asset.bg} ${asset.text}`}>
            {asset.icon} {asset.label}
          </span>
          <button
            onClick={() => onDelete(entry.id)}
            className="w-7 h-7 flex items-center justify-center text-ink-muted hover:text-accent-red transition-colors border border-ink/30"
            title="Delete entry"
          >
            <Trash2 size={12} />
          </button>
        </div>
        <p className="font-body text-[14px] text-ink font-medium leading-snug">{entry.query}</p>
      </div>

      {/* Meta grid */}
      <div className="px-5 py-3 grid grid-cols-2 gap-3 border-b border-ink/10">
        {[
          { label: 'Date',     value: fmtDate(entry.timestamp) },
          { label: 'Time',     value: fmtTime(entry.timestamp) },
          { label: 'Model',    value: entry.model },
          { label: 'Action',   value: entry.action.replace(/_/g, ' ') },
          { label: 'Duration', value: entry.duration },
          { label: 'Tokens',   value: entry.tokens > 0 ? entry.tokens.toLocaleString() : '—' },
          { label: 'Status',   value: (
            <span className={`flex items-center gap-1 ${status.cls}`}>
              {status.icon} {status.label}
            </span>
          )},
        ].map(({ label, value }) => (
          <div key={label}>
            <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-0.5">{label}</p>
            <p className="font-mono text-[12px] text-ink">{value}</p>
          </div>
        ))}
      </div>

      {/* Result preview */}
      {entry.result && (
        <div className="px-5 py-3">
          <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-2">Result Preview</p>
          <p className="font-body text-[13px] text-ink-dim leading-relaxed">{entry.result}</p>
        </div>
      )}
      {!entry.result && (
        <div className="px-5 py-3">
          <p className="font-mono text-[11px] text-ink-muted italic">No result — query was {entry.status}.</p>
        </div>
      )}

      {/* Re-run */}
      <div className="px-5 py-3 border-t border-ink/20 flex gap-2">
        <button onClick={() => onRerun(entry)} disabled={entry.assetType === 'tracking' || entry.assetType === 'git'} className="btn btn-primary text-[11px] py-2 flex-1 justify-center disabled:opacity-40 disabled:cursor-not-allowed">
          <RotateCcw size={12} /> Re-run Query
        </button>
        <button onClick={() => onOpenInChat(entry)} className="btn btn-outline text-[11px] py-2">
          <ArrowUpRight size={12} /> Open in Chat
        </button>
      </div>
    </div>
  )
}

// ─── Stats strip ─────────────────────────────────────────────────────────────
function StatsStrip({ log }: { log: QueryEntry[] }) {
  const total   = log.length
  const success = log.filter(e => e.status === 'success').length
  const wallTime = log.filter(e => e.action === 'wall_time').reduce((sum, entry) => sum + entry.durationMs, 0)
  const models  = [...new Set(log.map(e => e.model))].length

  const wallTimeLabel = wallTime >= 60_000
    ? `${Math.floor(wallTime / 60_000)}m ${Math.round((wallTime % 60_000) / 1000)}s`
    : wallTime ? `${Math.round(wallTime / 1000)}s` : '—'

  const stats = [
    { label: 'Tracking Events', value: total.toLocaleString() },
    { label: 'Success Rate',  value: total ? `${Math.round((success / total) * 100)}%` : '—' },
    { label: 'Wall Time',     value: wallTimeLabel },
    { label: 'Models Used',   value: models.toString() },
  ]

  return (
    <div className="flex border-b-2 border-ink flex-shrink-0">
      {stats.map((s, i) => (
        <div
          key={s.label}
          className={`flex-1 px-5 py-3 ${i < stats.length - 1 ? 'border-r border-ink/20' : ''}`}
        >
          <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted">{s.label}</p>
          <p className="font-heading font-bold text-[22px] text-ink leading-none mt-0.5">{s.value}</p>
        </div>
      ))}
    </div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────
function groupByDate(log: QueryEntry[]) {
  const groups: Record<string, QueryEntry[]> = {}
  for (const e of log) {
    const d = fmtDate(e.timestamp)
    ;(groups[d] ??= []).push(e)
  }
  return Object.entries(groups)
}

export function HistoryPage() {
  const navigate = useNavigate()
  const { project } = useProject()
  const [log, setLog]             = useState<QueryEntry[]>([])
  const [search, setSearch]       = useState('')
  const [assetFilter, setAssetF]  = useState<typeof ASSET_FILTERS[number]>('All')
  const [statusFilter, setStatusF]= useState<typeof STATUS_FILTERS[number]>('All')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [notice, setNotice] = useState<string | null>(null)
  const rootPath = project?.type === 'folder' ? project.path : null

  useEffect(() => {
    let active = true
    if (!rootPath) {
      setLog([])
      setNotice('Open a local folder project to view its activity history.')
      return () => { active = false }
    }
    listBackendHistory(rootPath)
      .then(entries => {
        if (!active) return
        const mapped = entries.map(toQueryEntry)
        setLog(mapped)
        setSelectedId(current => current && mapped.some(entry => entry.id === current) ? current : mapped[0]?.id ?? null)
      })
      .catch(error => { if (active) setNotice(error instanceof Error ? error.message : 'Could not load history') })
    return () => { active = false }
  }, [rootPath])

  const filtered = log.filter(e => {
    const q = search.toLowerCase()
    const matchSearch = !q || e.query.toLowerCase().includes(q) || e.model.toLowerCase().includes(q)
    const matchAsset  = assetFilter  === 'All' || e.assetType === assetFilter
    const matchStatus = statusFilter === 'All' || e.status    === statusFilter
    return matchSearch && matchAsset && matchStatus
  })

  const grouped = groupByDate(filtered)
  const selected = log.find(e => e.id === selectedId) ?? null

  const toggleGroup = (date: string) => setCollapsed(prev => {
    const s = new Set(prev)
    s.has(date) ? s.delete(date) : s.add(date)
    return s
  })

  const handleDelete = useCallback(async (id: string) => {
    if (!rootPath) return
    try {
      await deleteBackendHistoryEntry(rootPath, id)
      setLog(prev => prev.filter(e => e.id !== id))
      setSelectedId(null)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not delete history entry')
    }
  }, [rootPath])

  const handleExport = useCallback(() => {
    const payload = JSON.stringify(filtered, null, 2)
    const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `sageweave-history-${new Date().toISOString().slice(0, 10)}.json`
    anchor.click()
    URL.revokeObjectURL(url)
  }, [filtered])

  const handleRerun = useCallback((entry: QueryEntry) => {
    if (entry.assetType === 'analysis') {
      localStorage.setItem('analysis-prefill', JSON.stringify({
        prompt: entry.query,
        type: entry.metadata?.analysisType ?? 'architecture',
      }))
      navigate('/analyses')
      return
    }
    if (entry.assetType === 'graph') { navigate('/graph'); return }
    if (entry.assetType === 'explorer') {
      const path = typeof entry.metadata?.path === 'string' ? entry.metadata.path : undefined
      navigate('/explorer', path ? { state: { filePath: path } } : undefined)
      return
    }
    if (entry.assetType === 'git' || entry.assetType === 'tracking') return
    localStorage.setItem('chat-rerun', entry.query)
    navigate('/')
  }, [navigate])

  const handleOpenInChat = useCallback((entry: QueryEntry) => {
    localStorage.setItem('explain-prefill', JSON.stringify({
      userPrompt: entry.query,
      aiResponse: entry.result || `The previous request ended with status: ${entry.status}.`,
      timestamp: entry.timestamp,
    }))
    navigate('/')
  }, [navigate])

  return (
    <AppShell topbarTitle="History">
      <div className="flex h-full flex-col gap-3 overflow-hidden bg-paper p-3 sm:p-6">
        <header className="flex shrink-0 items-center justify-between gap-2">
          <h1 className="font-heading text-3xl font-bold tracking-tight">History</h1>
          <button onClick={handleExport} disabled={!filtered.length} className="btn btn-outline px-3 py-1.5 text-xs disabled:opacity-40">
            <Download size={14} /> Export
          </button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
          <section className="flex min-h-0 min-w-0 flex-[3] flex-col overflow-hidden rounded-lg border border-outline bg-paper-bright shadow-sm" aria-label="Activity history">

            {/* Stats */}
            <StatsStrip log={log} />

            {/* Toolbar */}
            <div className="flex shrink-0 items-center gap-2 px-3 pt-3">
              <div className="flex min-w-0 flex-1 items-center gap-2 rounded border border-outline bg-paper px-3 py-2 focus-within:border-accent-blue">
                <Search size={11} className="text-ink-muted flex-shrink-0" />
                <input
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search queries…"
                  className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-muted"
                />
                {search && <button onClick={() => setSearch('')}><X size={10} className="text-ink-muted" /></button>}
              </div>
            </div>

            {/* Filter chips */}
            <div className="flex shrink-0 flex-wrap gap-1.5 border-b border-outline px-3 pb-3 pt-2">
              {ASSET_FILTERS.map(f => (
                <button
                  key={f}
                  onClick={() => setAssetF(f)}
                  aria-pressed={assetFilter === f}
                  className={`rounded-full border px-2 py-0.5 text-xs transition-colors ${
                    assetFilter === f ? 'border-accent-signal/30 bg-signal-soft text-accent-signal' : 'border-outline text-ink-muted hover:bg-paper-dim hover:text-ink'
                  }`}
                >
                  {f}
                </button>
              ))}
              <span className="border-l border-ink/20 mx-1" />
              {STATUS_FILTERS.map(f => (
                <button
                  key={f}
                  onClick={() => setStatusF(f)}
                  aria-pressed={statusFilter === f}
                  className={`rounded-full border px-2 py-0.5 text-xs transition-colors ${
                    statusFilter === f ? 'border-accent-signal/30 bg-signal-soft text-accent-signal' : 'border-outline text-ink-muted hover:bg-paper-dim hover:text-ink'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>

            {/* Log list */}
            <div className="flex-1 overflow-y-auto min-h-0">
              {grouped.length === 0 && (
                <div className="flex flex-col items-center justify-center h-32 gap-2">
                  <Clock size={24} className="text-ink-muted/30" />
                  <p className="font-mono text-[11px] text-ink-muted">No entries match your filters</p>
                </div>
              )}
              {grouped.map(([date, entries]) => (
                <div key={date}>
                  <button
                    onClick={() => toggleGroup(date)}
                    className="sticky top-0 z-10 flex w-full items-center gap-2 border-b border-outline bg-paper-dim px-4 py-2"
                    aria-expanded={!collapsed.has(date)}
                  >
                    {collapsed.has(date)
                      ? <ChevronRight size={11} className="text-ink-muted" />
                      : <ChevronDown  size={11} className="text-ink-muted" />
                    }
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-ink-dim">{date}</span>
                    <span className="font-mono text-[9px] text-ink-muted ml-auto">{entries.length}</span>
                  </button>
                  {!collapsed.has(date) && entries.map(e => (
                    <LogRow
                      key={e.id}
                      entry={e}
                      selected={selectedId === e.id}
                      onClick={() => setSelectedId(e.id)}
                    />
                  ))}
                </div>
              ))}
            </div>
          </section>
          <ResizableSidebar side="right" defaultWidth={400} minWidth={280} maxWidth={600} className="history-detail min-h-0 max-w-full flex-[2] overflow-hidden rounded-lg border border-outline bg-paper-bright shadow-sm lg:max-w-[48%] lg:flex-initial">
            <div className="shrink-0 border-b border-outline px-4 py-3">
              <h2 className="font-heading text-base font-bold">Entry detail</h2>
            </div>
            <LogDetail entry={selected} onDelete={handleDelete} onRerun={handleRerun} onOpenInChat={handleOpenInChat} />
          </ResizableSidebar>
        </div>
      </div>
      {notice && (
        <button onClick={() => setNotice(null)} className="fixed bottom-5 right-5 z-40 max-w-md border-2 border-ink bg-accent-yellow px-4 py-3 text-left font-mono text-[11px] text-ink shadow-hard">
          {notice} <span className="ml-2 opacity-60">×</span>
        </button>
      )}
    </AppShell>
  )
}
