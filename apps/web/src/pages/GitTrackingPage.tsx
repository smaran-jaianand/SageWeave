import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {  ArrowDown, ArrowUp, ArrowUpRight, Archive, CheckCircle2,
  ChevronRight, Copy, FileCode2, FileDiff, FolderGit2, GitBranch,
  GitCommitHorizontal, History, Loader2, Network, RefreshCw, Search, Tag,
  TerminalSquare, UserRound,
} from 'lucide-react'
import { AppShell } from '@/components/layout/AppShell'
import { useProject } from '@/context/ProjectContext'
import { useProjectScopedState } from '@/hooks/useProjectScopedState'
import {  getBackendGitBlame,
  getBackendGitCommit,
  getBackendGitDiff,
  getBackendGitOverview,
  getBackendGitRefs,
  listBackendGitCommits,
  listBackendGitFileHistory,
  recordBackendHistory,
  type BackendGitBlameLine,
  type BackendGitChange,
  type BackendGitCommit,
  type BackendGitDiff,
  type BackendGitOverview,
  type BackendGitRefs,
} from '@/services/rag/backendClient'

type Section = 'changes' | 'commits' | 'repository'
type ChangeFilter = 'all' | 'staged' | 'unstaged' | 'untracked' | 'conflicted'

interface GitUiState {
  section: Section
  changeFilter: ChangeFilter
}

const DEFAULT_UI_STATE: GitUiState = { section: 'changes', changeFilter: 'all' }

function formatDate(value?: string | number | null) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function relativeTime(value?: string | number | null) {
  if (!value) return '—'
  const delta = Math.max(0, Date.now() - new Date(value).getTime())
  const minutes = Math.floor(delta / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

function changeColor(kind: BackendGitChange['kind']) {
  return {
    untracked: 'text-[#B45309] bg-[#FDE68A]',
    conflicted: 'text-white bg-accent-red',
    added: 'text-[#166534] bg-[#BBF7D0]',
    deleted: 'text-white bg-accent-red',
    renamed: 'text-[#1D4ED8] bg-[#BFDBFE]',
    copied: 'text-[#6B3FA0] bg-[#E9D5FF]',
    'type-changed': 'text-[#92400E] bg-[#FDE68A]',
    modified: 'text-[#92400E] bg-[#FEF3C7]',
  }[kind]
}

function changeCode(change: BackendGitChange) {
  if (change.kind === 'untracked') return 'U'
  if (change.kind === 'conflicted') return '!'
  if (change.kind === 'added') return 'A'
  if (change.kind === 'deleted') return 'D'
  if (change.kind === 'renamed') return 'R'
  if (change.kind === 'copied') return 'C'
  if (change.kind === 'type-changed') return 'T'
  return 'M'
}

function lineClass(line: string) {
  // Keep the diff in the Explorer editor's dark VS Code-like palette.
  if (line.startsWith('+') && !line.startsWith('+++')) return 'bg-[#143B2A] text-[#B5CEA8]'
  if (line.startsWith('-') && !line.startsWith('---')) return 'bg-[#4A2024] text-[#F48771]'
  if (line.startsWith('@@')) return 'bg-[#1C3654] text-[#9CDCFE]'
  if (line.startsWith('diff ') || line.startsWith('index ') || line.startsWith('---') || line.startsWith('+++')) return 'text-[#808080]'
  return 'text-[#D4D4D4]'
}

function SummaryStat({ label, value, accent }: { label: string; value: number | string; accent?: 'red' | 'yellow' | 'green' | 'blue' }) {
  const accentClass = {
    red: 'border-accent-red', yellow: 'border-accent-yellow', green: 'border-[#16A34A]', blue: 'border-[#0055FF]',
  }[accent ?? 'blue']
  return (
    <div className={`min-w-[96px] border-l-4 ${accentClass} px-3 py-1.5`}>
      <p className="font-mono text-[8px] uppercase tracking-widest text-ink-muted">{label}</p>
      <p className="font-heading text-[21px] leading-none font-bold text-ink mt-1">{value}</p>
    </div>
  )
}

function ChangeRow({ change, selected, onClick }: { change: BackendGitChange; selected: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-start gap-2.5 px-3 py-2.5 text-left border-b border-ink/10 transition-colors ${selected ? 'bg-ink text-paper-bright' : 'hover:bg-paper-dim'}`}
    >
      <span className={`mt-0.5 h-5 w-5 flex items-center justify-center font-mono text-[10px] font-bold border border-current ${selected ? 'text-accent-yellow' : changeColor(change.kind)}`}>
        {changeCode(change)}
      </span>
      <span className="flex-1 min-w-0">
        <span className={`block truncate font-mono text-[11px] font-semibold ${selected ? 'text-paper-bright' : 'text-ink'}`}>{change.displayPath}</span>
        <span className={`block mt-0.5 truncate font-mono text-[9px] ${selected ? 'text-paper-bright/55' : 'text-ink-muted'}`}>
          {change.label}{change.originalPath ? ` · from ${change.originalPath}` : ''}
        </span>
      </span>
      <ChevronRight size={13} className={`mt-1 flex-shrink-0 ${selected ? 'text-accent-yellow' : 'text-ink-muted'}`} />
    </button>
  )
}

function CommitRow({ commit, selected, onClick }: { commit: BackendGitCommit; selected: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`w-full text-left px-3 py-3 border-b border-ink/10 transition-colors ${selected ? 'bg-ink text-paper-bright' : 'hover:bg-paper-dim'}`}
    >
      <div className="flex gap-2 items-start">
        <GitCommitHorizontal size={16} className={`mt-0.5 flex-shrink-0 ${selected ? 'text-accent-yellow' : 'text-[#0055FF]'}`} />
        <span className="min-w-0 flex-1">
          <span className={`block font-body font-semibold text-[12px] leading-snug line-clamp-2 ${selected ? 'text-paper-bright' : 'text-ink'}`}>{commit.subject || '(no commit message)'}</span>
          <span className={`mt-1 flex items-center gap-2 font-mono text-[9px] ${selected ? 'text-paper-bright/55' : 'text-ink-muted'}`}>
            <span className="text-[#0055FF] bg-[#DBEAFE] px-1 py-px">{commit.shortHash}</span>
            <span className="truncate">{commit.author}</span>
            <span>{relativeTime(commit.authoredAt)}</span>
          </span>
        </span>
      </div>
    </button>
  )
}

function DiffViewer({ diff, loading, error }: { diff: BackendGitDiff | null; loading: boolean; error: string | null }) {
  if (loading) return <div className="flex-1 flex items-center justify-center bg-[#1E1E1E]"><Loader2 className="animate-spin text-[#6A9955]" size={20} /></div>
  if (error) return <div className="flex-1 bg-[#1E1E1E] p-5"><div className="border border-[#F44747] bg-[#4A2024] p-3 font-mono text-[11px] text-[#F48771]">{error}</div></div>
  if (!diff) return <div className="flex-1 flex items-center justify-center bg-[#1E1E1E] px-8 text-center font-mono text-[11px] text-[#6A9955]">Select a changed file to inspect its read-only diff.</div>
  if (!diff.content) return <div className="flex-1 bg-[#1E1E1E] p-5"><div className="border border-[#333] bg-[#252526] p-4 font-mono text-[11px] text-[#808080]">No {diff.mode} diff is available for this file.</div></div>
  return (
    <div className="flex-1 min-h-0 overflow-auto bg-[#1E1E1E]">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-[#333] bg-[#252526] px-4 py-2 font-mono text-[10px] text-[#D4D4D4]">
        <FileCode2 size={13} className="text-[#569CD6]" />
        <span className="truncate">{diff.path}</span>
        <span className="ml-auto border border-[#3E3E42] px-1.5 py-0.5 text-[8px] uppercase tracking-wider text-[#808080]">{diff.mode}</span>
      </div>
      <div className="min-w-full w-max py-3 font-mono text-[12px] leading-5" style={{ tabSize: 2 }}>
        {diff.content.split('\n').map((line, index) => (
          <div key={`${index}-${line.slice(0, 30)}`} className={`flex min-w-full w-max ${lineClass(line)}`}>
            <span aria-hidden className="w-12 flex-shrink-0 select-none border-r border-[#333] bg-[#252526] pr-3 text-right text-[#858585]">{index + 1}</span>
            <code className="block flex-1 whitespace-pre px-3">{line || '\u00A0'}</code>
          </div>
        ))}
      </div>
      {diff.truncated && <p className="sticky bottom-0 border-t border-[#333] bg-[#252526] px-4 py-2 font-mono text-[10px] text-[#CE9178]">Diff is truncated at 2 MB for a responsive view.</p>}
    </div>
  )
}

function EmptyState({ title, detail, icon: Icon }: { title: string; detail: string; icon: typeof FolderGit2 }) {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-3 px-8 text-center">
      <Icon size={36} className="text-ink-muted/40" />
      <h2 className="font-heading text-[20px] font-bold text-ink">{title}</h2>
      <p className="max-w-md font-body text-[13px] leading-relaxed text-ink-muted">{detail}</p>
    </div>
  )
}

export function GitTrackingPage() {
  const navigate = useNavigate()
  const { project } = useProject()
  const rootPath = project?.type === 'folder' ? project.path : null
  const [uiState, setUiState] = useProjectScopedState<GitUiState>('git-tracking', DEFAULT_UI_STATE)
  const [overview, setOverview] = useState<BackendGitOverview | null>(null)
  const [commits, setCommits] = useState<BackendGitCommit[]>([])
  const [refs, setRefs] = useState<BackendGitRefs | null>(null)
  const [selectedChange, setSelectedChange] = useState<BackendGitChange | null>(null)
  const [selectedCommit, setSelectedCommit] = useState<BackendGitCommit | null>(null)
  const [diff, setDiff] = useState<BackendGitDiff | null>(null)
  const [diffError, setDiffError] = useState<string | null>(null)
  const [fileHistory, setFileHistory] = useState<BackendGitCommit[]>([])
  const [blame, setBlame] = useState<BackendGitBlameLine[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [detailLoading, setDetailLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [diffMode, setDiffMode] = useState<'working' | 'staged' | 'head'>('working')

  const loadRepository = useCallback(async ({ manual = false } = {}) => {
    if (!rootPath) return
    setLoading(true)
    try {
      const nextOverview = await getBackendGitOverview(rootPath)
      setOverview(nextOverview)
      if (!nextOverview.repository.isRepository) {
        setCommits([])
        setRefs(null)
        setNotice(null)
        return
      }
      const [nextCommits, nextRefs] = await Promise.all([listBackendGitCommits(rootPath, 200), getBackendGitRefs(rootPath)])
      setCommits(nextCommits)
      setRefs(nextRefs)
      setNotice(null)
      if (manual) void recordBackendHistory({
        rootPath, assetType: 'git', action: 'refresh', query: 'Refreshed Git tracking workspace',
        resultPreview: `${nextOverview.summary?.total ?? 0} working-tree changes · ${nextCommits.length} commits`, status: 'success',
        model: 'git', provider: 'local', metadata: { readOnly: true },
      })
    } catch (error) {
      setOverview(null)
      setCommits([])
      setRefs(null)
      setNotice(error instanceof Error ? error.message : 'Could not inspect the Git repository.')
    } finally {
      setLoading(false)
    }
  }, [rootPath])

  useEffect(() => {
    setSelectedChange(null)
    setSelectedCommit(null)
    setDiff(null)
    setFileHistory([])
    setBlame([])
    if (!rootPath) {
      setOverview(null)
      setCommits([])
      setRefs(null)
      return
    }
    void loadRepository()
  }, [rootPath, loadRepository])

  useEffect(() => {
    if (!rootPath) return
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadRepository()
    }, 30_000)
    return () => window.clearInterval(id)
  }, [rootPath, loadRepository])

  const visibleChanges = useMemo(() => {
    const query = search.toLowerCase()
    return (overview?.changes ?? []).filter((change) => {
      const filterMatch = uiState.changeFilter === 'all'
        || (uiState.changeFilter === 'staged' && change.staged)
        || (uiState.changeFilter === 'unstaged' && change.unstaged)
        || change.kind === uiState.changeFilter
      return filterMatch && (!query || `${change.displayPath} ${change.label}`.toLowerCase().includes(query))
    })
  }, [overview?.changes, search, uiState.changeFilter])

  const visibleCommits = useMemo(() => {
    const query = search.toLowerCase()
    return commits.filter((commit) => !query || `${commit.subject} ${commit.author} ${commit.shortHash}`.toLowerCase().includes(query))
  }, [commits, search])

  const selectChange = useCallback(async (change: BackendGitChange, nextMode = diffMode) => {
    if (!rootPath) return
    setSelectedChange(change)
    setSelectedCommit(null)
    setDetailLoading(true)
    setDiff(null)
    setDiffError(null)
    setFileHistory([])
    setBlame([])
    try {
      const effectiveMode = change.kind === 'untracked' ? 'working' : nextMode
      // The diff is the primary detail. History and blame are supplementary;
      // an untracked file has no HEAD entry to blame and must not hide its diff.
      const nextDiff = await getBackendGitDiff(rootPath, change.path, effectiveMode)
      setDiff(nextDiff)
      void recordBackendHistory({
        rootPath, assetType: 'git', action: 'diff_view', query: change.displayPath,
        resultPreview: change.label, status: 'success', model: 'git', provider: 'local',
        metadata: { readOnly: true, mode: effectiveMode, path: change.path },
      })
      void Promise.allSettled([
        listBackendGitFileHistory(rootPath, change.path),
        change.kind === 'untracked' ? Promise.resolve([] as BackendGitBlameLine[]) : getBackendGitBlame(rootPath, change.path),
      ]).then(([historyResult, blameResult]) => {
        if (historyResult.status === 'fulfilled') setFileHistory(historyResult.value)
        if (blameResult.status === 'fulfilled') setBlame(blameResult.value)
      })
    } catch (error) {
      setDiffError(error instanceof Error ? error.message : 'Could not load this file diff.')
    } finally {
      setDetailLoading(false)
    }
  }, [diffMode, rootPath])

  const selectCommit = useCallback(async (commit: BackendGitCommit) => {
    if (!rootPath) return
    setSelectedCommit(commit)
    setSelectedChange(null)
    setDetailLoading(true)
    try {
      const detail = await getBackendGitCommit(rootPath, commit.hash)
      setSelectedCommit(detail)
      void recordBackendHistory({
        rootPath, assetType: 'git', action: 'commit_view', query: detail.subject,
        resultPreview: detail.shortHash, status: 'success', model: 'git', provider: 'local', metadata: { readOnly: true, hash: detail.hash },
      })
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not load the commit detail.')
    } finally {
      setDetailLoading(false)
    }
  }, [rootPath])

  const changeDiffMode = async (mode: 'working' | 'staged' | 'head') => {
    setDiffMode(mode)
    if (selectedChange) await selectChange(selectedChange, mode)
  }

  const copy = async (value: string, message: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setNotice(message)
    } catch {
      setNotice('Clipboard access is unavailable in this browser.')
    }
  }

  if (!rootPath) {
    return <AppShell topbarTitle="Git Tracking"><EmptyState icon={FolderGit2} title="Open a local project first" detail="Git tracking reads the repository belonging to the active folder. Choose a folder project to inspect its history and working tree." /></AppShell>
  }

  if (overview && !overview.repository.isRepository) {
    return <AppShell topbarTitle="Git Tracking"><EmptyState icon={FolderGit2} title="No Git repository found" detail="The active project folder is not inside a Git work tree. This page is intentionally read-only and will never initialise or alter a repository." /></AppShell>
  }

  const branch = overview?.branch
  const summary = overview?.summary

  return (
    <AppShell topbarTitle="Git Tracking">
      <div className="h-full flex flex-col overflow-hidden bg-paper">
        <header className="border-b-2 border-ink bg-paper-bright px-5 py-3 flex items-center gap-4 flex-shrink-0">
          <div className="min-w-0 flex items-center gap-3">
            <span className="h-9 w-9 flex items-center justify-center bg-ink text-accent-yellow border-2 border-ink"><FolderGit2 size={19} /></span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-heading font-bold text-[21px] leading-none text-ink truncate">{overview?.repository.name ?? project?.name ?? 'Project'}</h1>
                <span className="badge badge-muted text-[8px]">READ ONLY</span>
              </div>
              <p className="font-mono text-[9px] text-ink-muted mt-1 truncate" title={overview?.repository.rootPath ?? rootPath}>{overview?.repository.scopePath ? `repository / ${overview.repository.scopePath}` : overview?.repository.rootPath ?? rootPath}</p>
            </div>
          </div>

          <div className="ml-auto flex items-center gap-2">
            {branch && <span className="hidden lg:flex items-center gap-1.5 border border-ink/30 bg-paper px-2.5 py-1.5 font-mono text-[10px] text-ink"><GitBranch size={12} />{branch.detached ? 'DETACHED HEAD' : branch.head ?? 'INITIAL BRANCH'}</span>}
            {branch && (branch.ahead > 0 || branch.behind > 0) && <span className="hidden md:flex gap-2 font-mono text-[10px] text-ink-muted"><span className="flex gap-0.5 items-center"><ArrowUp size={11} />{branch.ahead}</span><span className="flex gap-0.5 items-center"><ArrowDown size={11} />{branch.behind}</span></span>}
            <button onClick={() => void loadRepository({ manual: true })} disabled={loading} className="btn btn-outline py-2 px-3 text-[10px] disabled:opacity-50" title="Refresh repository data">
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
        </header>

        <div className="border-b border-ink/20 px-5 py-2.5 flex gap-1 overflow-x-auto flex-shrink-0">
          {([
            ['changes', FileDiff, `Changes ${summary?.total ?? 0}`],
            ['commits', History, `History ${commits.length}`],
            ['repository', Network, 'Repository'],
          ] as const).map(([section, Icon, label]) => (
            <button key={section} onClick={() => setUiState(prev => ({ ...prev, section }))} className={`flex items-center gap-1.5 px-3 py-1.5 border font-mono text-[10px] uppercase tracking-wider ${uiState.section === section ? 'bg-ink border-ink text-paper-bright' : 'border-ink/25 text-ink-muted hover:text-ink hover:border-ink'}`}>
              <Icon size={12} /> {label}
            </button>
          ))}
          <span className="ml-auto hidden md:block self-center font-mono text-[9px] text-ink-muted">Git {overview?.repository.gitVersion ?? '…'} · data stays local</span>
        </div>

        <div className="flex-1 min-h-0 overflow-hidden">
          {uiState.section === 'changes' && (
            <div className="h-full flex min-w-0">
              <section className="w-[370px] min-w-[280px] max-w-[44%] border-r-2 border-ink flex flex-col bg-paper overflow-hidden">
                <div className="grid grid-cols-4 gap-px border-b border-ink/20 bg-ink/20 p-px">
                  <SummaryStat label="Changed" value={summary?.total ?? 0} accent="blue" />
                  <SummaryStat label="Staged" value={summary?.staged ?? 0} accent="green" />
                  <SummaryStat label="Untracked" value={summary?.untracked ?? 0} accent="yellow" />
                  <SummaryStat label="Conflicts" value={summary?.conflicts ?? 0} accent="red" />
                </div>
                <div className="p-3 border-b border-ink/15">
                  <div className="flex items-center gap-2 border border-ink/30 bg-paper-bright px-2 py-1.5">
                    <Search size={12} className="text-ink-muted" />
                    <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Filter changed files…" className="min-w-0 flex-1 bg-transparent outline-none font-mono text-[11px] text-ink placeholder:text-ink-muted" />
                  </div>
                  <div className="mt-2 flex gap-1 flex-wrap">
                    {(['all', 'staged', 'unstaged', 'untracked', 'conflicted'] as const).map((filter) => (
                      <button key={filter} onClick={() => setUiState(prev => ({ ...prev, changeFilter: filter }))} className={`px-1.5 py-1 border font-mono text-[8px] uppercase ${uiState.changeFilter === filter ? 'bg-ink text-paper-bright border-ink' : 'border-ink/25 text-ink-muted hover:border-ink'}`}>{filter}</button>
                    ))}
                  </div>
                </div>
                <div className="flex-1 min-h-0 overflow-y-auto">
                  {!loading && visibleChanges.length === 0 && <div className="px-6 py-12 text-center"><CheckCircle2 size={28} className="mx-auto text-[#16A34A]" /><p className="mt-2 font-mono text-[11px] text-ink-muted">{search || uiState.changeFilter !== 'all' ? 'No changes match this filter.' : 'Working tree is clean.'}</p></div>}
                  {visibleChanges.map((change) => <ChangeRow key={change.path} change={change} selected={selectedChange?.path === change.path} onClick={() => void selectChange(change)} />)}
                </div>
              </section>

              <section className="flex-1 min-w-0 flex flex-col overflow-hidden">
                {selectedChange ? <>
                  <div className="px-5 py-3 border-b border-ink/20 flex items-start gap-3 flex-shrink-0">
                    <span className={`h-7 w-7 flex items-center justify-center font-mono font-bold border border-current ${changeColor(selectedChange.kind)}`}>{changeCode(selectedChange)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-[12px] font-semibold text-ink break-all">{selectedChange.displayPath}</p>
                      <p className="font-mono text-[9px] text-ink-muted mt-0.5">{selectedChange.label}{selectedChange.originalPath ? ` · renamed from ${selectedChange.originalPath}` : ''}</p>
                    </div>
                    <button onClick={() => navigate('/explorer', { state: { filePath: selectedChange.displayPath } })} className="btn btn-outline py-1.5 px-2 text-[9px]" title="Open file in Explorer"><ArrowUpRight size={11} /> Explorer</button>
                  </div>
                  <div className="border-b border-ink/15 px-5 py-2 flex items-center gap-2 flex-shrink-0">
                    <span className="font-mono text-[9px] uppercase tracking-wider text-ink-muted">Diff against</span>
                    {(['working', 'staged', 'head'] as const).map((mode) => <button key={mode} disabled={selectedChange.kind === 'untracked' && mode !== 'working'} onClick={() => void changeDiffMode(mode)} className={`px-2 py-1 border font-mono text-[9px] uppercase disabled:opacity-35 ${diffMode === mode ? 'bg-ink text-paper-bright border-ink' : 'border-ink/25 text-ink-muted hover:border-ink'}`}>{mode}</button>)}
                  </div>
                  <DiffViewer diff={diff} loading={detailLoading} error={diffError} />
                  <div className="max-h-[34%] min-h-[128px] border-t-2 border-ink flex overflow-hidden bg-paper">
                    <div className="w-1/2 border-r border-ink/20 overflow-auto">
                      <p className="sticky top-0 bg-paper-dim px-4 py-2 font-mono text-[9px] uppercase tracking-widest text-ink-muted">File history · {fileHistory.length}</p>
                      {fileHistory.length ? fileHistory.map((commit) => <button key={commit.hash} onClick={() => void selectCommit(commit)} className="w-full text-left px-4 py-2 border-b border-ink/10 hover:bg-paper-bright"><p className="font-mono text-[10px] text-ink truncate">{commit.subject}</p><p className="font-mono text-[8px] text-ink-muted mt-0.5">{commit.shortHash} · {relativeTime(commit.authoredAt)}</p></button>) : <p className="px-4 py-3 font-mono text-[10px] text-ink-muted">No committed file history.</p>}
                    </div>
                    <div className="w-1/2 overflow-auto">
                      <p className="sticky top-0 bg-paper-dim px-4 py-2 font-mono text-[9px] uppercase tracking-widest text-ink-muted">Blame · first 200 lines</p>
                      {blame.length ? blame.map((line) => <div key={`${line.hash}-${line.line}`} className="px-3 py-1.5 border-b border-ink/10"><p className="font-mono text-[8px] text-ink-muted"><span className="text-[#0055FF]">{line.hash.slice(0, 7)}</span> · {line.author || 'Not committed'} · L{line.line}</p><p className="font-mono text-[9px] text-ink truncate">{line.content}</p></div>) : <p className="px-4 py-3 font-mono text-[10px] text-ink-muted">No blame data available.</p>}
                    </div>
                  </div>
                </> : <EmptyState icon={FileDiff} title="Inspect a change" detail="Select a file to view its working, staged, or HEAD diff; then browse its history and line-level blame." />}
              </section>
            </div>
          )}

          {uiState.section === 'commits' && (
            <div className="h-full flex min-w-0">
              <section className="w-[430px] min-w-[300px] max-w-[48%] border-r-2 border-ink flex flex-col overflow-hidden">
                <div className="p-3 border-b border-ink/15"><div className="flex items-center gap-2 border border-ink/30 bg-paper-bright px-2 py-1.5"><Search size={12} className="text-ink-muted" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search commits, authors, hashes…" className="min-w-0 flex-1 bg-transparent outline-none font-mono text-[11px] text-ink placeholder:text-ink-muted" /></div><p className="mt-2 font-mono text-[9px] text-ink-muted">Showing up to 200 reachable commits · inspection only</p></div>
                <div className="flex-1 overflow-y-auto">{visibleCommits.map((commit) => <CommitRow key={commit.hash} commit={commit} selected={selectedCommit?.hash === commit.hash} onClick={() => void selectCommit(commit)} />)}{!loading && visibleCommits.length === 0 && <p className="p-6 font-mono text-[11px] text-ink-muted">No commits match this search.</p>}</div>
              </section>
              <section className="flex-1 min-w-0 overflow-y-auto">
                {selectedCommit ? <div className="p-6 max-w-4xl">
                  <div className="flex items-start justify-between gap-3"><div><span className="badge badge-blue">Commit</span><h2 className="mt-3 font-heading text-[24px] leading-tight font-bold text-ink">{selectedCommit.subject || '(no commit message)'}</h2></div><button onClick={() => void copy(selectedCommit.hash, 'Commit hash copied.')} className="btn btn-outline py-1.5 px-2 text-[9px]"><Copy size={11} /> Copy hash</button></div>
                  <div className="mt-5 grid grid-cols-2 md:grid-cols-3 gap-4 border-y border-ink/20 py-4"><div><p className="font-mono text-[8px] uppercase text-ink-muted">Author</p><p className="font-mono text-[11px] text-ink mt-1 flex gap-1"><UserRound size={11} />{selectedCommit.author}</p></div><div><p className="font-mono text-[8px] uppercase text-ink-muted">Committed</p><p className="font-mono text-[11px] text-ink mt-1">{formatDate(selectedCommit.authoredAt)}</p></div><div><p className="font-mono text-[8px] uppercase text-ink-muted">Hash</p><p className="font-mono text-[11px] text-[#0055FF] mt-1">{selectedCommit.shortHash}</p></div></div>
                  {selectedCommit.body && <pre className="mt-5 whitespace-pre-wrap font-body text-[13px] leading-relaxed text-ink-dim">{selectedCommit.body}</pre>}
                  {selectedCommit.decorations.length > 0 && <div className="mt-4 flex flex-wrap gap-1">{selectedCommit.decorations.map((decoration) => <span key={decoration} className="badge badge-muted text-[8px]">{decoration}</span>)}</div>}
                  <div className="mt-6"><p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-2">Changed files · {selectedCommit.files?.length ?? 0}</p><div className="border border-ink/20">{selectedCommit.files?.map((file) => <div key={`${file.status}-${file.path}`} className="flex gap-3 px-3 py-2 border-b last:border-0 border-ink/10 font-mono text-[11px]"><span className="w-6 text-[#0055FF]">{file.status}</span><span className="text-ink break-all">{file.path}</span>{file.originalPath && <span className="text-ink-muted">← {file.originalPath}</span>}</div>)}</div></div>
                </div> : <EmptyState icon={GitCommitHorizontal} title="Explore the commit history" detail="Choose a commit to inspect its full message, author, refs, parentage, and changed files. Nothing here can create or change a commit." />}
              </section>
            </div>
          )}

          {uiState.section === 'repository' && (
            <div className="h-full overflow-y-auto p-5">
              <div className="max-w-6xl grid grid-cols-1 xl:grid-cols-2 gap-5">
                <section className="card p-0 overflow-hidden"><div className="px-4 py-3 bg-ink text-paper-bright flex items-center gap-2"><GitBranch size={15} className="text-accent-yellow" /><h2 className="font-mono text-[10px] uppercase tracking-widest">Branches · {refs?.branches.length ?? 0}</h2></div><div className="max-h-72 overflow-auto">{refs?.branches.map((branchRef) => <div key={branchRef.ref} className="px-4 py-3 border-b border-ink/10 last:border-0"><div className="flex items-center gap-2"><span className={`badge text-[8px] ${branchRef.type === 'local' ? 'badge-blue' : 'badge-muted'}`}>{branchRef.type}</span><span className="font-mono text-[11px] font-semibold text-ink">{branchRef.name}</span></div><p className="mt-1 font-mono text-[9px] text-ink-muted truncate">{branchRef.shortHash} · {branchRef.subject || 'No subject'}{branchRef.upstream ? ` · ↑ ${branchRef.upstream}` : ''}</p></div>) ?? <p className="p-4 font-mono text-[11px] text-ink-muted">Loading branches…</p>}</div></section>
                <section className="card p-0 overflow-hidden"><div className="px-4 py-3 bg-paper-dim border-b border-ink/20 flex items-center gap-2"><Network size={15} /><h2 className="font-mono text-[10px] uppercase tracking-widest">Remotes · {refs?.remotes.length ?? 0}</h2></div><div className="max-h-72 overflow-auto">{refs?.remotes.length ? refs.remotes.map((remote) => <div key={remote.name} className="px-4 py-3 border-b border-ink/10 last:border-0"><p className="font-mono text-[11px] font-semibold text-ink">{remote.name}</p><p className="mt-1 font-mono text-[9px] text-ink-muted break-all">fetch · {remote.fetchUrl ?? '—'}</p><p className="font-mono text-[9px] text-ink-muted break-all">push · {remote.pushUrl ?? '—'}</p></div>) : <p className="p-4 font-mono text-[11px] text-ink-muted">No remotes configured.</p>}</div></section>
                <section className="card p-0 overflow-hidden"><div className="px-4 py-3 bg-paper-dim border-b border-ink/20 flex items-center gap-2"><Tag size={15} /><h2 className="font-mono text-[10px] uppercase tracking-widest">Tags · {refs?.tags.length ?? 0}</h2></div><div className="max-h-72 overflow-auto">{refs?.tags.length ? refs.tags.map((tag) => <div key={tag.name} className="px-4 py-3 border-b border-ink/10 last:border-0"><p className="font-mono text-[11px] font-semibold text-ink">{tag.name}</p><p className="mt-1 font-mono text-[9px] text-ink-muted">{tag.shortHash} · {formatDate(tag.createdAt)}{tag.subject ? ` · ${tag.subject}` : ''}</p></div>) : <p className="p-4 font-mono text-[11px] text-ink-muted">No tags in this repository.</p>}</div></section>
                <section className="card p-0 overflow-hidden"><div className="px-4 py-3 bg-paper-dim border-b border-ink/20 flex items-center gap-2"><Archive size={15} /><h2 className="font-mono text-[10px] uppercase tracking-widest">Stashes · {refs?.stashes.length ?? 0}</h2></div><div className="max-h-72 overflow-auto">{refs?.stashes.length ? refs.stashes.map((stash) => <div key={stash.reference} className="px-4 py-3 border-b border-ink/10 last:border-0"><p className="font-mono text-[11px] font-semibold text-ink">{stash.reference}</p><p className="mt-1 font-mono text-[9px] text-ink-muted">{stash.message || stash.subject} · {formatDate(stash.createdAt)}</p></div>) : <p className="p-4 font-mono text-[11px] text-ink-muted">No stashes found.</p>}</div></section>
              </div>
              <section className="mt-5 max-w-6xl border-2 border-ink bg-accent-yellow px-4 py-3 flex gap-3"><TerminalSquare size={18} className="mt-0.5 flex-shrink-0" /><div><p className="font-mono text-[10px] font-bold uppercase tracking-widest">Read-only safeguards active</p><p className="font-body text-[12px] text-ink-dim mt-1">This workspace only runs Git inspection commands. Stage, commit, reset, stash, branch, fetch, pull, merge, rebase, and push controls are deliberately absent.</p></div></section>
            </div>
          )}
        </div>
        {notice && <button onClick={() => setNotice(null)} className="fixed bottom-5 right-5 z-40 max-w-md border-2 border-ink bg-accent-yellow px-4 py-3 text-left font-mono text-[11px] text-ink shadow-hard">{notice} <span className="ml-2 opacity-60">×</span></button>}
        {loading && !overview && <div className="absolute inset-0 flex items-center justify-center bg-paper/80"><Loader2 size={28} className="animate-spin text-ink-muted" /></div>}
      </div>
    </AppShell>
  )
}
