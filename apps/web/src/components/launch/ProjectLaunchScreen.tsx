import { useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { FolderOpen, FileCode, FilePlus, ChevronRight, Sparkles, BookOpen, FlaskConical } from 'lucide-react'
import { SageWeaveLogo } from '@/components/ui/SageWeaveLogo'
import { useProject, type ProjectType } from '@/context/ProjectContext'
import { chooseBackendProjectFolder } from '@/services/rag/backendClient'
import { useDemoMode } from '@/context/DemoModeContext'

const MAX_SOURCE_BYTES = 5 * 1024 * 1024

// ─── Card option ─────────────────────────────────────────────────────────────
interface OptionCardProps {
  id: string
  type: ProjectType | 'learning'
  icon: typeof FolderOpen
  title: string
  description: string
  onSelect: (type: ProjectType | 'learning') => void
  loading: boolean
}

function OptionCard({ id, type, icon: Icon, title, description, onSelect, loading }: OptionCardProps) {
  return (
    <button
      id={id}
      onClick={() => onSelect(type)}
      disabled={loading}
      className="group flex w-full items-start gap-3 rounded-lg border border-outline bg-paper-bright p-4 text-left shadow-sm
        transition-colors duration-150 hover:border-accent-signal/50 hover:bg-signal-soft disabled:cursor-not-allowed disabled:opacity-50 sm:p-5"
    >
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-signal-soft text-accent-signal">
        <Icon size={19} strokeWidth={1.8} />
      </div>

      {/* Text */}
      <div className="min-w-0 flex-1">
        <span className="font-heading text-base font-bold tracking-tight">
          {title}
        </span>
        <p className="mt-1 text-sm leading-snug text-ink-muted">
          {description}
        </p>
      </div>

      {loading ? <span className="text-xs text-ink-muted" role="status">Opening…</span> : <ChevronRight size={15} className="mt-1 shrink-0 text-ink-muted group-hover:text-accent-signal" />}
    </button>
  )
}

// ─── Main launch screen ───────────────────────────────────────────────────────
export function ProjectLaunchScreen() {
  const { openProject } = useProject()
  const { setEnabled: setDemoMode } = useDemoMode()
  const navigate = useNavigate()
  const [loading, setLoading] = useState<ProjectType | 'learning' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const blankNameRef = useRef<HTMLInputElement>(null)
  const [showBlankForm, setShowBlankForm] = useState(false)
  const [blankName, setBlankName] = useState('')
  const [showPathForm, setShowPathForm] = useState(false)
  const [projectPath, setProjectPath] = useState('')

  const handleSelect = async (type: ProjectType | 'learning') => {
    setError(null)

    if (type === 'learning') {
      navigate('/self-learning')
      return
    }

    if (type === 'blank') {
      setShowBlankForm(true)
      return
    }

    if (type === 'folder') {
      setLoading('folder')
      try {
        // The local backend opens Windows File Explorer and returns the
        // absolute path needed by the indexer. A browser-only picker cannot.
        const folder = await chooseBackendProjectFolder()
        if (!folder) return
        await openProject({ type: 'folder', name: folder.name, path: folder.path })
      } catch (e) {
        setShowPathForm(true)
        setError(e instanceof Error
          ? `${e.message} You can paste an absolute path below instead.`
          : 'Could not open the folder picker. Paste an absolute path below instead.')
      } finally {
        setLoading(null)
      }
      return
    }

    fileInput.current?.click()
  }

  const fileInput = useRef<HTMLInputElement>(null)
  const openSelectedFile = async (file: File) => {
    setLoading('file')
    try {
      if (file.size > MAX_SOURCE_BYTES) throw new Error('Choose a text file up to 5 MB.')
      const bytes = await file.arrayBuffer()
      const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      if (content.includes('\0')) throw new Error('Choose a UTF-8 text file.')
      const digest = await crypto.subtle.digest('SHA-256', bytes)
      const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
      await openProject({
        type: 'file',
        name: file.name,
        path: file.name,
        storageId: `file:${file.name}:${fingerprint}`,
        rawFiles: [{ path: file.name, content }],
      })
    } catch (error) {
      setError(error instanceof TypeError ? 'Choose a UTF-8 text file.' : error instanceof Error ? error.message : 'Could not open the file.')
    } finally {
      setLoading(null)
    }
  }

  const handleCreateBlank = async () => {
    const name = blankName.trim() || 'Untitled Project'
    await openProject({ type: 'blank', name })
  }

  const handleOpenServerProject = async () => {
    const normalizedPath = projectPath.trim()
    if (!normalizedPath) {
      setError('Enter the absolute path to the project folder.')
      return
    }
    const name = normalizedPath.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || 'Local Project'
    setLoading('folder')
    setError(null)
    try {
      await openProject({ type: 'folder', name, path: normalizedPath })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not index this folder. Ensure the local backend is running.')
    } finally {
      setLoading(null)
    }
  }

  const options: Omit<OptionCardProps, 'onSelect' | 'loading'>[] = [
    {
      id: 'launch-open-folder',
      type: 'folder',
      icon: FolderOpen,
      title: 'Open Folder',
      description: 'Analyze an entire project directory — files, structure, dependencies, and symbols.',
    },
    {
      id: 'launch-open-file',
      type: 'file',
      icon: FileCode,
      title: 'Open File',
      description: 'Deep-dive into a single source file with AI-powered explanation and symbol analysis.',
    },
    {
      id: 'launch-new-blank',
      type: 'blank',
      icon: FilePlus,
      title: 'New Blank Project',
      description: 'Start fresh with an empty workspace and use the AI chat to explore and plan.',
    },
    {
      id: 'launch-self-learning',
      type: 'learning',
      icon: BookOpen,
      title: 'Self Learning',
      description: 'Study videos and your own documents with notes, retrieval, drawing, Kanban, and flashcards.',
    },
  ]

  return (
    <div className="relative flex min-h-[100dvh] w-full justify-center bg-paper px-4 py-6 sm:px-6 sm:py-12">
      <input
        ref={fileInput}
        id="launch-source-file"
        type="file"
        hidden
        onChange={event => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void openSelectedFile(file)
        }}
      />
      {/* Background grid */}
      <div
        className="absolute inset-0 pointer-events-none opacity-[0.04]"
        style={{
          backgroundImage: 'linear-gradient(#1A1A1A 1px, transparent 1px), linear-gradient(90deg, #1A1A1A 1px, transparent 1px)',
          backgroundSize: '40px 40px',
        }}
      />

      {/* Content card */}
      <div className="relative z-10 my-auto flex w-full max-w-[760px] flex-col gap-5 sm:gap-7">

        {/* Header */}
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <SageWeaveLogo size={36} />
            <div className="flex flex-col leading-none">
              <span className="font-heading font-bold text-[22px] tracking-tight text-ink">SageWeave</span>
              <span className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">v 2.2.0</span>
            </div>
          </div>

          <div>
            <h1 className="font-heading text-3xl font-bold leading-tight tracking-tight sm:text-display">
              Choose a Workspace
            </h1>
            <p className="font-body text-[14px] text-ink-dim mt-1 leading-relaxed">
              Choose how you'd like to get started — connect a local folder, open a single file,
              begin with a blank workspace, or open your personal study library.
            </p>
          </div>
        </div>

        {/* Option cards */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {options.map((o) => (
            <OptionCard
              key={o.id}
              {...o}
              onSelect={handleSelect}
              loading={loading === o.type}
            />
          ))}
        </div>

        <button
          id="launch-demo-mode"
          onClick={() => setDemoMode(true)}
          className="flex items-center justify-between gap-4 rounded-lg border border-accent-signal/25 bg-signal-soft px-4 py-3 text-left text-ink transition-colors hover:border-accent-signal"
        >
          <span className="flex items-center gap-3"><FlaskConical size={18} /><span><strong className="block font-mono text-[10px] uppercase tracking-widest">Explore Demo Mode</strong><span className="font-body text-[12px] text-ink-dim">Load clearly labelled sample data across the workspace.</span></span></span>
          <ChevronRight size={14} />
        </button>

        {/* Error */}
        {error && (
          <div className="flex items-center gap-2 px-4 py-2.5 border border-accent-red/50 bg-accent-red/5">
            <span className="font-mono text-[11px] text-accent-red">{error}</span>
          </div>
        )}

        {/* Blank project form */}
        {showBlankForm && (
          <div className="border-2 border-ink bg-paper-bright p-5 flex flex-col gap-4 animate-fadein">
            <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">New blank project</p>
            <input
              ref={blankNameRef}
              autoFocus
              type="text"
              placeholder="Project name…"
              value={blankName}
              onChange={e => setBlankName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleCreateBlank()}
              className="search-input py-2.5 text-[14px]"
              id="blank-project-name"
            />
            <div className="flex gap-3">
              <button
                id="blank-project-create"
                onClick={handleCreateBlank}
                className="btn btn-primary flex-1 justify-center"
              >
                <Sparkles size={14} strokeWidth={2} />
                Create & Open
              </button>
              <button
                onClick={() => setShowBlankForm(false)}
                className="btn btn-outline px-5"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Backend project path form */}
        {showPathForm && (
          <div className="border-2 border-ink bg-paper-bright p-5 flex flex-col gap-4 animate-fadein">
            <div className="flex flex-col gap-1">
              <p className="font-mono text-[11px] uppercase tracking-widest text-ink-muted">Index a local folder</p>
              <p className="font-body text-[12px] text-ink-dim leading-relaxed">
                The native folder picker was unavailable. Paste an absolute path instead; SageWeave sends it only to the local RAG server at <code className="font-mono text-[11px]">127.0.0.1:8765</code>.
              </p>
            </div>
            <input
              autoFocus
              type="text"
              placeholder={'E:\\projects\\my-app'}
              value={projectPath}
              onChange={e => setProjectPath(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && void handleOpenServerProject()}
              className="search-input py-2.5 text-[14px]"
              id="local-project-path"
            />
            <div className="flex gap-3">
              <button
                id="local-project-open"
                onClick={() => void handleOpenServerProject()}
                disabled={loading === 'folder'}
                className="btn btn-primary flex-1 justify-center disabled:opacity-50"
              >
                <FolderOpen size={14} strokeWidth={2} />
                {loading === 'folder' ? 'Indexing…' : 'Index & Open'}
              </button>
              <button onClick={() => setShowPathForm(false)} className="btn btn-outline px-5">Cancel</button>
            </div>
          </div>
        )}

        {/* Footer note */}
        <p className="font-mono text-[10px] text-ink-muted text-center -mt-4">
          Files stay local · No data leaves your machine unless you use a cloud AI model
        </p>
      </div>
    </div>
  )
}
