import { useState, useEffect } from 'react'
import {
  FileSearch, FolderSearch, Network, Layers, BookOpen,
  ArrowRight, Clock, Trash2,
} from 'lucide-react'
import { projectStorageIdentity, useProject } from '@/context/ProjectContext'
import { recentQueriesStorageKey } from '@/context/SessionContext'

interface QuickAction {
  id: string
  icon: typeof FileSearch
  label: string
  description: string
  intent: string
  command?: string
}

const QUICK_ACTIONS: QuickAction[] = [
  {
    id: 'analyze-file',
    icon: FileSearch,
    label: 'Analyze File',
    description: 'Deep analysis of any file — symbols, callers, patterns',
    intent: 'file_analysis',
    command: '/analyze <file>',
  },
  {
    id: 'analyze-folder',
    icon: FolderSearch,
    label: 'Analyze Folder',
    description: 'Roll-up summary of a directory and its entry points',
    intent: 'folder_analysis',
    command: '/analyze <folder>',
  },
  {
    id: 'project-report',
    icon: Layers,
    label: 'Project Report',
    description: 'Full architecture analysis written to .md',
    intent: 'project_analysis',
    command: '/report',
  },
  {
    id: 'context-graph',
    icon: Network,
    label: 'Open Graph',
    description: 'Visualize file + symbol dependency graph',
    intent: 'graph',
  },
  {
    id: 'docs',
    icon: BookOpen,
    label: 'Documentation',
    description: 'Import and search library documentation',
    intent: 'docs',
  },
]

interface QuickActionsPanelProps {
  onAction?: (action: QuickAction) => void
  onRecentQuery?: (query: string) => void
}

export function QuickActionsPanel({ onAction, onRecentQuery }: QuickActionsPanelProps) {
  const { project } = useProject()
  const storageKey = recentQueriesStorageKey(projectStorageIdentity(project))

  const [recentQueries, setRecentQueries] = useState<string[]>([])

  useEffect(() => {
    try {
      const stored = localStorage.getItem(storageKey)
      if (stored) {
        setRecentQueries(JSON.parse(stored))
      } else {
        setRecentQueries([])
      }
    } catch {
      setRecentQueries([])
    }
  }, [storageKey])

  const handleClearHistory = () => {
    setRecentQueries([])
    try {
      localStorage.removeItem(storageKey)
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="flex flex-col h-full overflow-y-auto bg-paper">
      {/* Quick Actions Section */}
      <div className="border-b border-ink/20">
        <div className="px-4 py-2.5 border-b border-ink/10 bg-paper-bright">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-ink-muted">
            Quick Actions
          </span>
        </div>
        {QUICK_ACTIONS.map(({ id, icon: Icon, label, description, command, ...rest }) => (
          <button
            key={id}
            id={`quick-action-${id}`}
            onClick={() => onAction?.({ id, icon: Icon, label, description, command, ...rest } as QuickAction)}
            className="w-full flex items-start gap-3 px-4 py-3 hover:bg-paper-dim
              border-b border-ink/10 last:border-0 transition-colors text-left group"
          >
            <div className="w-7 h-7 border border-ink/30 flex items-center justify-center
              group-hover:bg-accent-yellow group-hover:border-ink transition-colors flex-shrink-0 mt-0.5">
              <Icon size={13} strokeWidth={1.8} className="text-ink-dim group-hover:text-ink" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold text-ink uppercase tracking-wide">
                  {label}
                </span>
                {command && (
                  <span className="font-mono text-[9px] text-ink-muted border border-ink/20 px-1.5 py-0.5 bg-paper-dim flex-shrink-0">
                    {command}
                  </span>
                )}
              </div>
              <p className="font-body text-[11px] text-ink-dim mt-0.5 leading-snug">
                {description}
              </p>
            </div>
            <ArrowRight size={11} strokeWidth={2} className="text-ink-muted flex-shrink-0 mt-2 opacity-0 group-hover:opacity-100 transition-opacity" />
          </button>
        ))}
      </div>

      {/* Recent Queries Section */}
      <div className="flex-1 flex flex-col min-h-0">
        <div className="px-4 py-2.5 border-b border-ink/10 flex items-center justify-between bg-paper-bright">
          <div className="flex items-center gap-1.5">
            <Clock size={11} strokeWidth={2} className="text-ink-muted" />
            <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-ink-muted">
              Recent Queries
            </span>
          </div>
          {recentQueries.length > 0 && (
            <button
              onClick={handleClearHistory}
              className="text-ink-muted hover:text-accent-red transition-colors p-1"
              title="Clear recent queries"
            >
              <Trash2 size={10} />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto">
          {recentQueries.length === 0 ? (
            <div className="px-4 py-6 flex flex-col items-center gap-1.5 text-center">
              <span className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">No history yet</span>
              <p className="font-body text-[11px] text-ink-muted leading-snug">
                Your past queries will appear here once you start chatting.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-ink/10">
              {recentQueries.map((query, idx) => (
                <button
                  key={idx}
                  onClick={() => onRecentQuery?.(query)}
                  className="w-full flex items-center justify-between px-4 py-2.5 text-left hover:bg-paper-dim transition-colors group"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[10px] text-ink-muted group-hover:text-accent-yellow">›</span>
                    <span className="font-mono text-[11px] text-ink group-hover:font-semibold truncate">
                      {query}
                    </span>
                  </div>
                  <ArrowRight size={10} className="text-ink-muted opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
