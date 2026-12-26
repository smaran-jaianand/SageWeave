import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, Outlet, useNavigate } from 'react-router-dom'
import { useProject } from '@/context/ProjectContext'
import { ProjectLaunchScreen } from '@/components/launch/ProjectLaunchScreen'
import { IndexingProgressBar } from '@/components/ui/IndexingProgressBar'
import { ActivityTracker } from '@/components/tracking/ActivityTracker'
import {
  applyApplicationTheme,
  getThemePreference,
  SETTINGS_CHANGED_EVENT,
} from '@/services/settings/appPreferences'

const OverviewPage = lazy(() => import('@/pages/OverviewPage').then(module => ({ default: module.OverviewPage })))
const ExplorerPage = lazy(() => import('@/pages/ExplorerPage').then(module => ({ default: module.ExplorerPage })))
const GraphPage = lazy(() => import('@/pages/GraphPage').then(module => ({ default: module.GraphPage })))
const AnalysesPage = lazy(() => import('@/pages/AnalysesPage').then(module => ({ default: module.AnalysesPage })))
const HistoryPage = lazy(() => import('@/pages/HistoryPage').then(module => ({ default: module.HistoryPage })))
const SettingsPage = lazy(() => import('@/pages/SettingsPage').then(module => ({ default: module.SettingsPage })))
const SensorDataPage = lazy(() => import('@/pages/SensorDataPage').then(module => ({ default: module.SensorDataPage })))
const GitTrackingPage = lazy(() => import('@/pages/GitTrackingPage').then(module => ({ default: module.GitTrackingPage })))
const AutonomyPage = lazy(() => import('@/pages/AutonomyPage').then(module => ({ default: module.AutonomyPage })))
const ProjectMetricsPage = lazy(() => import('@/pages/ProjectMetricsPage').then(module => ({ default: module.ProjectMetricsPage })))
const DocsPage = lazy(() => import('@/pages/DocsPage').then(module => ({ default: module.DocsPage })))
const HelpPage = lazy(() => import('@/pages/HelpPage').then(module => ({ default: module.HelpPage })))
const ProfilePage = lazy(() => import('@/pages/ProfilePage').then(module => ({ default: module.ProfilePage })))
const SelfLearningPage = lazy(() => import('@/pages/SelfLearningPage').then(module => ({ default: module.SelfLearningPage })))
const ElectronicsPage = lazy(() => import('@/pages/ElectronicsPage').then(module => ({ default: module.ElectronicsPage })))

function ApplicationThemeController() {
  useEffect(() => {
    const syncTheme = () => applyApplicationTheme(getThemePreference())
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handleSystemThemeChange = () => {
      if (getThemePreference() === 'system') syncTheme()
    }

    syncTheme()
    window.addEventListener(SETTINGS_CHANGED_EVENT, syncTheme)
    window.addEventListener('storage', syncTheme)
    media.addEventListener('change', handleSystemThemeChange)
    return () => {
      window.removeEventListener(SETTINGS_CHANGED_EVENT, syncTheme)
      window.removeEventListener('storage', syncTheme)
      media.removeEventListener('change', handleSystemThemeChange)
    }
  }, [])

  return null
}

/** Application-level navigation shortcuts documented on the Settings page. */
function ApplicationKeyboardShortcuts() {
  const navigate = useNavigate()

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '')) return

      const routes: Record<string, string> = {
        '1': '/',
        '2': '/explorer',
        '3': '/graph',
        '4': '/analyses',
        '5': '/sensor-data',
        '6': '/git',
        '7': '/metrics',
        '8': '/autonomy',
        ',': '/settings',
      }
      const route = routes[event.key]
      if (!route) return
      event.preventDefault()
      navigate(route)
    }

    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [navigate])

  return null
}

function ProjectRuntime() {
  return (
    <>
      <ApplicationKeyboardShortcuts />
      <IndexingProgressBar />
      <ActivityTracker />
      <Outlet />
    </>
  )
}

function App() {
  const { project } = useProject()

  return (
    <BrowserRouter>
      <ApplicationThemeController />
      <Suspense fallback={<p className="p-6 text-sm text-ink-muted" role="status">Loading workspace…</p>}>
        <Routes>
          <Route path="/self-learning" element={<SelfLearningPage />} />
          <Route path="/self-learning/topic/:topicId" element={<SelfLearningPage />} />
          {project ? (
            <Route element={<ProjectRuntime />}>
              <Route path="/"          element={<OverviewPage />} />
              <Route path="/explorer"  element={<ExplorerPage />} />
              <Route path="/graph"     element={<GraphPage />} />
              <Route path="/analyses"  element={<AnalysesPage />} />
              <Route path="/sensor-data" element={<SensorDataPage />} />
              <Route path="/git"       element={<GitTrackingPage />} />
              <Route path="/autonomy"  element={<AutonomyPage />} />
              <Route path="/electronics" element={<ElectronicsPage />} />
              <Route path="/metrics"   element={<ProjectMetricsPage />} />
              <Route path="/history"   element={<HistoryPage />} />
              <Route path="/settings"  element={<SettingsPage />} />
              <Route path="/docs"      element={<DocsPage />} />
              <Route path="/help"      element={<HelpPage />} />
              <Route path="/profile"   element={<ProfilePage />} />
              <Route path="*"          element={<Navigate to="/" replace />} />
            </Route>
          ) : <Route path="*" element={<ProjectLaunchScreen />} />}
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

export default App
