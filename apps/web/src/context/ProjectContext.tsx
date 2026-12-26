import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
  type ReactNode,
} from 'react'
import type { Node, Edge } from 'reactflow'
import type { GraphNodeData } from '@/components/ui/GraphCanvas'
import type { ProjectStats } from '@/types/chat'
import {
  runProjectIndexing,
  getStarterProjectFiles,
  type IndexedFile,
  type RAGChunk,
  type IndexResult,
} from '@/services/rag/indexer'
import { indexBackendProject } from '@/services/rag/backendClient'
import { useDemoMode } from '@/context/DemoModeContext'

export type ProjectType = 'folder' | 'file' | 'blank'

export interface Project {
  type: ProjectType
  name: string
  /** Absolute local path for backend-indexed folders; undefined for blank projects. */
  path?: string
  storageId?: string
  rawFiles?: { path: string; content: string }[]
}

export function projectStorageIdentity(project: Project | null): string {
  return project?.storageId ?? project?.path ?? `${project?.type ?? 'none'}:${project?.name ?? 'none'}`
}

interface ProjectContextValue {
  project: Project | null
  stats: ProjectStats
  indexedFiles: IndexedFile[]
  chunks: RAGChunk[]
  graphNodes: Node<GraphNodeData>[]
  graphEdges: Edge[]
  openProject: (p: Project) => Promise<void>
  closeProject: () => void
  renameProject: (name: string) => void
  triggerReindex: () => Promise<void>
}

const INITIAL_STATS: ProjectStats = {
  totalFiles: 0,
  sourceLines: '—',
  languages: [],
  techStack: [],
  indexingStatus: 'idle',
  indexingProgress: 0,
}

const ProjectContext = createContext<ProjectContextValue | null>(null)

const DEMO_PROJECT: Project = {
  type: 'blank',
  name: 'SageWeave Demo Workspace',
  rawFiles: getStarterProjectFiles('SageWeave Demo Workspace'),
}

function isBackendProject(project: Project): project is Project & { path: string } {
  return project.type === 'folder' && !!project.path && /^(?:[A-Za-z]:[\\/]|\/)/.test(project.path)
}

export function ProjectProvider({ children }: { children: ReactNode }) {
  const { enabled: demoMode, setEnabled: setDemoMode } = useDemoMode()
  const indexingProjectRef = useRef<string | null>(null)
  const indexingRequestRef = useRef(0)
  const [project, setProject] = useState<Project | null>(() => {
    try {
      const stored = localStorage.getItem('active-project')
      return stored ? JSON.parse(stored) : null
    } catch {
      return null
    }
  })

  const [stats, setStats] = useState<ProjectStats>(INITIAL_STATS)
  const [indexedFiles, setIndexedFiles] = useState<IndexedFile[]>([])
  const [chunks, setChunks] = useState<RAGChunk[]>([])
  const [graphNodes, setGraphNodes] = useState<Node<GraphNodeData>[]>([])
  const [graphEdges, setGraphEdges] = useState<Edge[]>([])
  const visibleProject = demoMode ? DEMO_PROJECT : project

  const indexProjectData = useCallback(async (proj: Project) => {
    const indexKey = `${proj.type}:${projectStorageIdentity(proj)}`
    if (indexingProjectRef.current === indexKey) return
    indexingProjectRef.current = indexKey
    const requestId = ++indexingRequestRef.current
    // Never render data left behind by another project or by Demo Mode while
    // the newly selected source is being indexed.
    setIndexedFiles([])
    setChunks([])
    setGraphNodes([])
    setGraphEdges([])
    setStats({
      ...INITIAL_STATS,
      indexingStatus: 'indexing',
      indexingProgress: 10,
    })

    try {
      if (isBackendProject(proj)) {
        const result = await indexBackendProject(proj.path, (indexingProgress) => {
          if (indexingRequestRef.current === requestId) setStats((prev) => ({ ...prev, indexingProgress }))
        })
        if (indexingRequestRef.current !== requestId) return
        setStats(result.stats)
        setIndexedFiles(result.files)
        setChunks([])
        setGraphNodes(result.graphNodes)
        setGraphEdges(result.graphEdges)
        return
      }

      const filesToIndex =
        proj.rawFiles && proj.rawFiles.length > 0
          ? proj.rawFiles
          : []

      const result: IndexResult = await runProjectIndexing(
        filesToIndex,
        (progress) => {
          if (indexingRequestRef.current === requestId) setStats((prev) => ({ ...prev, indexingProgress: progress }))
        }
      )

      if (indexingRequestRef.current !== requestId) return
      setStats(result.stats)
      setIndexedFiles(result.files)
      setChunks(result.chunks)
      setGraphNodes(result.graphNodes)
      setGraphEdges(result.graphEdges)
    } catch (error) {
      if (indexingRequestRef.current === requestId) setStats((prev) => ({ ...prev, indexingStatus: 'error', indexingProgress: 0 }))
      throw error
    } finally {
      if (indexingRequestRef.current === requestId) indexingProjectRef.current = null
    }
  }, [])

  const openProject = useCallback(
    async (p: Project) => {
      setDemoMode(false)
      setProject(p)
      try {
        localStorage.setItem('active-project', JSON.stringify(p))
      } catch {
        /* ignore */
      }
      await indexProjectData(p)
    },
    [indexProjectData, setDemoMode]
  )

  const closeProject = useCallback(() => {
    setDemoMode(false)
    setProject(null)
    setStats(INITIAL_STATS)
    setIndexedFiles([])
    setChunks([])
    setGraphNodes([])
    setGraphEdges([])
    try {
      localStorage.removeItem('active-project')
    } catch {
      /* ignore */
    }
  }, [setDemoMode])

  const renameProject = useCallback((name: string) => {
    const nextName = name.trim()
    if (!nextName) return
    setProject((current) => {
      if (!current || current.name === nextName) return current
      const next = { ...current, name: nextName }
      try {
        localStorage.setItem('active-project', JSON.stringify(next))
      } catch {
        /* ignore */
      }
      return next
    })
  }, [])

  const triggerReindex = useCallback(async () => {
    if (!visibleProject) return
    await indexProjectData(visibleProject)
  }, [visibleProject, indexProjectData])

  // Load the selected real project or the explicit demo source. Switching the
  // global mode always rebuilds in-memory data from the correct source.
  useEffect(() => {
    if (visibleProject) {
      void indexProjectData(visibleProject).catch(() => undefined)
      return
    }

    // Turning Demo Mode off with no real project selected must remove every
    // generated value immediately instead of leaving the demo index cached.
    indexingRequestRef.current += 1
    indexingProjectRef.current = null
    setStats(INITIAL_STATS)
    setIndexedFiles([])
    setChunks([])
    setGraphNodes([])
    setGraphEdges([])
  }, [visibleProject, indexProjectData])

  return (
    <ProjectContext.Provider
      value={{
        project: visibleProject,
        stats,
        indexedFiles,
        chunks,
        graphNodes,
        graphEdges,
        openProject,
        closeProject,
        renameProject,
        triggerReindex,
      }}
    >
      {children}
    </ProjectContext.Provider>
  )
}

export function useProject() {
  const ctx = useContext(ProjectContext)
  if (!ctx) throw new Error('useProject must be used inside <ProjectProvider>')
  return ctx
}
