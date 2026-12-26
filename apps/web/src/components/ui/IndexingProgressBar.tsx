import { useEffect, useState } from 'react'
import { DatabaseZap, CheckCircle2, LoaderCircle } from 'lucide-react'
import { useProject } from '@/context/ProjectContext'

function getStageLabel(progress: number): string {
  if (progress < 20) return 'Scanning files…'
  if (progress < 45) return 'Indexing project…'
  if (progress < 65) return 'Parsing symbols…'
  if (progress < 85) return 'Building graph…'
  if (progress < 100) return 'Finalising…'
  return 'Done'
}

export function IndexingProgressBar() {
  const { project, stats } = useProject()
  const [visible, setVisible] = useState(false)
  const [showDone, setShowDone] = useState(false)

  const isIndexing = stats.indexingStatus === 'indexing'
  const isDone = stats.indexingStatus === 'complete'

  // Track visibility lifecycle
  useEffect(() => {
    if (isIndexing) {
      setVisible(true)
      setShowDone(false)
    } else if (isDone && visible) {
      setShowDone(true)
      // Brief "Done" flash before hiding
      const t = setTimeout(() => setVisible(false), 1800)
      return () => clearTimeout(t)
    }
  }, [isIndexing, isDone, visible])

  if (!project || !visible) return null

  const progress = Math.max(4, Math.min(stats.indexingProgress ?? 0, 100))
  const stage = getStageLabel(progress)

  return (
    <div className="fixed inset-x-0 top-0 z-[100] border-b-2 border-ink bg-paper-bright shadow-[0_3px_0_#1A1A1A] animate-fadein">
      <div className="flex items-center justify-between gap-4 px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`flex h-6 w-6 flex-shrink-0 items-center justify-center border-2 border-ink ${showDone ? 'bg-[#16A34A]' : 'bg-accent-yellow'}`}
          >
            {showDone
              ? <CheckCircle2 size={13} strokeWidth={2.3} className="text-white" />
              : <DatabaseZap  size={13} strokeWidth={2.3} className="text-ink"  />
            }
          </span>

          {showDone ? (
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#16A34A]">
              Indexed <span className="text-ink-muted">{project.name}</span>
            </span>
          ) : (
            <>
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink">
                {stage} <span className="font-normal text-ink-muted">{project.name}</span>
              </span>
              <LoaderCircle size={12} strokeWidth={2.2} className="animate-spin text-accent-blue flex-shrink-0" />
            </>
          )}
        </div>

        <span className="font-mono text-[10px] font-bold tabular-nums text-ink-muted flex-shrink-0">
          {progress}%
        </span>
      </div>

      {/* Progress track */}
      <div className="h-[5px] border-t border-ink/20 bg-paper-dim relative overflow-hidden">
        {/* Shimmer sweep */}
        {!showDone && (
          <div
            className="absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent animate-shimmer"
            style={{ backgroundSize: '200% 100%' }}
          />
        )}
        <div
          className={`h-full border-r-2 border-ink transition-[width] duration-500 ease-out ${showDone ? 'bg-[#16A34A]' : 'bg-accent-yellow'}`}
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  )
}
