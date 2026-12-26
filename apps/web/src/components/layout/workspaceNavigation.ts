import {
  LayoutGrid, FolderOpen, GitFork, BarChart2, History, BarChart3,
  Radio, FolderGit2, Navigation, CircuitBoard, Settings, FileText, HelpCircle,
  type LucideIcon,
} from 'lucide-react'

interface WorkspaceLink {
  to: string
  icon: LucideIcon
  label: string
  quickAccess?: boolean
}

export const workspaceLinks: WorkspaceLink[] = [
  { to: '/', icon: LayoutGrid, label: 'Overview', quickAccess: true },
  { to: '/explorer', icon: FolderOpen, label: 'Explorer', quickAccess: true },
  { to: '/graph', icon: GitFork, label: 'Graph', quickAccess: true },
  { to: '/analyses', icon: BarChart2, label: 'Analyses', quickAccess: true },
  { to: '/history', icon: History, label: 'History', quickAccess: true },
  { to: '/metrics', icon: BarChart3, label: 'Metrics', quickAccess: true },
  { to: '/sensor-data', icon: Radio, label: 'Sensor Data' },
  { to: '/git', icon: FolderGit2, label: 'Git Tracking' },
  { to: '/autonomy', icon: Navigation, label: 'AutoNav' },
  { to: '/electronics', icon: CircuitBoard, label: 'Electronics' },
]

export const supportLinks: WorkspaceLink[] = [
  { to: '/settings', icon: Settings, label: 'Settings', quickAccess: true },
  { to: '/docs', icon: FileText, label: 'Docs' },
  { to: '/help', icon: HelpCircle, label: 'Help' },
]
