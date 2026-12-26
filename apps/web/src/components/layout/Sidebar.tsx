import { NavLink, useNavigate } from 'react-router-dom'
import { Plus, LogOut } from 'lucide-react'
import { SageWeaveLogo } from '@/components/ui/SageWeaveLogo'
import { useProject } from '@/context/ProjectContext'
import { useDemoMode } from '@/context/DemoModeContext'
import { supportLinks, workspaceLinks } from './workspaceNavigation'

export function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const navigate = useNavigate()
  const { project, stats, closeProject } = useProject()
  const { enabled: demoMode } = useDemoMode()
  const indexStatus = stats.indexingStatus === 'complete' ? 'Ready'
    : stats.indexingStatus === 'error' ? 'Index failed'
    : stats.indexingStatus === 'indexing' ? 'Indexing…' : 'Workspace'

  return (
    <aside className="sidebar">
      {project && (
        <div className="flex items-center gap-3 border-b border-outline px-2 pb-4 pt-1">
          <SageWeaveLogo size={32} />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold" title={project.path || project.name}>{project.name}</p>
            <p className="text-xs text-ink-muted">{demoMode ? 'Demo workspace' : 'Local workspace'}</p>
          </div>
        </div>
      )}

      <div className="py-3">
        <button onClick={() => { onNavigate(); navigate('/analyses') }} className="btn btn-primary w-full justify-center">
          <Plus size={15} />
          New Analysis
        </button>
      </div>

      <nav className="flex flex-1 flex-col gap-0.5" aria-label="Workspace">
        {workspaceLinks.map(({ to, icon: Icon, label }) => (
          <NavLink key={to} to={to} end={to === '/'} onClick={onNavigate} className="nav-item">
            <Icon size={16} strokeWidth={1.8} />
            {label}
          </NavLink>
        ))}
      </nav>

      <nav className="mt-3 flex flex-col gap-0.5 border-t border-outline pt-3" aria-label="Preferences and support">
        {supportLinks.map(({ to, icon: Icon, label }) => (
          <NavLink key={to} to={to} onClick={onNavigate} className="nav-item">
            <Icon size={16} strokeWidth={1.8} />
            {label}
          </NavLink>
        ))}
        <button
          id="sidebar-close-project"
          onClick={closeProject}
          title="Close project and return to launch screen"
          className="nav-item w-full text-left hover:text-accent-red"
        >
          <LogOut size={16} strokeWidth={1.8} />
          Close Project
        </button>
      </nav>

      <div className="mt-3 flex items-center justify-between border-t border-outline px-2 pt-3 text-xs text-ink-muted">
        <span className="font-mono">v2.2.0</span>
        <span className="flex items-center gap-1.5">
          <span className={'h-1.5 w-1.5 rounded-full ' + (indexStatus === 'Index failed' ? 'bg-accent-red' : indexStatus === 'Ready' ? 'bg-accent-signal' : 'bg-ink-muted')} />
          {indexStatus}
        </span>
      </div>
    </aside>
  )
}
