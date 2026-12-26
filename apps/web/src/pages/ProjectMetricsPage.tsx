import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {  Boxes, BrainCircuit, Braces,
  Database, Download, FileCode2, GitFork, Layers3, RefreshCw,
  Tags, TriangleAlert, Workflow,
} from 'lucide-react'
import { AppShell } from '@/components/layout/AppShell'
import { useProject } from '@/context/ProjectContext'
import {  backendHealth,
  getBackendRagStatus,
  type BackendRagStatus,
} from '@/services/rag/backendClient'
import { getChatSettings, resolveChatProvider } from '@/services/chat/providerSettings'
import { downloadProjectMetricsReport, type ProjectMetricsReport } from '@/services/metrics/projectMetricsReport'

function formatBytes(bytes?: number) {
  if (!bytes) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`
}

function formatDate(value?: string | number | null) {
  if (!value) return 'Not indexed yet'
  if (typeof value === 'string' && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(value)) return value
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Not indexed yet'
    : date.toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function statusText(status: 'idle' | 'indexing' | 'complete' | 'error') {
  return { idle: 'Waiting to index', indexing: 'Indexing now', complete: 'Indexed', error: 'Indexing failed' }[status]
}

function MetricCard({ label, value, detail, icon }: { label: string; value: string | number; detail?: string; icon: React.ReactNode }) {
  return (
    <div className="border border-ink bg-paper-bright p-4 shadow-hard-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[9px] uppercase tracking-widest text-ink-muted">{label}</span>
        <span className="text-[#0055FF]">{icon}</span>
      </div>
      <p className="mt-2 font-heading text-[28px] font-bold leading-none text-ink">{value}</p>
      {detail && <p className="mt-2 font-mono text-[9px] leading-relaxed text-ink-muted">{detail}</p>}
    </div>
  )
}

function SectionTitle({ eyebrow, title, detail }: { eyebrow: string; title: string; detail?: string }) {
  return (
    <div className="mb-3">
      <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-ink-muted">{eyebrow}</p>
      <h2 className="mt-1 font-heading text-[23px] font-bold leading-none text-ink">{title}</h2>
      {detail && <p className="mt-1.5 max-w-3xl font-body text-[12px] leading-relaxed text-ink-muted">{detail}</p>}
    </div>
  )
}

function SystemCard({ icon, title, state, detail, tone = 'green' }: { icon: React.ReactNode; title: string; state: string; detail: string; tone?: 'green' | 'yellow' | 'blue' }) {
  const toneClass = { green: 'border-[#16A34A] text-[#166534]', yellow: 'border-accent-yellow text-[#92400E]', blue: 'border-[#0055FF] text-[#1D4ED8]' }[tone]
  return (
    <div className="border border-ink bg-paper-bright p-4">
      <div className="flex items-start gap-3">
        <span className={`flex h-8 w-8 items-center justify-center border ${toneClass}`}>{icon}</span>
        <div className="min-w-0">
          <p className="font-mono text-[11px] font-bold text-ink">{title}</p>
          <p className={`mt-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider ${toneClass.split(' ')[toneClass.split(' ').length - 1]}`}>{state}</p>
        </div>
      </div>
      <p className="mt-3 font-body text-[12px] leading-relaxed text-ink-dim">{detail}</p>
    </div>
  )
}

export function ProjectMetricsPage() {
  const { project, stats, indexedFiles: projectFiles, graphEdges: projectGraphEdges, triggerReindex } = useProject()
  const rootPath = project?.type === 'folder' ? project.path : null
  const [ragStatus, setRagStatus] = useState<BackendRagStatus | null>(null)
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [reindexing, setReindexing] = useState(false)
  const refreshSequence = useRef(0)

  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current
    if (!rootPath) {
      setRagStatus(null)
      setBackendOnline(null)
      return
    }
    setLoading(true)
    try {
      const [nextRag, isHealthy] = await Promise.all([getBackendRagStatus(rootPath), backendHealth()])
      if (sequence !== refreshSequence.current) return
      setRagStatus(nextRag.indexedAt === null ? null : nextRag)
      setBackendOnline(isHealthy)
      setNotice(null)
    } catch (error) {
      if (sequence !== refreshSequence.current) return
      setRagStatus(null)
      setBackendOnline(false)
      setNotice(error instanceof Error ? error.message : 'Could not load project metrics.')
    } finally {
      if (sequence === refreshSequence.current) setLoading(false)
    }
  }, [rootPath])

  useEffect(() => {
    refreshSequence.current += 1
    setRagStatus(null)
    setBackendOnline(null)
  }, [rootPath])
  useEffect(() => { void refresh() }, [refresh, stats.lastIndexed])
  useEffect(() => {
    const handleComplete = (event: Event) => {
      if ((event as CustomEvent<{ projectPath: string }>).detail.projectPath === rootPath) void refresh()
    }
    window.addEventListener('sageweave:job-complete', handleComplete)
    return () => window.removeEventListener('sageweave:job-complete', handleComplete)
  }, [refresh, rootPath])

  const provider = resolveChatProvider(getChatSettings())
  const hasIndex = stats.indexingStatus === 'complete'
  const indexedFiles = ragStatus?.files ?? (hasIndex ? stats.totalFiles : null)
  const symbolCount = ragStatus?.symbols ?? (hasIndex ? projectFiles.reduce((total, file) => total + file.symbols.length, 0) : null)
  const graphEdges = ragStatus ? ragStatus.fileEdges + ragStatus.symbolEdges : (hasIndex ? projectGraphEdges.length : null)
  const graphDensity = indexedFiles && graphEdges !== null ? (graphEdges / indexedFiles).toFixed(1) : 'NULL'
  const indexProgress = stats.indexingStatus === 'complete' ? 100 : stats.indexingProgress ?? 0
  const languageList = stats.languages

  const systems = useMemo(() => [
    {
      name: 'RAG retrieval', state: ragStatus ? 'Active' : 'Awaiting index',
      detail: ragStatus?.retrieval ?? 'Index a local folder to enable full-text retrieval, path and symbol boosts, graph expansion, and generated knowledge.',
    },
    {
      name: 'Graph representation', state: ragStatus ? 'Active' : 'Awaiting index',
      detail: ragStatus ? `${ragStatus.files} file nodes, ${ragStatus.symbols} symbols, ${ragStatus.fileEdges} file edges, and ${ragStatus.symbolEdges} symbol edges are stored locally.` : 'File and symbol relationships are generated at indexing time.',
    },
    {
      name: 'Vector knowledge', state: ragStatus ? 'Local only' : 'Awaiting index',
      detail: ragStatus?.embeddings ?? 'Generated explanations and analyses are retrieved through local feature vectors after a project is indexed.',
    },
    {
      name: 'Index storage', state: ragStatus ? 'SQLite local' : 'Awaiting index',
      detail: ragStatus ? `${formatBytes(ragStatus.databaseBytes)} stored in the project-local RAG database. No hosted vector store is used.` : 'The index will be stored in the active project cache directory.',
    },
  ], [ragStatus])

  const reindexProject = async () => {
    setReindexing(true)
    setNotice(null)
    try {
      await triggerReindex()
      if (rootPath) await refresh()
      setNotice('Project index and metrics updated.')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not re-index project.')
    } finally {
      setReindexing(false)
    }
  }

  const apis = useMemo(() => {
    const providerLabel = provider
      ? `${provider.id === 'ollama' ? 'Ollama local' : provider.id} - ${provider.model || 'default model'}`
      : 'Retrieval-only mode'
    return [
      { name: 'SageWeave local API', state: backendOnline ? 'Connected' : 'Unavailable', detail: 'Local Fastify API at 127.0.0.1:8765 for indexing, files, graphs, RAG, analyses, history, and Git inspection.' },
      { name: 'Generation provider', state: provider ? 'Configured' : 'Not configured', detail: provider ? `${providerLabel}. Credentials remain in local browser settings and are never included in this report.` : 'No model provider is selected. Queries return local retrieved evidence without model synthesis.' },
      { name: 'Embedding service', state: 'Local', detail: 'No external embedding API is used. Generated knowledge uses local hashed feature vectors persisted in SQLite.' },
    ]
  }, [backendOnline, provider])

  const downloadReport = async () => {
    setExporting(true)
    try {
      const report: ProjectMetricsReport = {
        projectName: project?.name ?? 'Project',
        projectPath: rootPath ?? undefined,
        createdAt: new Date(),
        overview: [
          { label: 'Indexed files', value: indexedFiles === null ? 'NULL' : String(indexedFiles) },
          { label: 'Source lines', value: hasIndex ? stats.sourceLines : 'NULL' },
          { label: 'Languages', value: hasIndex ? String(languageList.length) : 'NULL' },
          { label: 'Tech signals', value: hasIndex ? String(stats.techStack.length) : 'NULL' },
          { label: 'Graph relationships', value: graphEdges === null ? 'NULL' : String(graphEdges) },
          { label: 'Generated knowledge', value: ragStatus ? String(ragStatus.generations) : 'NULL' },
        ],
        indexing: [
          { label: 'Index status', value: statusText(stats.indexingStatus) },
          { label: 'Index progress', value: `${indexProgress}%` },
          { label: 'Last indexed', value: formatDate(ragStatus?.indexedAt ?? stats.lastIndexed) },
          { label: 'Knowledge chunks', value: ragStatus ? String(ragStatus.chunks) : 'NULL' },
          { label: 'Symbols', value: symbolCount === null ? 'NULL' : String(symbolCount) },
          { label: 'Database size', value: ragStatus ? formatBytes(ragStatus.databaseBytes) : 'NULL' },
        ],
        systems,
        techStack: stats.techStack,
        languages: languageList.map(({ name, pct }) => ({ name, pct })),
        apis,
      }
      await downloadProjectMetricsReport(report)
      setNotice('Project metrics PDF downloaded locally.')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not create the PDF report.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <AppShell topbarTitle="Project Metrics">
      <div className="h-full overflow-y-auto bg-paper">
        <div className="mx-auto max-w-7xl px-6 py-6 lg:px-8">
          <header className="flex flex-wrap items-start gap-4 border-b-2 border-ink pb-5">
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[9px] uppercase tracking-[0.22em] text-ink-muted">Project intelligence</p>
              <h1 className="mt-1 font-heading text-[34px] font-bold leading-none text-ink">{project?.name ?? 'Project'} Metrics</h1>
              <p className="mt-2 max-w-3xl font-body text-[13px] leading-relaxed text-ink-muted">A local view of index health, retrieval and graph systems, vector storage, detected stack, and configured service boundaries.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => void refresh()} disabled={!rootPath || loading} className="btn btn-outline px-3 py-2 text-[10px] disabled:cursor-not-allowed disabled:opacity-45"><RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh</button>
              <button onClick={() => void downloadReport()} disabled={exporting} className="btn btn-primary px-3 py-2 text-[10px] disabled:cursor-not-allowed disabled:opacity-45"><Download size={12} /> {exporting ? 'Creating PDF…' : 'Download PDF'}</button>
            </div>
          </header>

          <section className="mt-6">
            <SectionTitle eyebrow="At a glance" title="Project profile" />
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <MetricCard label="Files" value={indexedFiles ?? 'NULL'} detail="Indexed source files" icon={<FileCode2 size={16} />} />
              <MetricCard label="Source lines" value={hasIndex ? stats.sourceLines : 'NULL'} detail="Across indexed files" icon={<Braces size={16} />} />
              <MetricCard label="Languages" value={hasIndex ? languageList.length : 'NULL'} detail="Detected by indexer" icon={<Tags size={16} />} />
              <MetricCard label="Symbols" value={symbolCount ?? 'NULL'} detail="Indexed code symbols" icon={<Boxes size={16} />} />
              <MetricCard label="Graph edges" value={graphEdges ?? 'NULL'} detail={`${graphDensity} per indexed file`} icon={<GitFork size={16} />} />
              <MetricCard label="Knowledge" value={ragStatus?.generations ?? 'NULL'} detail={`${ragStatus?.generationAccesses ?? 'NULL'} retrieval accesses`} icon={<BrainCircuit size={16} />} />
            </div>
          </section>

          <section className="mt-8 grid grid-cols-1 gap-5 xl:grid-cols-[1.15fr_0.85fr]">
            <div className="border-2 border-ink bg-paper-bright p-5">
              <SectionTitle eyebrow="Index status" title={statusText(stats.indexingStatus)} detail="Re-index the current project to refresh file, symbol, graph, and retrieval metrics." />
              <div className="mt-5 flex items-center gap-4">
                <div className="relative h-20 w-20 flex-shrink-0"><svg viewBox="0 0 36 36" className="h-full w-full -rotate-90"><path className="fill-none stroke-paper-dim" strokeWidth="4" d="M18 2.0845a15.9155 15.9155 0 0 1 0 31.831" /><path className={stats.indexingStatus === 'error' ? 'fill-none stroke-accent-red' : 'fill-none stroke-[#0055FF]'} strokeWidth="4" strokeDasharray={`${indexProgress}, 100`} d="M18 2.0845a15.9155 15.9155 0 0 1 0 31.831" /></svg><span className="absolute inset-0 flex items-center justify-center font-mono text-[12px] font-bold text-ink">{indexProgress}%</span></div>
                <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${stats.indexingStatus === 'complete' ? 'bg-[#16A34A]' : stats.indexingStatus === 'error' ? 'bg-accent-red' : 'bg-accent-yellow'}`} /> <span className="font-mono text-[11px] font-bold text-ink">{statusText(stats.indexingStatus)}</span></div><p className="mt-2 font-mono text-[10px] text-ink-muted">Last indexed: {formatDate(ragStatus?.indexedAt ?? stats.lastIndexed)}</p><p className="mt-1 font-mono text-[10px] text-ink-muted">{ragStatus ? `${ragStatus.chunks} chunks - ${formatBytes(ragStatus.databaseBytes)} local database` : 'Waiting for backend index status.'}</p></div>
              </div>
              <button onClick={() => void reindexProject()} disabled={!project || reindexing || stats.indexingStatus === 'indexing'} className="btn btn-outline mt-5 disabled:cursor-not-allowed disabled:opacity-45"><RefreshCw size={12} className={reindexing ? 'animate-spin' : ''} /> {reindexing ? 'Re-indexing…' : 'Re-index project'}</button>
            </div>
            <div className="border-2 border-ink bg-ink p-5 text-paper-bright">
              <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-accent-yellow">Local-first boundary</p>
              <h2 className="mt-2 font-heading text-[22px] font-bold leading-tight">Metrics stay on this machine.</h2>
              <p className="mt-3 font-body text-[13px] leading-relaxed text-paper-bright/70">Project counts, graph shape, RAG state, and the PDF report are calculated locally. A configured cloud LLM may receive retrieved context only when you ask it to generate an answer.</p>
              <div className="mt-5 grid grid-cols-2 gap-3 border-t border-paper-bright/20 pt-4"><div><p className="font-mono text-[8px] uppercase tracking-widest text-paper-bright/50">Backend API</p><p className="mt-1 font-mono text-[11px] text-paper-bright">{backendOnline ? 'Connected' : 'Checking / offline'}</p></div><div><p className="font-mono text-[8px] uppercase tracking-widest text-paper-bright/50">Vector mode</p><p className="mt-1 font-mono text-[11px] text-paper-bright">Local feature vectors</p></div></div>
            </div>
          </section>

          <section className="mt-8">
            <SectionTitle eyebrow="Architecture" title="System breakdown" detail="These are the active storage and retrieval layers behind this project. The vector layer is local and separate from the file and symbol dependency graphs." />
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              <SystemCard icon={<BrainCircuit size={16} />} title="RAG retrieval" state={ragStatus ? 'Active' : 'Awaiting index'} detail={ragStatus?.retrieval ?? 'Index a folder to build retrieval context.'} />
              <SystemCard icon={<Workflow size={16} />} title="Graph representation" state={ragStatus ? 'Active' : 'Awaiting index'} detail={ragStatus ? `${ragStatus.fileEdges} file edges and ${ragStatus.symbolEdges} symbol edges from the current index.` : 'File imports, references, and symbol links are created during indexing.'} tone="blue" />
              <SystemCard icon={<Layers3 size={16} />} title="Vector knowledge" state={ragStatus ? 'Local only' : 'Awaiting index'} detail={ragStatus?.embeddings ?? 'Generated knowledge uses local vectors after indexing.'} tone="yellow" />
              <SystemCard icon={<Database size={16} />} title="SQLite storage" state={ragStatus ? 'Active' : 'Awaiting index'} detail={ragStatus ? `${formatBytes(ragStatus.databaseBytes)} of project-local RAG data. No hosted vector database is configured.` : 'Indexes are stored locally in the active project cache.'} />
            </div>
          </section>

          <section className="mt-8 grid grid-cols-1 gap-5 xl:grid-cols-2">
            <div className="border-2 border-ink bg-paper-bright p-5">
              <SectionTitle eyebrow="Stack profile" title="Tech stack and languages" />
              <div className="flex flex-wrap gap-2">{stats.techStack.length ? stats.techStack.map((item) => <span key={item} className="badge badge-blue">{item}</span>) : <span className="font-mono text-[11px] text-ink-muted">No framework signals detected yet.</span>}</div>
              <div className="mt-6 border-y border-ink/15 py-4"><div className="flex h-3 overflow-hidden border border-ink/20 bg-paper-dim">{languageList.map((language) => <span key={language.name} className="h-full" style={{ width: `${language.pct}%`, background: language.color }} title={`${language.name}: ${language.pct}%`} />)}</div><div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">{languageList.map((language) => <div key={language.name} className="flex items-center gap-2"><span className="h-2 w-2" style={{ background: language.color }} /><span className="font-mono text-[10px] text-ink">{language.name}</span><span className="ml-auto font-mono text-[10px] text-ink-muted">{language.pct}%</span></div>)}</div></div>
              <div className="grid grid-cols-3 gap-3"><div><p className="font-mono text-[8px] uppercase tracking-widest text-ink-muted">Chunks</p><p className="mt-1 font-heading text-[19px] font-bold text-ink">{ragStatus?.chunks ?? '—'}</p></div><div><p className="font-mono text-[8px] uppercase tracking-widest text-ink-muted">File edges</p><p className="mt-1 font-heading text-[19px] font-bold text-ink">{ragStatus?.fileEdges ?? '—'}</p></div><div><p className="font-mono text-[8px] uppercase tracking-widest text-ink-muted">Symbol edges</p><p className="mt-1 font-heading text-[19px] font-bold text-ink">{ragStatus?.symbolEdges ?? '—'}</p></div></div>
            </div>
            <div className="border-2 border-ink bg-paper-bright p-5">
              <SectionTitle eyebrow="Connectivity" title="APIs and services" detail="Connection names and model choices are visible, while credentials are intentionally excluded." />
              <div className="divide-y divide-ink/15 border-y border-ink/15">{apis.map((api) => <div key={api.name} className="flex gap-3 py-3"><span className={`mt-1 h-2.5 w-2.5 flex-shrink-0 rounded-full ${api.state === 'Connected' || api.state === 'Configured' || api.state === 'Local' ? 'bg-[#16A34A]' : 'bg-accent-yellow'}`} /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-baseline gap-x-2"><p className="font-mono text-[11px] font-bold text-ink">{api.name}</p><span className="font-mono text-[9px] uppercase tracking-wider text-ink-muted">{api.state}</span></div><p className="mt-1 font-body text-[12px] leading-relaxed text-ink-muted">{api.detail}</p></div></div>)}</div>
              <div className="mt-5 flex items-start gap-2 border border-accent-yellow bg-accent-yellow/10 px-3 py-2.5"><TriangleAlert size={14} className="mt-0.5 flex-shrink-0 text-[#92400E]" /><p className="font-body text-[11px] leading-relaxed text-ink-dim">This page reports configuration and local service availability. It does not send a prompt or project source to a model provider.</p></div>
            </div>
          </section>
        </div>
        {notice && <button onClick={() => setNotice(null)} className="fixed bottom-5 right-5 z-40 max-w-md border-2 border-ink bg-accent-yellow px-4 py-3 text-left font-mono text-[11px] text-ink shadow-hard">{notice} <span className="ml-2 opacity-60">x</span></button>}
      </div>
    </AppShell>
  )
}
