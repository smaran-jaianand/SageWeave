import { RefreshCw, CheckCircle2 } from 'lucide-react'
import { useProject } from '@/context/ProjectContext'
import type { ProjectStats } from '@/types/chat'

function IndexingStatusBadge({
  status,
  progress,
  lastIndexed,
  onReindex,
}: {
  status: ProjectStats['indexingStatus']
  progress?: number
  lastIndexed?: string
  onReindex: () => void
}) {
  if (status === 'indexing') {
    return (
      <div className="flex items-center gap-1.5 bg-accent-yellow/10 px-2 py-0.5 border border-accent-yellow/40">
        <RefreshCw size={10} className="animate-spin text-accent-yellow" />
        <span className="font-mono text-[9px] font-bold text-ink">
          Indexing… {progress ?? 0}%
        </span>
      </div>
    )
  }

  if (status === 'complete') {
    return (
      <button
        onClick={onReindex}
        className="flex items-center gap-1.5 hover:bg-paper-dim px-1.5 py-0.5 border border-ink/20 transition-colors group"
        title="Click to re-index project files"
      >
        <CheckCircle2 size={10} className="text-[#4EC9B0] flex-shrink-0" />
        <span className="font-mono text-[9px] text-ink-muted group-hover:text-ink truncate">
          Indexed {lastIndexed ? `· ${lastIndexed}` : ''}
        </span>
        <RefreshCw size={9} className="text-ink-muted opacity-0 group-hover:opacity-100 transition-opacity ml-0.5" />
      </button>
    )
  }

  return (
    <button
      onClick={onReindex}
      className="flex items-center gap-1 text-ink-muted hover:text-ink font-mono text-[9px] border border-ink/20 px-1.5 py-0.5 bg-paper-dim"
      title="Click to index project"
    >
      <RefreshCw size={9} />
      <span>Not indexed</span>
    </button>
  )
}

export function ProjectStatsPanel() {
  const { project, stats, triggerReindex } = useProject()

  return (
    <div className="flex flex-col gap-0 border-b-2 border-ink bg-paper flex-shrink-0">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-ink/20 bg-paper-bright">
        <span
          className="font-mono text-[11px] font-bold uppercase tracking-wider text-ink truncate max-w-[120px]"
          title={project?.name}
        >
          {project?.name ?? 'No project'}
        </span>
        <IndexingStatusBadge
          status={stats.indexingStatus}
          progress={stats.indexingProgress}
          lastIndexed={stats.lastIndexed}
          onReindex={triggerReindex}
        />
      </div>

      {/* Stats row */}
      <div className="grid grid-cols-3 divide-x divide-ink/20 border-b border-ink/20">
        <div className="px-3 py-2 flex flex-col gap-0.5">
          <span className="font-mono text-[8px] uppercase tracking-widest text-ink-muted">Files</span>
          <span className="font-heading font-bold text-[18px] text-ink leading-none">
            {stats.totalFiles > 0 ? stats.totalFiles : '—'}
          </span>
        </div>
        <div className="px-3 py-2 flex flex-col gap-0.5">
          <span className="font-mono text-[8px] uppercase tracking-widest text-ink-muted">Lines</span>
          <span className="font-heading font-bold text-[18px] text-ink leading-none">
            {stats.sourceLines !== '—' ? stats.sourceLines : '—'}
          </span>
        </div>
        <div className="px-3 py-2 flex flex-col gap-0.5">
          <span className="font-mono text-[8px] uppercase tracking-widest text-ink-muted">Languages</span>
          <span className="font-heading font-bold text-[18px] text-ink leading-none">
            {stats.languages.length > 0 ? stats.languages.length : '—'}
          </span>
        </div>
      </div>

      {/* Languages mini distribution bar */}
      {stats.languages.length > 0 && (
        <div className="px-3 py-2 border-b border-ink/10 flex flex-col gap-1.5 bg-paper">
          <div className="flex h-1.5 w-full bg-paper-dim border border-ink/10 overflow-hidden">
            {stats.languages.map((l) => (
              <div
                key={l.name}
                className="h-full transition-all duration-300"
                style={{ width: `${l.pct}%`, backgroundColor: l.color }}
                title={`${l.name}: ${l.pct}%`}
              />
            ))}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {stats.languages.slice(0, 3).map((l) => (
              <div key={l.name} className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: l.color }} />
                <span className="font-mono text-[9px] text-ink-dim">
                  {l.name} <span className="text-ink-muted">({l.pct}%)</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
