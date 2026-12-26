import { useState, useRef, useEffect, useCallback } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Search, Mic, MicOff, Settings, FlaskConical, Clock3, X, CheckCircle2, AlertTriangle, Menu } from 'lucide-react'
import { SearchPaletteModal } from '@/components/ui/SearchPaletteModal'
import { useDemoMode } from '@/context/DemoModeContext'
import { useJobQueue } from '@/context/JobQueueContext'
import { useProject } from '@/context/ProjectContext'

// ─── Mic hook — real browser MediaStream API ──────────────────────────────────
type MicState = 'idle' | 'requesting' | 'listening' | 'denied' | 'unsupported'

function useMic() {
  const [state, setState] = useState<MicState>('idle')
  const [volume, setVolume]   = useState(0)
  const streamRef  = useRef<MediaStream | null>(null)
  const analyserRef= useRef<AnalyserNode | null>(null)
  const rafRef     = useRef<number>(0)
  const ctxRef     = useRef<AudioContext | null>(null)

  const stop = useCallback(() => {
    cancelAnimationFrame(rafRef.current)
    streamRef.current?.getTracks().forEach(t => t.stop())
    ctxRef.current?.close()
    streamRef.current  = null
    analyserRef.current= null
    ctxRef.current     = null
    setVolume(0)
    setState('idle')
  }, [])

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState('unsupported'); return
    }
    setState('requesting')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const ctx      = new AudioContext()
      const src      = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      src.connect(analyser)
      ctxRef.current      = ctx
      analyserRef.current = analyser
      setState('listening')

      // Volume meter animation
      const data = new Uint8Array(analyser.frequencyBinCount)
      const tick = () => {
        analyser.getByteFrequencyData(data)
        const avg = data.reduce((s, v) => s + v, 0) / data.length
        setVolume(Math.min(100, avg * 2))
        rafRef.current = requestAnimationFrame(tick)
      }
      rafRef.current = requestAnimationFrame(tick)
    } catch {
      setState('denied')
      setTimeout(() => setState('idle'), 3000)
    }
  }, [])

  const toggle = useCallback(() => {
    state === 'listening' ? stop() : start()
  }, [state, stop, start])

  useEffect(() => () => stop(), [stop])

  return { state, volume, toggle, stop }
}

// ─── TopBar ───────────────────────────────────────────────────────────────────
interface TopBarProps {
  title?:      string
  breadcrumb?: string[]
  navigationOpen: boolean
  onToggleNavigation: () => void
  searchPaletteOpen: boolean
  onOpenSearch: () => void
  onCloseSearch: () => void
}

export function TopBar({ title, breadcrumb, navigationOpen, onToggleNavigation, searchPaletteOpen, onOpenSearch, onCloseSearch }: TopBarProps) {
  const navigate = useNavigate()
  const { enabled: demoMode, toggle: toggleDemoMode } = useDemoMode()
  const { jobs, remove, clearFinished } = useJobQueue()
  const { project } = useProject()
  const { state: micState, volume, toggle: toggleMic } = useMic()
  const [queueOpen, setQueueOpen] = useState(false)
  const activeJobs = jobs.filter((job) => job.status === 'queued' || job.status === 'running').length

  // Keyboard shortcut: Ctrl+K / Cmd+K → open search palette
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        onOpenSearch()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onOpenSearch])

  const micLabel =
    micState === 'listening'   ? 'Stop listening'   :
    micState === 'requesting'  ? 'Requesting mic…'  :
    micState === 'denied'      ? 'Mic access denied' :
    micState === 'unsupported' ? 'Mic not supported' :
    'Voice input'

  return (
    <header className="topbar">
      <button
        type="button"
        id="workspace-nav-toggle"
        className="icon-button md:hidden"
        onClick={onToggleNavigation}
        aria-label={navigationOpen ? 'Close workspace navigation' : 'Open workspace navigation'}
        aria-controls="workspace-navigation"
        aria-expanded={navigationOpen}
      >
        {navigationOpen ? <X size={17} /> : <Menu size={17} />}
      </button>
      <Link to="/" className="topbar-brand" aria-label="SageWeave overview" onClick={navigationOpen ? onToggleNavigation : undefined}>
        <span className="signal-mark" aria-hidden="true" />
        <span>SageWeave</span>
      </Link>
      {(title || breadcrumb) && (
        <span className="hidden min-w-0 max-w-xs truncate border-l border-outline pl-4 font-mono text-xs text-ink-muted lg:block" title={breadcrumb?.join(' › ') || title}>
          {breadcrumb ? breadcrumb.join(' › ') : title}
        </span>
      )}

      <div className="ml-auto flex items-center">
        <button
          onClick={onOpenSearch}
          className="topbar-search"
          aria-label="Search repository"
          id="topbar-search"
        >
          <Search size={15} aria-hidden="true" />
          <span className="hidden flex-1 truncate text-left sm:inline">Search files and symbols…</span>
          <kbd className="hidden rounded border border-outline px-1 font-mono text-[10px] lg:inline">Ctrl K</kbd>
        </button>
      </div>

      {/* ── Search Palette Modal ─────────────────────────────────── */}
      <SearchPaletteModal
        isOpen={searchPaletteOpen}
        onClose={onCloseSearch}
      />

      {/* ── Right actions ──────────────────────────────────────── */}
      <div className="flex shrink-0 items-center gap-1 sm:gap-2">

        <div className="relative">
          <button id="topbar-job-queue" onClick={() => setQueueOpen((open) => !open)} aria-label={`Jobs${activeJobs ? `, ${activeJobs} active` : ''}`} aria-expanded={queueOpen} title="Analysis job queue" className="icon-button relative">
            <Clock3 size={16} className={activeJobs ? 'text-accent-blue' : 'text-ink'} />
            {activeJobs > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center bg-accent-yellow px-0.5 font-mono text-[8px] font-bold text-ink">{activeJobs}</span>}
          </button>
          {queueOpen && <>
            <button className="fixed inset-0 z-40 cursor-default" aria-label="Close job queue" onClick={() => setQueueOpen(false)} />
            <div className="fixed right-3 top-[var(--topbar-height)] z-50 w-[min(380px,calc(100vw-24px))] overflow-hidden rounded-lg border border-outline bg-paper-bright shadow-lg sm:absolute sm:right-0 sm:top-[calc(100%+8px)]">
              <div className="flex items-center justify-between border-b border-ink px-3 py-2"><div><p className="font-heading text-sm font-bold">Analysis jobs</p><p className="font-mono text-[9px] text-ink-muted">One job runs at a time. You can keep working.</p></div><button onClick={() => setQueueOpen(false)} aria-label="Close"><X size={14} /></button></div>
              <div className="max-h-80 overflow-y-auto">{jobs.length ? jobs.map((job) => <div key={job.id} className="flex gap-2 border-b border-ink/15 px-3 py-3"><span className="pt-0.5">{job.status === 'complete' ? <CheckCircle2 size={14} className="text-[#166534]" /> : job.status === 'failed' ? <AlertTriangle size={14} className="text-accent-red" /> : <Clock3 size={14} className={job.status === 'running' ? 'animate-pulse text-[#0055FF]' : 'text-ink-muted'} />}</span><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold">{job.title}</p><p className="truncate font-mono text-[8px] text-ink-muted" title={job.projectPath}>{job.projectPath}</p><p className="mt-1 font-mono text-[9px] font-bold uppercase">{job.status}{job.error ? ` · ${job.error}` : ''}</p>{job.status === 'complete' && (project?.path === job.projectPath ? <button className="mt-1 font-mono text-[9px] text-[#0055FF] underline" onClick={() => { if (job.resultId) { sessionStorage.setItem('analysis-open-id', job.resultId); window.dispatchEvent(new CustomEvent('sageweave:open-analysis', { detail: job.resultId })) } navigate('/analyses'); setQueueOpen(false) }}>View analysis</button> : <p className="mt-1 font-mono text-[8px] text-ink-muted">Open this project to view the result.</p>)}</div>{job.status !== 'running' && <button onClick={() => remove(job.id)} aria-label={`Remove ${job.title}`} className="self-start text-ink-muted hover:text-accent-red"><X size={12} /></button>}</div>) : <p className="p-5 text-center font-mono text-[10px] text-ink-muted">No jobs yet. Queue an analysis to see progress here.</p>}</div>
              {jobs.some((job) => job.status === 'complete' || job.status === 'failed') && <button onClick={clearFinished} className="w-full border-t border-ink px-3 py-2 text-left font-mono text-[9px] font-bold uppercase hover:bg-paper-dim">Clear finished</button>}
            </div>
          </>}
        </div>

        <button
          id="topbar-demo-mode"
          onClick={toggleDemoMode}
          title={demoMode ? 'Turn off simulated data' : 'Preview SageWeave with clearly labelled simulated data'}
          aria-label={demoMode ? 'Demo on' : 'Demo'}
          aria-pressed={demoMode}
          className={`icon-button gap-1.5 sm:w-auto sm:px-2.5 ${demoMode ? 'border-accent-signal/40 bg-signal-soft text-accent-signal' : ''}`}
        >
          <FlaskConical size={15} /><span className="hidden text-xs font-medium sm:inline">{demoMode ? 'Demo on' : 'Demo'}</span>
        </button>

        {/* Mic button */}
        <div className="relative">
          <button
            id="topbar-mic"
            onClick={toggleMic}
            title={micLabel}
            aria-label={micLabel}
            className={`
              icon-button relative overflow-hidden
              ${micState === 'listening'
                ? 'border-accent-yellow bg-accent-yellow text-ink'
                : micState === 'denied' || micState === 'unsupported'
                ? 'border-accent-red text-accent-red'
                : 'border-ink hover:bg-paper-dim text-ink'
              }
            `}
          >
            {/* Pulse ring when listening */}
            {micState === 'listening' && (
              <span
                className="absolute inset-0 border-2 border-accent-yellow animate-ping rounded-none opacity-50"
                style={{ animationDuration: '1s' }}
              />
            )}
            {/* Volume bar fill */}
            {micState === 'listening' && (
              <span
                className="absolute bottom-0 left-0 right-0 bg-ink/20 transition-all"
                style={{ height: `${volume}%` }}
              />
            )}
            {micState === 'listening'
              ? <MicOff size={15} strokeWidth={1.8} className="relative z-10" />
              : <Mic    size={15} strokeWidth={1.8} className="relative z-10" />
            }
          </button>

          {/* Status tooltip */}
          {(micState === 'denied' || micState === 'unsupported') && (
            <div className="absolute top-full mt-1.5 right-0 bg-accent-red text-white font-mono text-[9px] px-2 py-1 whitespace-nowrap z-50 pointer-events-none">
              {micState === 'denied' ? 'Mic access denied' : 'Not supported'}
            </div>
          )}
        </div>

        {/* Settings button */}
        <button
          id="topbar-settings"
          onClick={() => navigate('/settings')}
          title="Settings"
          aria-label="Settings"
          className="icon-button"
        >
          <Settings size={15} strokeWidth={1.8} />
        </button>

        {/* Profile button */}
        <button
          id="topbar-profile"
          onClick={() => navigate('/profile')}
          title="Profile"
          aria-label="Profile"
          className="icon-button profile-button font-heading font-bold"
        >
          SJ
        </button>
      </div>
    </header>
  )
}
