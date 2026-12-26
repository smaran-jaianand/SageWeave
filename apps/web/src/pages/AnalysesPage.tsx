import { lazy, Suspense, useState, useCallback, useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import { useProject } from '@/context/ProjectContext'
import { useJobQueue } from '@/context/JobQueueContext'
import {
  createBackendAnalysis,
  deleteBackendAnalysis,
  downloadBackendAnalysis,
  listBackendAnalyses,
  setBackendAnalysisFeedback,
  type AnalysisType,
  type AnalysisVerbosity,
  type BackendAnalysis,
} from '@/services/rag/backendClient'
import { getChatSettings, resolveChatProvider } from '@/services/chat/providerSettings'
import {
  ArrowLeft, Share2, ThumbsUp, ThumbsDown,
  Plus, Search, Filter, Clock, ChevronRight,
  FileText, Sparkles, X, RotateCcw, Trash2, Download,
  BarChart2, GitBranch, Code2, Layers, Zap, BookOpen,
} from 'lucide-react'

const ReportMarkdown = lazy(() => import('@/components/ui/ReportMarkdown').then(module => ({ default: module.ReportMarkdown })))

// ─── Data Types ───────────────────────────────────────────────────────────────
interface Analysis {
  id:       string
  tag:      string
  tagColor: 'yellow' | 'blue' | 'red' | 'green'
  date:     string
  title:    string
  subtitle: string
  sources:  string
  preview:  string      // one-liner for list view
  feedback: null | 'up' | 'down'
  markdown: string
  backend: BackendAnalysis
}

const ANALYSIS_PRESENTATION: Record<AnalysisType, { label: string; color: Analysis['tagColor'] }> = {
  architecture: { label: 'Architecture Breakdown', color: 'yellow' },
  performance: { label: 'Performance Analysis', color: 'blue' },
  security: { label: 'Security Review', color: 'red' },
  quality: { label: 'Code Quality', color: 'green' },
  dependencies: { label: 'Dependency Analysis', color: 'blue' },
  documentation: { label: 'Documentation', color: 'yellow' },
  onboarding: { label: 'Onboarding Guide', color: 'yellow' },
}

const VERBOSITY: Record<AnalysisVerbosity, { label: string; detail: string }> = {
  concise: { label: 'Concise', detail: 'Key findings and actions for a quick read.' },
  guided: { label: 'Guided', detail: 'Plain language, defined terms, and a starting point for newcomers.' },
  detailed: { label: 'Detailed', detail: 'Technical rationale, trade-offs, and how to verify the findings.' },
}

function toAnalysis(item: BackendAnalysis): Analysis {
  const presentation = ANALYSIS_PRESENTATION[item.analysisType] ?? ANALYSIS_PRESENTATION.quality
  const prompt = item.prompt ?? item.question ?? item.title
  return {
    id: item.id,
    tag: presentation.label,
    tagColor: presentation.color,
    date: new Date(item.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
    title: item.title || prompt,
    subtitle: `${item.provider} · ${item.model}`,
    sources: item.target ? `Target: ${item.target}` : 'Project RAG knowledge base',
    preview: item.content.replace(/[#*`>\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180),
    feedback: item.feedback,
    markdown: item.content,
    backend: item,
  }
}

// ─── Tag color helper ─────────────────────────────────────────────────────────
const TAG_CLASSES: Record<Analysis['tagColor'], string> = {
  yellow: 'badge badge-yellow',
  blue:   'bg-[#0055FF] text-white font-mono text-[10px] px-2.5 py-1 uppercase tracking-widest',
  red:    'bg-accent-red text-white font-mono text-[10px] px-2.5 py-1 uppercase tracking-widest',
  green:  'bg-[#2D9E58] text-white font-mono text-[10px] px-2.5 py-1 uppercase tracking-widest',
}

// ─── Detail view ──────────────────────────────────────────────────────────────
function AnalysisDetail({
  analysis, onBack, onFeedback, onDelete, onExport, onShare,
}: {
  analysis: Analysis
  onBack: () => void
  onFeedback: (id: string, v: 'up' | 'down') => void
  onDelete: (id: string) => void
  onExport: (analysis: Analysis) => void
  onShare: (analysis: Analysis) => void
}) {
  return (
    <div className="h-full overflow-y-auto bg-paper p-3 sm:p-6">
      <div className="mx-auto max-w-4xl rounded-lg border border-outline bg-paper-bright shadow-sm">
        {/* Nav */}
        <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 rounded-t-lg border-b border-outline bg-paper-bright px-4 py-3 sm:px-6">
          <button
            onClick={onBack}
            className="btn btn-outline px-3 py-1.5 text-xs"
          >
            <ArrowLeft size={14} strokeWidth={2} />
            All Analyses
          </button>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onDelete(analysis.id)}
              className="icon-button hover:border-accent-red hover:text-accent-red"
              title="Delete analysis"
            >
              <Trash2 size={13} />
            </button>
            <button
              onClick={() => onExport(analysis)}
              className="btn btn-outline px-3 py-1.5 text-xs"
              title="Export as markdown"
            >
              <Download size={12} />
              Export
            </button>
            <button onClick={() => onShare(analysis)} className="icon-button" title="Copy analysis to clipboard" aria-label="Share analysis">
              <Share2 size={14} />
            </button>
          </div>
        </div>

        <div className="px-4 py-6 sm:px-8">
        {/* Tag + date */}
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <span className={TAG_CLASSES[analysis.tagColor]}>{analysis.tag}</span>
          {analysis.backend.verbosity && <span className="font-mono text-[11px] text-ink-muted">{VERBOSITY[analysis.backend.verbosity]?.label}</span>}
          <span className="font-mono text-[12px] text-ink-muted flex items-center gap-1">
            <Clock size={11} />
            {analysis.date}
          </span>
        </div>

        {/* Title */}
        <h1 className="mb-4 max-w-3xl break-words font-heading text-3xl font-bold leading-tight tracking-tight text-ink sm:text-4xl">
          {analysis.title}
        </h1>

        {/* Author row */}
        <div className="mb-6 flex items-center gap-3 border-b border-outline pb-5">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-signal-soft">
            <Sparkles size={16} className="text-accent-signal" />
          </div>
          <div>
            <p className="font-mono text-[12px] font-semibold text-ink">{analysis.subtitle}</p>
            <p className="font-mono text-[11px] text-ink-muted">{analysis.sources}</p>
          </div>
        </div>

        {/* Body */}
        <Suspense fallback={<p className="text-sm text-ink-muted" role="status">Loading report…</p>}>
          <ReportMarkdown markdown={analysis.backend.verbosity ? analysis.markdown.replace(/^\s*# [^\r\n]+\r?\n(?:\r?\n)?/, '') : analysis.markdown} />
        </Suspense>

        {/* Footer */}
        <div className="mt-8 flex items-center justify-end border-t border-outline pt-4">
          <div className="flex items-center gap-3">
            <span className="font-mono text-[10px] text-ink-muted">Helpful?</span>
            <button
              onClick={() => onFeedback(analysis.id, 'up')}
              className={`w-9 h-9 border-2 flex items-center justify-center transition-colors ${
                analysis.feedback === 'up'
                  ? 'bg-ink border-ink text-paper-bright'
                  : 'border-ink hover:bg-paper-dim'
              }`}
              title="Helpful"
              aria-pressed={analysis.feedback === 'up'}
            >
              <ThumbsUp size={14} strokeWidth={1.8} />
            </button>
            <button
              onClick={() => onFeedback(analysis.id, 'down')}
              className={`w-9 h-9 border-2 flex items-center justify-center transition-colors ${
                analysis.feedback === 'down'
                  ? 'bg-accent-red border-accent-red text-white'
                  : 'border-ink hover:bg-paper-dim'
              }`}
              title="Not helpful"
              aria-pressed={analysis.feedback === 'down'}
            >
              <ThumbsDown size={14} strokeWidth={1.8} />
            </button>
          </div>
        </div>
        </div>
      </div>
    </div>
  )
}

// ─── List card ────────────────────────────────────────────────────────────────
function AnalysisCard({ analysis, onClick }: { analysis: Analysis; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="
        group flex w-full flex-col gap-3 rounded-lg border border-outline bg-paper-bright p-4 text-left shadow-sm
        transition-colors duration-150 hover:border-accent-signal/50 hover:bg-signal-soft sm:p-5
      "
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={`${TAG_CLASSES[analysis.tagColor]} flex-shrink-0`}>
            {analysis.tag}
          </span>
          <span className="flex items-center gap-1 font-mono text-[11px] text-ink-muted">
            <Clock size={10} />
            {analysis.date}
          </span>
        </div>
        {analysis.feedback === 'up' && (
          <ThumbsUp size={12} className="text-[#2D9E58] flex-shrink-0" />
        )}
        <ChevronRight size={14} className="ml-auto shrink-0 text-ink-muted transition-colors group-hover:text-accent-signal" />
      </div>

      <h3 className="font-heading text-lg font-bold leading-tight text-ink">
        {analysis.title}
      </h3>

      <p className="line-clamp-2 text-sm leading-relaxed text-ink-muted">
        {analysis.preview}
      </p>

      <div className="flex items-center gap-1.5 mt-1">
        <FileText size={10} className="text-ink-muted group-hover:text-paper-bright/50 flex-shrink-0 transition-colors" />
        <span className="font-mono text-[10px] text-ink-muted group-hover:text-paper-bright/50 truncate transition-colors">
          {analysis.sources}
        </span>
      </div>
    </button>
  )
}

// ─── Generate modal ───────────────────────────────────────────────────────────
const ANALYSIS_TYPES = [
  { id: 'architecture' as AnalysisType, label: 'Architecture Breakdown', icon: <Layers size={14} />,   color: 'yellow' as const },
  { id: 'performance' as AnalysisType,  label: 'Performance Analysis',   icon: <Zap size={14} />,      color: 'blue'   as const },
  { id: 'security' as AnalysisType,     label: 'Security Review',         icon: <GitBranch size={14} />, color: 'red'    as const },
  { id: 'quality' as AnalysisType,      label: 'Code Quality',            icon: <Code2 size={14} />,    color: 'green'  as const },
  { id: 'dependencies' as AnalysisType, label: 'Dependency Analysis',     icon: <BarChart2 size={14} />, color: 'blue'  as const },
  { id: 'documentation' as AnalysisType,label: 'Documentation',           icon: <BookOpen size={14} />, color: 'yellow' as const },
  { id: 'onboarding' as AnalysisType,    label: 'Onboarding Guide',       icon: <BookOpen size={14} />, color: 'yellow' as const },
]

function GenerateModal({
  onClose, onCreate, initialPrompt = '', initialType, scopeOptions,
}: {
  onClose: () => void
  onCreate: (prompt: string, type: typeof ANALYSIS_TYPES[number], verbosity: AnalysisVerbosity, targetPath: string) => Promise<void>
  initialPrompt?: string
  initialType?: AnalysisType
  scopeOptions: string[]
}) {
  const [prompt, setPrompt] = useState(initialPrompt)
  const [selected, setSelected] = useState(() => ANALYSIS_TYPES.find(type => type.id === initialType) ?? ANALYSIS_TYPES[0])
  const [verbosity, setVerbosity] = useState<AnalysisVerbosity>('guided')
  const [targetPath, setTargetPath] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const taRef = useRef<HTMLTextAreaElement>(null)

  const handleGenerate = useCallback(async () => {
    if (!prompt.trim()) { taRef.current?.focus(); return }
    setSubmitting(true)
    setError(null)
    try {
      await onCreate(prompt, selected, verbosity, targetPath)
      setSubmitting(false)
      onClose()
    } catch (generationError) {
      setSubmitting(false)
      setError(generationError instanceof Error ? generationError.message : 'Analysis generation failed')
    }
  }, [prompt, selected, verbosity, targetPath, onCreate, onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: 'rgba(26,26,26,0.6)', backdropFilter: 'blur(2px)' }}
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="analysis-dialog-title" className="flex max-h-[90dvh] w-[min(620px,calc(100vw-2rem))] flex-col overflow-y-auto rounded-lg border border-outline bg-paper-bright shadow-xl animate-fadein">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-outline px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2">
            <Sparkles size={16} className="text-accent-signal" />
            <h2 id="analysis-dialog-title" className="font-heading text-xl font-bold">New Analysis</h2>
          </div>
          <button onClick={onClose} className="icon-button" aria-label="Close new analysis">
            <X size={14} />
          </button>
        </div>

        {/* Type picker */}
        <div className="px-6 pt-5 pb-3">
          <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-3">Analysis Type</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ANALYSIS_TYPES.map(t => (
              <button
                key={t.id}
                onClick={() => setSelected(t)}
                aria-pressed={selected.id === t.id}
                className={`
                  flex items-center gap-2 rounded border px-2 py-2.5 text-left transition-colors sm:px-3
                  ${selected.id === t.id
                    ? 'border-accent-signal/40 bg-signal-soft text-accent-signal'
                    : 'border-outline text-ink hover:bg-paper-dim'
                  }
                `}
              >
                <span className={selected.id === t.id ? 'text-accent-signal' : 'text-ink-muted'}>
                  {t.icon}
                </span>
                <span className="text-xs font-semibold leading-tight">{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 px-6 pt-2 sm:grid-cols-2">
          <label className="flex flex-col gap-1 font-mono text-[11px]">
            Report verbosity
            <select value={verbosity} onChange={event => setVerbosity(event.target.value as AnalysisVerbosity)} className="border border-ink/40 bg-paper px-2 py-2 text-ink">
              {Object.entries(VERBOSITY).map(([value, option]) => <option key={value} value={value}>{option.label}</option>)}
            </select>
            <span className="text-[10px] text-ink-muted">{VERBOSITY[verbosity].detail}</span>
          </label>
          <label className="flex flex-col gap-1 font-mono text-[11px]">
            Scope
            <input list="analysis-scope-paths" value={targetPath} onChange={event => setTargetPath(event.target.value)} placeholder="Entire project" className="border border-ink/40 bg-paper px-2 py-2 text-ink" />
            <datalist id="analysis-scope-paths">{scopeOptions.map(path => <option key={path} value={path} />)}</datalist>
            <span className="text-[10px] text-ink-muted">Choose a file or folder, or leave blank.</span>
          </label>
        </div>

        {/* Prompt */}
        <div className="px-6 pb-5 flex-1">
          <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-3">
            Prompt / Focus Area
          </p>
          <textarea
            ref={taRef}
            value={prompt}
            onChange={e => setPrompt(e.target.value)}
            placeholder={`Describe what to analyse…\n\nExamples:\n• "Why does the auth callback sometimes fail silently?"\n• "Analyse the performance of src/utils/format.ts"\n• "Check src/components/ for security issues"`}
            rows={6}
            className="w-full border-2 border-ink bg-paper font-body text-[13px] text-ink p-4 resize-none outline-none focus:border-accent-blue placeholder:text-ink-muted leading-relaxed"
            onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') handleGenerate() }}
            autoFocus
          />
          <p className="font-mono text-[10px] text-ink-muted mt-2">
            Tip: Press <kbd className="border border-ink/30 px-1 font-mono">Ctrl+Enter</kbd> to queue this analysis. You can add another or browse while it runs.
          </p>
          {error && <p className="font-mono text-[10px] text-accent-red mt-2">{error}</p>}
        </div>

        {/* Actions */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-ink/20 flex-shrink-0">
          <button onClick={onClose} className="btn btn-outline text-[12px]">Cancel</button>
          <button
            onClick={handleGenerate}
            disabled={!prompt.trim() || submitting}
            className={`btn btn-primary text-[12px] min-w-[140px] justify-center ${submitting ? 'opacity-80' : ''}`}
          >
            {submitting ? (
              <><RotateCcw size={13} className="animate-spin" /> Queuing…</>
            ) : (
              <><Sparkles size={13} /> Add to Queue</>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── List view ────────────────────────────────────────────────────────────────
const FILTER_TAGS = ['All', ...Object.values(ANALYSIS_PRESENTATION).map(({ label }) => label)]

function AnalysisList({
  analyses,
  onOpen,
  onNew,
}: {
  analyses: Analysis[]
  onOpen:   (id: string) => void
  onNew:    () => void
}) {
  const [search, setSearch]   = useState('')
  const [filter, setFilter]   = useState('All')

  const visible = analyses.filter(a => {
    const matchSearch = search.trim() === '' ||
      a.title.toLowerCase().includes(search.toLowerCase()) ||
      a.preview.toLowerCase().includes(search.toLowerCase()) ||
      a.sources.toLowerCase().includes(search.toLowerCase())
    const matchFilter = filter === 'All' || a.tag === filter
    return matchSearch && matchFilter
  })

  return (
    <div className="flex h-full flex-col overflow-hidden bg-paper">
      {/* Top bar */}
      <div className="shrink-0 border-b border-outline bg-paper-bright px-4 pb-4 pt-5 sm:px-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-heading text-3xl font-bold tracking-tight">Analyses</h1>
            <p className="mt-1 text-sm text-ink-muted">
              {analyses.length} generated {analyses.length === 1 ? 'analysis' : 'analyses'}
            </p>
          </div>
          <button onClick={onNew} className="btn btn-primary shrink-0">
            <Plus size={15} strokeWidth={2.5} />
            New Analysis
          </button>
        </div>

        {/* Search + filter row */}
        <div className="flex items-center gap-3">
          <div className="flex max-w-xl flex-1 items-center gap-2 rounded border border-outline bg-paper px-3 py-2 focus-within:border-accent-blue">
            <Search size={13} className="text-ink-muted flex-shrink-0" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search analyses…"
              className="flex-1 bg-transparent font-body text-[13px] text-ink outline-none placeholder:text-ink-muted min-w-0"
            />
            {search && (
              <button onClick={() => setSearch('')} className="text-ink-muted hover:text-ink">
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        {/* Filter chips */}
        <div className="flex items-center gap-1.5 mt-3 flex-wrap">
          <Filter size={11} className="text-ink-muted flex-shrink-0" />
          {FILTER_TAGS.map(tag => (
            <button
              key={tag}
              onClick={() => setFilter(tag)}
              aria-pressed={filter === tag}
              className={`
                whitespace-nowrap rounded-full border px-2.5 py-1 text-xs transition-colors
                ${filter === tag
                  ? 'border-accent-signal/30 bg-signal-soft text-accent-signal'
                  : 'border-outline text-ink-muted hover:bg-paper-dim hover:text-ink'
                }
              `}
            >
              {tag}
            </button>
          ))}
        </div>
      </div>

      {/* Cards */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-6">
        {visible.length === 0 ? (
          <div className="mx-auto flex min-h-56 max-w-4xl flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-outline bg-paper-bright px-4 text-center">
            <FileText size={32} className="text-ink-muted/40" />
            <p className="font-mono text-[12px] text-ink-muted">
              {search || filter !== 'All' ? 'No analyses match your filter.' : 'No analyses yet.'}
            </p>
            {!search && filter === 'All' && (
              <button onClick={onNew} className="btn btn-outline text-[12px]">
                <Plus size={13} /> Generate your first analysis
              </button>
            )}
          </div>
        ) : (
          <div className="mx-auto grid max-w-5xl grid-cols-1 gap-4 xl:grid-cols-2">
            {visible.map(a => (
              <AnalysisCard key={a.id} analysis={a} onClick={() => onOpen(a.id)} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export function AnalysesPage() {
  const location = useLocation()
  const requestedAnalysis = (location.state as { analysisId?: string } | null)?.analysisId
  const { project, indexedFiles } = useProject()
  const { enqueue } = useJobQueue()
  const [analyses, setAnalyses]   = useState<Analysis[]>([])
  const [openId, setOpenId]       = useState<string | null>(null)
  const [showModal, setShowModal] = useState(false)
  const [modalPrefill, setModalPrefill] = useState<{ prompt: string; type: AnalysisType } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const rootPath = project?.type === 'folder' ? project.path : null

  useEffect(() => {
    let active = true
    let initialAnalysis = requestedAnalysis
    setOpenId(null)
    if (!rootPath) {
      setAnalyses([])
      setNotice('Open a local folder project to generate and persist analyses.')
      return () => { active = false }
    }
    setNotice('Loading saved analyses…')
    const load = () => listBackendAnalyses(rootPath)
      .then(items => {
        if (!active) return
        setAnalyses(items.map(toAnalysis))
        setNotice(null)
        const requestedId = sessionStorage.getItem('analysis-open-id') ?? initialAnalysis
        if (requestedId && items.some((item) => item.id === requestedId)) {
          setOpenId(requestedId)
          initialAnalysis = undefined
          sessionStorage.removeItem('analysis-open-id')
        }
      })
      .catch(error => {
        if (active) setNotice(error instanceof Error ? error.message : 'Could not load analyses')
      })
    void load()
    const handleComplete = (event: Event) => {
      if ((event as CustomEvent<{ projectPath: string }>).detail.projectPath === rootPath) void load()
    }
    window.addEventListener('sageweave:job-complete', handleComplete)
    const handleOpen = (event: Event) => {
      const id = (event as CustomEvent<string>).detail
      setOpenId(id)
      sessionStorage.removeItem('analysis-open-id')
    }
    window.addEventListener('sageweave:open-analysis', handleOpen)
    return () => { active = false; window.removeEventListener('sageweave:job-complete', handleComplete); window.removeEventListener('sageweave:open-analysis', handleOpen) }
  }, [rootPath, requestedAnalysis])

  useEffect(() => {
    const raw = localStorage.getItem('analysis-prefill')
    if (!raw) return
    localStorage.removeItem('analysis-prefill')
    try {
      const parsed = JSON.parse(raw) as { prompt?: string; type?: AnalysisType }
      if (parsed.prompt) {
        setModalPrefill({ prompt: parsed.prompt, type: parsed.type ?? 'architecture' })
        setShowModal(true)
      }
    } catch { /* ignore malformed hand-off */ }
  }, [])

  const openAnalysis  = (id: string) => setOpenId(id)
  const closeAnalysis = ()           => setOpenId(null)

  const handleFeedback = async (id: string, v: 'up' | 'down') => {
    if (!rootPath) return
    const current = analyses.find(item => item.id === id)
    const feedback = current?.feedback === v ? null : v
    try {
      const updated = await setBackendAnalysisFeedback(rootPath, id, feedback)
      setAnalyses(prev => prev.map(item => item.id === id ? toAnalysis(updated) : item))
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not save feedback')
    }
  }

  const handleDelete = async (id: string) => {
    if (!rootPath || !window.confirm('Delete this analysis from the active project?')) return
    try {
      await deleteBackendAnalysis(rootPath, id)
      setAnalyses(prev => prev.filter(a => a.id !== id))
      setOpenId(null)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not delete analysis')
    }
  }

  const handleCreate = async (prompt: string, type: typeof ANALYSIS_TYPES[number], verbosity: AnalysisVerbosity, targetPath: string) => {
    if (!rootPath) throw new Error('Open a local folder project first.')
    const settings = getChatSettings()
    const request = { rootPath, type: type.id, prompt: prompt.trim(), verbosity, targetPath: targetPath.trim() || undefined, provider: resolveChatProvider(settings), audienceLevel: settings.audienceLevel ?? 'mid' as const }
    enqueue(`${type.label}: ${prompt.trim().slice(0, 65)}`, rootPath, async () => {
      const response = await createBackendAnalysis(request)
      return { resultId: response.analysis.id }
    })
    setNotice('Analysis queued. Open the clock in the top bar to track it.')
  }

  const handleExport = async (analysis: Analysis) => {
    if (!rootPath) return
    try { await downloadBackendAnalysis(rootPath, analysis.backend) }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Could not export analysis') }
  }

  const handleShare = async (analysis: Analysis) => {
    try {
      await navigator.clipboard.writeText(analysis.markdown)
      setNotice('Analysis copied to the clipboard.')
    } catch {
      setNotice('Clipboard access was unavailable. Use Export to save the Markdown instead.')
    }
  }

  const currentAnalysis = analyses.find(a => a.id === openId) ?? null

  return (
    <AppShell>
      <div className="h-full overflow-hidden">
        {currentAnalysis ? (
          <AnalysisDetail
            analysis={currentAnalysis}
            onBack={closeAnalysis}
            onFeedback={handleFeedback}
            onDelete={handleDelete}
            onExport={handleExport}
            onShare={handleShare}
          />
        ) : (
          <AnalysisList
            analyses={analyses}
            onOpen={openAnalysis}
            onNew={() => {
              if (!rootPath) { setNotice('Open a local folder project first.'); return }
              setModalPrefill(null)
              setShowModal(true)
            }}
          />
        )}
      </div>

      {notice && (
        <button onClick={() => setNotice(null)} className="fixed bottom-5 right-5 z-40 max-w-md border-2 border-ink bg-accent-yellow px-4 py-3 text-left font-mono text-[11px] text-ink shadow-hard">
          {notice} <span className="ml-2 opacity-60">×</span>
        </button>
      )}

      {showModal && (
        <GenerateModal
          onClose={() => setShowModal(false)}
          onCreate={handleCreate}
          initialPrompt={modalPrefill?.prompt}
          initialType={modalPrefill?.type}
          scopeOptions={[...new Set(indexedFiles.flatMap(({ path }) => {
            const segments = path.split('/')
            return [...segments.slice(0, -1).map((_, index) => segments.slice(0, index + 1).join('/')), path]
          }))].sort().slice(0, 700)}
        />
      )}
    </AppShell>
  )
}
