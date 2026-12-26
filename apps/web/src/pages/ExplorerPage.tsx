import {
  useState, useRef, useEffect, useCallback, useMemo,
  type SetStateAction,
} from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AppShell } from '@/components/layout/AppShell'
import { FileTree, type FileTreeNode } from '@/components/ui/FileTree'
import { ContextMenu } from '@/components/ui/ContextMenu'
import { XTermPanel } from '@/components/ui/XTermPanel'
import { SelectionHint } from '@/components/ui/SelectionHint'
import { AIExplainPanel } from '@/components/ui/AIExplainPanel'
import { useResize } from '@/hooks/useResize'
import { useProjectScopedState } from '@/hooks/useProjectScopedState'
import { useCodeExplain } from '@/hooks/useCodeExplain'
import { useEditorPreferences } from '@/hooks/useEditorPreferences'
import type { ExplainMessage } from '@/hooks/useCodeExplain'
import { useProject } from '@/context/ProjectContext'
import type { IndexedFile } from '@/services/rag/indexer'
import { recordBackendHistory } from '@/services/rag/backendClient'
import {
  getChatSettings,
  saveAudienceLevel,
  type AudienceLevel,
} from '@/services/chat/providerSettings'
import {
  RefreshCw, X, GitBranch, Terminal, AlertCircle,
  Search, ChevronRight, ArrowRight, Lock, Box, Braces,
  Hash, AlignLeft, CheckCircle, Info, PanelRight, PanelBottom,
  Save, Trash2, FilePlus, FolderPlus, Edit3,
  Sparkles,
} from 'lucide-react'
import { CodeEditor, type SelectionState } from '@/components/ui/CodeEditor'

// ─── Types ────────────────────────────────────────────────────────────────────
type SymbolKind = 'function' | 'class' | 'interface' | 'type' | 'const' | 'export'
interface CodeSymbol { name: string; kind: SymbolKind; line: number; exported: boolean }
interface ImportEntry { name: string; from: string }
interface InspectorData {
  gitStatus: 'modified' | 'untracked' | 'clean'
  complexity: number
  coverage: number
  imports: ImportEntry[]
  symbols: CodeSymbol[]
  problems: { msg: string; line: number; severity: 'error' | 'warn' }[]
}

// ─── Initial file tree & contents (dynamic) ─────────────────────────────────
const INSPECTOR_MAP: Record<string, InspectorData> = {
  default: {
    gitStatus: 'clean', complexity: 0, coverage: 0,
    imports: [], symbols: [], problems: [],
  },
}

function buildFileTreeFromIndexed(files: IndexedFile[]): FileTreeNode[] {
  const root: FileTreeNode[] = []

  files.forEach((f) => {
    const parts = f.path.split('/')
    let currentLevel = root
    let currentPath = ''

    parts.forEach((part, idx) => {
      currentPath = currentPath ? `${currentPath}/${part}` : part
      const isFile = idx === parts.length - 1

      let existing = currentLevel.find((n) => n.id === currentPath)
      if (!existing) {
        existing = {
          id: currentPath,
          name: part,
          type: isFile ? 'file' : 'folder',
          children: isFile ? undefined : [],
        }
        currentLevel.push(existing)
      }
      if (!isFile && existing.children) {
        currentLevel = existing.children
      }
    })
  })

  function sortTree(nodes: FileTreeNode[]) {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1
      return a.name.localeCompare(b.name)
    })
    nodes.forEach((n) => {
      if (n.children) sortTree(n.children)
    })
  }

  sortTree(root)
  return root
}
// ─── Helpers ──────────────────────────────────────────────────────────────────
function fileLabel(id: string) { return id.split('/').pop() ?? id }

function getLang(id: string) {
  if (id.endsWith('.ts') || id.endsWith('.tsx')) return 'TypeScript'
  if (id.endsWith('.json')) return 'JSON'
  if (id.endsWith('.md'))   return 'Markdown'
  return 'TypeScript'
}

function fileSize(content: string) {
  const bytes = new TextEncoder().encode(content).length
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`
}

function kindIcon(kind: SymbolKind) {
  switch (kind) {
    case 'function':  return <span className="text-[#DCDCAA] font-bold font-mono text-[11px]">ƒ</span>
    case 'class':     return <Box size={11} className="text-[#4EC9B0]" />
    case 'interface': return <Braces size={11} className="text-[#569CD6]" />
    case 'type':      return <Hash size={11} className="text-[#9CDCFE]" />
    case 'const':     return <Lock size={11} className="text-[#CE9178]" />
    case 'export':    return <span className="text-[#4EC9B0] font-mono text-[10px]">E</span>
  }
}

// Insert/delete node in tree (immutable helpers)
function insertNode(tree: FileTreeNode[], parentId: string | null, node: FileTreeNode): FileTreeNode[] {
  if (!parentId) return [...tree, node]
  return tree.map(n => {
    if (n.id === parentId) return { ...n, children: [...(n.children ?? []), node] }
    if (n.children) return { ...n, children: insertNode(n.children, parentId, node) }
    return n
  })
}

function deleteNode(tree: FileTreeNode[], id: string): FileTreeNode[] {
  return tree
    .filter(n => n.id !== id)
    .map(n => n.children ? { ...n, children: deleteNode(n.children, id) } : n)
}

function renameNode(tree: FileTreeNode[], id: string, newName: string, newId: string): FileTreeNode[] {
  return tree.map(n => {
    if (n.id === id) return { ...n, name: newName, id: newId }
    if (n.children) return { ...n, children: renameNode(n.children, id, newName, newId) }
    return n
  })
}

function findParentId(tree: FileTreeNode[], childId: string): string | null {
  for (const n of tree) {
    if (n.children?.some(c => c.id === childId)) return n.id
    if (n.children) {
      const found = findParentId(n.children, childId)
      if (found) return found
    }
  }
  return null
}

function lineDelta(before: string, after: string) {
  const oldLines = before.split('\n')
  const newLines = after.split('\n')
  let prefix = 0
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix += 1
  let suffix = 0
  while (
    suffix < oldLines.length - prefix
    && suffix < newLines.length - prefix
    && oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) suffix += 1
  return {
    addedLines: Math.max(0, newLines.length - prefix - suffix),
    deletedLines: Math.max(0, oldLines.length - prefix - suffix),
  }
}

// ─── Main ExplorerPage ────────────────────────────────────────────────────────
type BottomTab    = 'terminal' | 'problems' | 'output'
type CtxMenuState = { x: number; y: number; node: FileTreeNode } | null

export function ExplorerPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { project, stats, indexedFiles, triggerReindex } = useProject()
  const editorPreferences = useEditorPreferences()
  const rootPath = project?.type === 'folder' ? project.path : undefined

  const trackExplorerChange = useCallback((
    action: string,
    query: string,
    resultPreview: string,
    metadata?: Record<string, unknown>,
  ) => {
    if (!rootPath) return
    void recordBackendHistory({
      rootPath,
      assetType: 'explorer',
      action,
      query,
      resultPreview,
      model: 'code-explorer',
      provider: 'local',
      status: 'success',
      metadata,
    }).catch(() => undefined)
  }, [rootPath])

  // ── File system state ──────────────────────────────────────────────────────
  const [fileTree, setFileTree] = useProjectScopedState<FileTreeNode[]>(
    'explorer.file-tree',
    () => buildFileTreeFromIndexed(indexedFiles),
  )
  const [fileContents, setFileContents] = useProjectScopedState<Record<string, string>>('explorer.file-contents', () => {
    const contentsMap: Record<string, string> = {}
    indexedFiles.forEach((f) => {
      contentsMap[f.path] = f.content
    })
    return contentsMap
  })
  const [savedEdits, setSavedEdits] = useProjectScopedState<Record<string, string>>('explorer.saved-edits', {})
  const [unsavedIds, setUnsavedIds] = useProjectScopedState<string[]>('explorer.unsaved-files', [])
  const unsaved = useMemo(() => new Set(unsavedIds), [unsavedIds])
  const setUnsaved = useCallback((updater: SetStateAction<Set<string>>) => {
    setUnsavedIds((previous) => {
      const previousSet = new Set(previous)
      const next = typeof updater === 'function'
        ? updater(previousSet)
        : updater
      return [...next]
    })
  }, [setUnsavedIds])
  const savedContentsRef = useRef<Record<string, string>>({ ...fileContents })
  const fileContentsRef = useRef(fileContents)

  useEffect(() => {
    fileContentsRef.current = fileContents
  }, [fileContents])

  useEffect(() => {
    savedContentsRef.current = {}
  }, [project?.path])

  // ── Editor state ───────────────────────────────────────────────────────────
  const [openTabs, setOpenTabs] = useProjectScopedState<string[]>('explorer.open-tabs', () => (indexedFiles[0] ? [indexedFiles[0].path] : []))
  const [activeTab, setActiveTab] = useProjectScopedState('explorer.active-tab', () => indexedFiles[0]?.path || '')
  const [isRetryingIndex, setIsRetryingIndex] = useState(false)

  const retryIndex = useCallback(async () => {
    setIsRetryingIndex(true)
    try {
      await triggerReindex()
    } catch {
      // The shared project status exposes the error state. Keep this action
      // non-throwing so an unavailable local API cannot break Explorer.
    } finally {
      setIsRetryingIndex(false)
    }
  }, [triggerReindex])

  // Sync state when indexedFiles change
  useEffect(() => {
    if (indexedFiles.length > 0) {
      const tree = buildFileTreeFromIndexed(indexedFiles)
      setFileTree((previous) => previous.length ? previous : tree)

      const contentsMap: Record<string, string> = {}
      indexedFiles.forEach((f) => {
        contentsMap[f.path] = f.content
      })
      setFileContents((previous) => {
        // Restore explicit local saves without letting an old indexed buffer
        // mask fresh source returned by the backend.
        const next = { ...contentsMap, ...savedEdits }
        Object.entries(previous).forEach(([path, value]) => {
          if (!(path in contentsMap) || unsavedIds.includes(path)) next[path] = value
        })
        return next
      })
      savedContentsRef.current = { ...contentsMap, ...savedContentsRef.current, ...savedEdits }

      const currentContents = fileContentsRef.current
      const isKnownActiveTab = Boolean(activeTab && (contentsMap[activeTab] !== undefined || currentContents[activeTab] !== undefined))
      if (!isKnownActiveTab) {
        setActiveTab(indexedFiles[0].path)
        setOpenTabs((previous) => {
          const valid = previous.filter((path) => contentsMap[path] !== undefined || currentContents[path] !== undefined)
          return valid.length ? valid : [indexedFiles[0].path]
        })
      }
    }
  }, [activeTab, indexedFiles, savedEdits, setActiveTab, setFileContents, setFileTree, setOpenTabs, unsavedIds])

  // ── Panel layout (resizable) ───────────────────────────────────────────────
  const [treeWidth, setTreeWidth] = useProjectScopedState('explorer.tree-width', 220)
  const [inspWidth, setInspWidth] = useProjectScopedState('explorer.inspector-width', 260)
  const [btmHeight, setBtmHeight] = useProjectScopedState('explorer.bottom-height', 190)
  const [, treeHandle] = useResize(220, 120, 440, 'right', { value: treeWidth, onChange: setTreeWidth })
  const [, inspHandle] = useResize(260, 160, 500, 'left', { value: inspWidth, onChange: setInspWidth })
  const [, btmHandle] = useResize(190, 80, 420, 'up', { value: btmHeight, onChange: setBtmHeight })

  // ── UI state ───────────────────────────────────────────────────────────────
  const [bottomTab, setBottomTab] = useProjectScopedState<BottomTab>('explorer.bottom-tab', 'terminal')
  const [inspOpen, setInspOpen] = useProjectScopedState('explorer.inspector-open', () => window.matchMedia('(min-width: 1024px)').matches)
  const [bottomOpen, setBottomOpen] = useProjectScopedState('explorer.bottom-open', false)
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useProjectScopedState('explorer.search-open', false)
  const [searchQuery, setSearchQuery] = useProjectScopedState('explorer.search-query', '')
  const [matchCursor, setMatchCursor] = useState(0)

  // ── Context menu ───────────────────────────────────────────────────────────
  const [ctxMenu, setCtxMenu] = useState<CtxMenuState>(null)

  // ── Rename state ───────────────────────────────────────────────────────────
  const [renamingId, setRenamingId]     = useState<string | null>(null)
  const [renameValue, setRenameValue]   = useState('')

  // ── New item creation state ────────────────────────────────────────────────
  const [creatingIn, setCreatingIn]     = useState<string | null>(null)
  const [creatingType, setCreatingType] = useState<'file' | 'folder'>('file')
  const [newName, setNewName]           = useState('')

  // ── Code selection + AI explain state ────────────────────────────────────
  const [codeSelection, setCodeSelection]     = useState<SelectionState | null>(null)
  const { current: explainMsg, history: explainHistory, isStreaming: explainStreaming,
          explain, dismissCurrent } = useCodeExplain()
  const [showExplain, setShowExplain]           = useState(false)
  const [explainLevel, setExplainLevel]         = useState<AudienceLevel>(() => getChatSettings().audienceLevel ?? 'mid')
  const inspectorScrollRef                      = useRef<HTMLDivElement>(null)

  const changeExplainLevel = useCallback((level: AudienceLevel) => {
    setExplainLevel(level)
    saveAudienceLevel(level)
  }, [])

  // ── Search ref ─────────────────────────────────────────────────────────────
  const searchRef = useRef<HTMLInputElement>(null)

  // ── Derived ────────────────────────────────────────────────────────────────
  const content   = fileContents[activeTab] ?? ''
  const findMatches = useMemo(() => {
    if (!searchOpen || !searchQuery) return []
    const escaped = searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return Array.from(content.matchAll(new RegExp(escaped, 'gi')), match => ({
      start: match.index, end: match.index + match[0].length,
    }))
  }, [content, searchOpen, searchQuery])
  const matchIndex = Math.min(matchCursor, Math.max(0, findMatches.length - 1))
  const nextMatch = (direction: number) => {
    if (findMatches.length) setMatchCursor((matchIndex + direction + findMatches.length) % findMatches.length)
  }
  const updateFindQuery = (value: string) => {
    setMatchCursor(0)
    setSearchQuery(value)
  }
  const lang      = getLang(activeTab)
  const hasActiveFileContent = Boolean(activeTab) && Object.prototype.hasOwnProperty.call(fileContents, activeTab)
  const isIndexing = stats.indexingStatus === 'indexing' || isRetryingIndex

  const activeIndexedFile = useMemo(
    () => indexedFiles.find((f) => f.path === activeTab),
    [indexedFiles, activeTab]
  )

  const inspector = useMemo<InspectorData>(() => {
    if (activeIndexedFile) {
      return {
        gitStatus: 'clean',
        complexity: activeIndexedFile.lineCount > 150 ? 78 : activeIndexedFile.lineCount > 60 ? 45 : 20,
        coverage: 85,
        imports: activeIndexedFile.imports.map((imp) => ({
          name: imp.split('/').pop() || imp,
          from: imp,
        })),
        symbols: activeIndexedFile.symbols.map((s) => ({
          name: s.name,
          kind: s.kind as SymbolKind,
          line: s.line,
          exported: s.exported,
        })),
        problems: [],
      }
    }
    return INSPECTOR_MAP[activeTab] ?? INSPECTOR_MAP['default']
  }, [activeIndexedFile, activeTab])

  const totalProblems = Object.values(INSPECTOR_MAP).reduce((s, d) => s + d.problems.length, 0)

  // ─── Save to localStorage ──────────────────────────────────────────────────
  const save = useCallback((id = activeTab, data = fileContents) => {
    setUnsaved(prev => { const s = new Set(prev); s.delete(id); return s })
    const savedContent = data[id] ?? ''
    const previousContent = savedContentsRef.current[id] ?? ''
    const delta = lineDelta(previousContent, savedContent)
    savedContentsRef.current[id] = savedContent
    setSavedEdits(previous => ({ ...previous, [id]: savedContent }))
    trackExplorerChange(
      'file_save',
      `Save ${id}`,
      `Saved browser draft for ${id} (+${delta.addedLines}/-${delta.deletedLines} changed lines).`,
      { path: id, lines: savedContent.split('\n').length, characters: savedContent.length, ...delta },
    )
  }, [activeTab, fileContents, setSavedEdits, trackExplorerChange])

  // ─── Open file ─────────────────────────────────────────────────────────────
  const openFile = useCallback((id: string) => {
    setActiveTab(id)
    setOpenTabs(prev => prev.includes(id) ? prev : [...prev, id])
    setInspOpen(true)
  }, [])

  // Graph navigation and report citations carry an indexed path in router state.
  const requestedSource = location.state as { filePath?: unknown; line?: unknown; endLine?: unknown } | null
  const requestedLine = requestedSource?.line
  const requestedEnd = requestedSource?.endLine
  const sourceJump = requestedSource?.filePath === activeTab && typeof requestedLine === 'number' && Number.isSafeInteger(requestedLine) && requestedLine > 0
    ? { key: location.key, line: requestedLine, endLine: typeof requestedEnd === 'number' && Number.isSafeInteger(requestedEnd) && requestedEnd >= requestedLine ? requestedEnd : undefined }
    : undefined
  useEffect(() => {
    const filePath = (location.state as { filePath?: unknown } | null)?.filePath
    if (typeof filePath !== 'string' || !indexedFiles.some((file) => file.path === filePath)) return
    openFile(filePath)
  }, [indexedFiles, location.key, location.state, openFile])

  // ─── Close tab ─────────────────────────────────────────────────────────────
  const closeTab = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const next = openTabs.filter(t => t !== id)
    setOpenTabs(next)
    if (activeTab === id) setActiveTab(next[next.length - 1] ?? '')
  }, [openTabs, activeTab])

  // ─── Edit file content ─────────────────────────────────────────────────────
  const handleEdit = useCallback((id: string, val: string) => {
    setFileContents(prev => ({ ...prev, [id]: val }))
    setUnsaved(prev => new Set(prev).add(id))
  }, [])

  // ─── CRUD: Create file ─────────────────────────────────────────────────────
  const commitNewItem = useCallback(() => {
    if (!newName.trim()) { setCreatingIn(null); setNewName(''); return }
    const parentId = creatingIn || null
    const id = parentId ? `${parentId}/${newName.trim()}` : newName.trim()
    const node: FileTreeNode = { id, name: newName.trim(), type: creatingType }
    if (creatingType === 'folder') node.children = []
    setFileTree(t => insertNode(t, parentId, node))
    if (creatingType === 'file') {
      setFileContents(prev => ({ ...prev, [id]: '' }))
      savedContentsRef.current[id] = ''
      openFile(id)
    }
    trackExplorerChange(
      creatingType === 'file' ? 'file_create' : 'folder_create',
      `Create ${id}`,
      `Created ${creatingType} ${id}.`,
      { path: id, itemType: creatingType, parentPath: parentId },
    )
    setCreatingIn(null); setNewName('')
  }, [newName, creatingIn, creatingType, openFile, trackExplorerChange])

  // ─── CRUD: Rename ──────────────────────────────────────────────────────────
  const commitRename = useCallback(() => {
    if (!renameValue.trim() || !renamingId) { setRenamingId(null); return }
    const oldId  = renamingId
    const parent = findParentId(fileTree, oldId)
    const newId  = parent ? `${parent}/${renameValue.trim()}` : renameValue.trim()
    if (oldId === newId) { setRenamingId(null); return }
    setFileTree(t => renameNode(t, oldId, renameValue.trim(), newId))
    // Migrate content
    setFileContents(prev => {
      const next = { ...prev }
      if (oldId in next) { next[newId] = next[oldId]; delete next[oldId] }
      return next
    })
    if (oldId in savedContentsRef.current) {
      savedContentsRef.current[newId] = savedContentsRef.current[oldId]
      delete savedContentsRef.current[oldId]
    }
    setSavedEdits(previous => {
      if (!Object.prototype.hasOwnProperty.call(previous, oldId)) return previous
      const next = { ...previous, [newId]: previous[oldId] }
      delete next[oldId]
      return next
    })
    // Migrate tabs
    setOpenTabs(prev => prev.map(t => t === oldId ? newId : t))
    if (activeTab === oldId) setActiveTab(newId)
    trackExplorerChange('item_rename', `Rename ${oldId}`, `Renamed ${oldId} to ${newId}.`, { oldPath: oldId, newPath: newId })
    setRenamingId(null); setRenameValue('')
  }, [renameValue, renamingId, fileTree, activeTab, setSavedEdits, trackExplorerChange])

  // ─── CRUD: Delete ──────────────────────────────────────────────────────────
  const deleteItem = useCallback((id: string) => {
    const itemType = Object.prototype.hasOwnProperty.call(fileContents, id) ? 'file' : 'folder'
    setFileTree(t => deleteNode(t, id))
    setFileContents(prev => { const n = {...prev}; delete n[id]; return n })
    setSavedEdits(previous => {
      if (!Object.prototype.hasOwnProperty.call(previous, id)) return previous
      const next = { ...previous }
      delete next[id]
      return next
    })
    delete savedContentsRef.current[id]
    setOpenTabs(prev => prev.filter(t => t !== id))
    if (activeTab === id) setActiveTab(openTabs.filter(t => t !== id)[0] ?? '')
    trackExplorerChange(
      itemType === 'file' ? 'file_delete' : 'folder_delete',
      `Delete ${id}`,
      `Deleted ${itemType} ${id} from the Explorer workspace.`,
      { path: id, itemType },
    )
  }, [activeTab, fileContents, openTabs, setSavedEdits, trackExplorerChange])

  // ─── Context menu actions ──────────────────────────────────────────────────
  const buildCtxItems = (node: FileTreeNode) => {
    const isFolder = node.type === 'folder'
    const items: Parameters<typeof ContextMenu>[0]['items'] = []
    if (isFolder) {
      items.push({
        label: 'New File', icon: <FilePlus size={11} />,
        onClick: () => { setCreatingIn(node.id); setCreatingType('file'); setNewName('') },
      })
      items.push({
        label: 'New Folder', icon: <FolderPlus size={11} />,
        onClick: () => { setCreatingIn(node.id); setCreatingType('folder'); setNewName('') },
      })
      items.push({ separator: true as const })
    }
    if (!isFolder) {
      items.push({
        label: 'Open', icon: <Edit3 size={11} />,
        onClick: () => openFile(node.id),
      })
    }
    items.push({
      label: 'Rename', icon: <Edit3 size={11} />, shortcut: 'F2',
      onClick: () => { setRenamingId(node.id); setRenameValue(node.name) },
    })
    items.push({ separator: true as const })
    items.push({
      label: 'Delete', icon: <Trash2 size={11} />, danger: true,
      onClick: () => deleteItem(node.id),
    })
    return items
  }

  // ─── Handle explain button click ───────────────────────────────────────────
  const handleExplain = useCallback(() => {
    if (!codeSelection) return
    setInspOpen(true)     // ensure inspector is visible
    setShowExplain(true)  // show AI panel in inspector
    setCodeSelection(null) // dismiss hint
    explain({
      code:      codeSelection.text,
      lang,
      file:      activeTab,
      startLine: codeSelection.startLine,
      endLine:   codeSelection.endLine,
      audienceLevel: explainLevel,
    })
    // Scroll inspector to top so user sees the AI panel
    setTimeout(() => inspectorScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' }), 100)
  }, [codeSelection, explain, explainLevel, lang, activeTab])

  // ─── Open explanation in Overview chat ─────────────────────────────────────
  const handleOpenInChat = useCallback((msg: ExplainMessage) => {
    const payload = {
      userPrompt: `Explain this ${msg.request.lang} code from \`${msg.request.file}\` (lines ${msg.request.startLine}–${msg.request.endLine}):\n\n\`\`\`${msg.request.lang.toLowerCase()}\n${msg.request.code.trim()}\n\`\`\``,
      aiResponse: msg.explanation,
      file:       msg.request.file,
      startLine:  msg.request.startLine,
      endLine:    msg.request.endLine,
      timestamp:  msg.timestamp.toISOString(),
    }
    localStorage.setItem('explain-prefill', JSON.stringify(payload))
    navigate('/')
  }, [navigate])

  // ─── Keyboard shortcut: search ─────────────────────────────────────────────
  useEffect(() => {
    const handler = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault()
        setSearchOpen(s => !s)
        setTimeout(() => searchRef.current?.focus(), 50)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  // ─── Search highlight (simple — marks the pre output) ─────────────────────
  // (For simplicity, search just opens the find bar. Full match jumping would
  //  require CodeMirror/Monaco. This is the text-layer approach.)

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <AppShell topbarBreadcrumb={[project?.name ?? 'Project', ...activeTab.split('/')]}>
      <div className="relative flex h-full min-h-0 overflow-hidden bg-paper-bright">

        {/* ── File Tree Panel ────────────────────────────────────────────────── */}
        <div
          id="explorer-file-tree"
          className={`${mobileTreeOpen ? 'absolute inset-y-10 left-0 z-20 flex shadow-lg' : 'hidden'} max-w-[calc(100%-16px)] shrink-0 flex-col overflow-hidden border-r border-outline bg-paper lg:static lg:flex lg:shadow-none`}
          style={{ width: treeWidth, minHeight: 0 }}
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between border-b border-outline bg-paper-bright px-3 py-2">
            <h1 className="font-heading text-base font-bold">Explorer</h1>
            <div className="flex items-center gap-0.5">
              <button
                title="New File"
                onClick={() => { setCreatingIn(''); setCreatingType('file'); setNewName('') }}
                className="w-6 h-6 flex items-center justify-center hover:bg-paper-dim"
              >
                <FilePlus size={12} className="text-ink-dim" />
              </button>
              <button
                title="New Folder"
                onClick={() => { setCreatingIn(''); setCreatingType('folder'); setNewName('') }}
                className="w-6 h-6 flex items-center justify-center hover:bg-paper-dim"
              >
                <FolderPlus size={12} className="text-ink-dim" />
              </button>
              <button
                title="Re-index Project"
                onClick={retryIndex}
                disabled={isIndexing}
                className="w-6 h-6 flex items-center justify-center hover:bg-paper-dim transition-colors disabled:cursor-wait disabled:opacity-50"
              >
                <RefreshCw size={11} className={`text-ink-dim hover:text-ink ${isIndexing ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
          <div className="px-3 py-1.5 border-b border-paper-muted flex-shrink-0 bg-paper-bright flex items-center justify-between">
            <span className="font-mono text-[10px] font-bold tracking-wider uppercase text-ink truncate">
              {project?.name ?? 'Workspace'}
            </span>
            <span className="font-mono text-[9px] text-ink-muted">
              {indexedFiles.length} file{indexedFiles.length !== 1 ? 's' : ''}
            </span>
          </div>
          <div className="flex-1 overflow-y-auto min-h-0">
            <FileTree
              nodes={fileTree}
              selectedId={activeTab}
              onSelect={node => { openFile(node.id); setMobileTreeOpen(false) }}
              onContextMenu={(node, e) => setCtxMenu({ x: e.clientX, y: e.clientY, node })}
              renamingId={renamingId}
              renameValue={renameValue}
              onRenameChange={setRenameValue}
              onRenameCommit={commitRename}
              onRenameCancel={() => { setRenamingId(null); setRenameValue('') }}
              creatingIn={creatingIn}
              creatingType={creatingType}
              newName={newName}
              onNewNameChange={setNewName}
              onNewNameCommit={commitNewItem}
              onNewNameCancel={() => { setCreatingIn(null); setNewName('') }}
              onTriggerCreateRoot={(t) => { setCreatingIn(''); setCreatingType(t); setNewName('') }}
            />
          </div>
        </div>

        {/* ── Drag handle: tree ──────────────────────────────────────────────── */}
        <div
          ref={treeHandle}
          className="z-10 hidden w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-accent-blue lg:block"
          style={{ borderRight: '1px solid transparent' }}
        >
          <div className="w-full h-full group-hover:bg-accent-blue transition-colors" />
        </div>

        {/* ── Editor column ──────────────────────────────────────────────────── */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div className="flex h-10 shrink-0 items-center gap-2 border-b border-outline bg-paper-bright px-2 lg:hidden">
            <button type="button" className="btn btn-outline px-2 py-1 text-xs" aria-controls="explorer-file-tree" aria-expanded={mobileTreeOpen}
              onClick={() => { setMobileTreeOpen(open => !open); setInspOpen(false) }}>Files</button>
            <button type="button" className="btn btn-outline ml-auto px-2 py-1 text-xs" aria-controls="explorer-inspector" aria-expanded={inspOpen}
              onClick={() => { setInspOpen(open => !open); setMobileTreeOpen(false) }}>Inspector</button>
          </div>

          {/* Tab bar */}
          <div
            className="flex shrink-0 items-center overflow-x-auto border-b border-outline bg-paper"
            style={{ scrollbarWidth: 'none' }}
          >
            {openTabs.map(tabId => {
              const isActive = activeTab === tabId
              const label    = fileLabel(tabId)
              const ext      = label.split('.').pop() ?? ''
              const extColor = ext === 'ts' || ext === 'tsx' ? 'text-[#569CD6]'
                : ext === 'json' ? 'text-[#CE9178]'
                : ext === 'md'   ? 'text-[#6A9955]'
                : 'text-[#777]'
              const isDirty  = unsaved.has(tabId)
              return (
                <button
                  key={tabId}
                  id={`editor-tab-${tabId.replace(/[^a-z0-9]/gi, '-')}`}
                  onClick={() => { setActiveTab(tabId) }}
                  className={`
                    group flex shrink-0 items-center gap-1.5 border-r border-outline px-3 py-2.5
                    font-mono text-[11px] font-medium transition-colors
                    ${isActive
                      ? 'border-b-2 border-b-accent-signal bg-paper-bright text-ink'
                      : 'bg-paper text-ink-dim hover:bg-paper-dim'
                    }
                  `}
                >
                  <span className={`text-[10px] font-bold ${extColor}`}>&lt;/&gt;</span>
                  {label}
                  {isDirty && <span className="w-2 h-2 rounded-full bg-[#CE9178] flex-shrink-0" title="Unsaved" />}
                  <span
                    role="button"
                    onClick={e => closeTab(tabId, e)}
                    className="w-4 h-4 flex items-center justify-center hover:bg-white/20 ml-0.5 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0"
                  >
                    <X size={10} strokeWidth={2.5} />
                  </span>
                </button>
              )
            })}
            <div className="ml-auto flex items-center gap-1 px-2 flex-shrink-0">
              {unsaved.has(activeTab) && (
                <button
                  title="Save browser draft (Ctrl+S)"
                  onClick={() => save()}
                  className="w-7 h-7 flex items-center justify-center hover:bg-paper-dim text-accent-yellow"
                >
                  <Save size={13} />
                </button>
              )}
              <button
                title="Find in file (Ctrl+F)"
                onClick={() => { setSearchOpen(s => !s); setTimeout(() => searchRef.current?.focus(), 50) }}
                className={`w-7 h-7 flex items-center justify-center hover:bg-paper-dim ${searchOpen ? 'bg-paper-dim' : ''}`}
              >
                <Search size={13} className="text-ink-dim" />
              </button>
            </div>
          </div>

          {/* Search bar */}
          {searchOpen && (
            <div className="flex shrink-0 items-center gap-2 border-b border-outline bg-paper-dim px-3 py-2">
              <Search size={12} className="shrink-0 text-ink-muted" />
              <input
                ref={searchRef}
                type="text"
                value={searchQuery}
                onChange={e => updateFindQuery(e.target.value)}
                placeholder="Find in file…"
                className="min-w-0 flex-1 bg-transparent font-mono text-xs text-ink outline-none placeholder:text-ink-muted"
                onKeyDown={event => {
                  if (event.key === 'Enter') { event.preventDefault(); nextMatch(event.shiftKey ? -1 : 1) }
                  if (event.key === 'Escape') { setSearchOpen(false); updateFindQuery('') }
                }}
              />
              <span role="status" className="shrink-0 font-mono text-xs text-ink-muted">
                {searchQuery ? (findMatches.length ? (matchIndex + 1) + ' of ' + findMatches.length : '0 matches') : ''}
              </span>
              <button type="button" onClick={() => nextMatch(-1)} disabled={!findMatches.length} aria-label="Previous match">↑</button>
              <button type="button" onClick={() => nextMatch(1)} disabled={!findMatches.length} aria-label="Next match">↓</button>
              <button onClick={() => { setSearchOpen(false); updateFindQuery('') }} aria-label="Close find in file">
                <X size={12} className="text-ink-muted hover:text-ink" />
              </button>
            </div>
          )}

          {/* Breadcrumb */}
          <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-outline bg-paper-bright px-3 py-1.5" style={{ scrollbarWidth: 'none' }}>
            {activeTab.split('/').map((seg, i, arr) => (
              <span key={i} className="flex items-center gap-1 flex-shrink-0">
                {i > 0 && <ChevronRight size={10} className="text-[#555]" />}
                <span className={`font-mono text-[11px] ${i === arr.length - 1 ? 'text-ink' : 'text-ink-muted'}`}>
                  {seg}
                </span>
              </span>
            ))}
          </div>

          {/* Code editor */}
          <div className="flex-1 overflow-hidden min-h-0">
            {hasActiveFileContent ? (
              <CodeEditor
                key={activeTab}
                content={content}
                lang={lang}
                preferences={editorPreferences}
                onChange={val => handleEdit(activeTab, val)}
                onSave={() => save()}
                onSelection={setCodeSelection}
                sourceJump={sourceJump}
                findMatch={findMatches[matchIndex]}
              />
            ) : (
              <div className="flex h-full items-center justify-center bg-paper-bright px-6 text-center">
                <div className="max-w-sm">
                  <p className="text-sm text-ink-muted">
                    {isIndexing
                      ? 'Loading project source…'
                      : stats.indexingStatus === 'error'
                        ? 'Project source could not be loaded.'
                        : indexedFiles.length === 0
                          ? 'No indexed files are available for this project.'
                          : 'Select a file to edit'}
                  </p>
                  {project && (stats.indexingStatus === 'error' || indexedFiles.length === 0) && (
                    <button
                      type="button"
                      onClick={retryIndex}
                      disabled={isIndexing}
                      className="mt-4 inline-flex items-center gap-2 border border-[#6A9955] px-3 py-2 font-mono text-[11px] text-[#B5CEA8] transition-colors hover:bg-[#2D3B2D] disabled:cursor-wait disabled:opacity-60"
                    >
                      <RefreshCw size={12} className={isIndexing ? 'animate-spin' : ''} />
                      {isIndexing ? 'Loading source…' : 'Reload project files'}
                    </button>
                  )}
                  {stats.indexingStatus === 'error' && (
                    <p className="mt-3 font-mono text-[10px] leading-relaxed text-[#6A9955]">
                      Ensure the local RAG service is running, then reload the project files.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Bottom drag handle */}
          {bottomOpen && (
            <div
              ref={btmHandle}
              className="h-1 flex-shrink-0 bg-transparent hover:bg-accent-blue cursor-row-resize transition-colors"
            />
          )}

          {/* Bottom panel */}
          {bottomOpen && (
            <div className="border-t-2 border-ink flex-shrink-0 flex flex-col" style={{ height: btmHeight }}>
              {/* Bottom tab bar */}
              <div className="flex items-center border-b border-[#333] bg-[#252526] flex-shrink-0">
                {(['terminal', 'problems', 'output'] as BottomTab[]).map(tab => (
                  <button
                    key={tab}
                    id={`bottom-tab-${tab}`}
                    onClick={() => setBottomTab(tab)}
                    className={`
                      flex items-center gap-1.5 px-4 py-2 font-mono text-[11px] font-semibold
                      tracking-wider uppercase transition-colors
                      ${bottomTab === tab ? 'text-[#D4D4D4] border-b-2 border-[#007ACC]' : 'text-[#888] hover:text-[#CCC]'}
                    `}
                  >
                    {tab === 'terminal' && <Terminal size={11} />}
                    {tab === 'problems' && <AlertCircle size={11} />}
                    {tab === 'output'   && <AlignLeft  size={11} />}
                    {tab}
                    {tab === 'problems' && totalProblems > 0 && (
                      <span className="w-4 h-4 bg-[#CE9178] text-[#1E1E1E] text-[9px] flex items-center justify-center font-bold">
                        {totalProblems}
                      </span>
                    )}
                  </button>
                ))}
                <button
                  className="ml-auto px-2 py-1 text-[#555] hover:text-[#CCC]"
                  onClick={() => setBottomOpen(false)}
                  title="Close panel"
                >
                  <X size={12} />
                </button>
              </div>

              {/* Terminal */}
              {bottomTab === 'terminal' && (
                <div className="flex-1 min-h-0 overflow-hidden">
                  <XTermPanel />
                </div>
              )}

              {/* Problems */}
              {bottomTab === 'problems' && (
                <div className="flex-1 overflow-y-auto bg-[#1E1E1E] font-mono text-[12px]">
                  {inspector.problems.length === 0 ? (
                    <div className="flex items-center gap-2 px-4 py-3 text-[#4EC9B0]">
                      <CheckCircle size={13} /> No problems in this file.
                    </div>
                  ) : inspector.problems.map((p, i) => (
                    <div key={i} className={`flex items-start gap-2 px-4 py-2 border-b border-[#333] hover:bg-[#2A2A2A] cursor-pointer ${p.severity === 'error' ? 'text-[#F44747]' : 'text-[#CE9178]'}`}>
                      {p.severity === 'error'
                        ? <AlertCircle size={12} className="flex-shrink-0 mt-0.5" />
                        : <Info size={12} className="flex-shrink-0 mt-0.5" />
                      }
                      <span className="flex-1">{p.msg}</span>
                      <span className="text-[#555]">Ln {p.line}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Output */}
              {bottomTab === 'output' && (
                <div className="flex-1 overflow-y-auto bg-[#1E1E1E] px-4 py-3 font-mono text-[12px] text-[#6A9955]">
                  No output to display.
                </div>
              )}
            </div>
          )}

          {/* Status bar */}
          <div className="flex items-center justify-between px-3 py-1 bg-[#007ACC] text-white font-mono text-[10px] flex-shrink-0">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1"><GitBranch size={10} /> main</span>
              <span className="flex items-center gap-1">
                {inspector.problems.length > 0
                  ? <><AlertCircle size={10} className="text-[#F44747]" /> {inspector.problems.length} problems</>
                  : <><CheckCircle size={10} className="text-[#4EC9B0]" /> No problems</>
                }
              </span>
              {unsaved.has(activeTab) && <span className="text-[#CE9178]">● Unsaved</span>}
            </div>
            <div className="flex items-center gap-3">
              {!bottomOpen && (
                <button onClick={() => setBottomOpen(true)} className="flex items-center gap-1 hover:bg-white/20 px-1">
                  <PanelBottom size={10} /> Terminal
                </button>
              )}
              <span>{lang}</span>
              <span>UTF-8</span>
              <span>{content.split('\n').length} lines</span>
              <span>{fileSize(content)}</span>
            </div>
          </div>
        </div>

        {/* ── Drag handle: inspector ─────────────────────────────────────────── */}
        {inspOpen && (
          <div
            ref={inspHandle}
            className="hidden w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-accent-blue lg:block"
          />
        )}

        {/* ── Inspector Panel ────────────────────────────────────────────────── */}
        {inspOpen ? (
          <div
            id="explorer-inspector"
            className="absolute inset-y-10 right-0 z-20 flex max-w-[calc(100%-16px)] shrink-0 flex-col overflow-hidden border-l border-outline bg-paper-bright shadow-lg lg:static lg:shadow-none"
            style={{ width: inspWidth, minHeight: 0 }}
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-outline px-3 py-2">
              <div className="flex items-center gap-2">
                <h2 className="font-heading text-base font-bold">Inspector</h2>
                {(explainMsg || explainHistory.length > 0) && (
                  <button
                    onClick={() => setShowExplain(s => !s)}
                    title="Toggle AI Explain panel"
                    className={`flex items-center gap-1 px-1.5 py-0.5 font-mono text-[9px] border transition-colors ${
                      showExplain ? 'bg-accent-yellow border-ink text-ink' : 'border-ink/30 text-ink-muted hover:bg-paper-dim'
                    }`}
                  >
                    <Sparkles size={9} /> AI
                    {explainHistory.length > 0 && (
                      <span className="w-3.5 h-3.5 bg-accent-yellow text-ink text-[8px] flex items-center justify-center font-bold">
                        {explainHistory.length}
                      </span>
                    )}
                  </button>
                )}
              </div>
              <button onClick={() => setInspOpen(false)} className="icon-button" aria-label="Close inspector">
                <PanelRight size={12} className="text-ink-dim" />
              </button>
            </div>

            {/* AI Explain panel — shown above regular inspector when active */}
            {showExplain && (
              <AIExplainPanel
                current={explainMsg}
                history={explainHistory}
                isStreaming={explainStreaming}
                audienceLevel={explainLevel}
                onAudienceChange={changeExplainLevel}
                onDismiss={() => { setShowExplain(false); dismissCurrent() }}
                onReExplain={req => explain(req)}
                onOpenInChat={handleOpenInChat}
              />
            )}

            <div ref={inspectorScrollRef} className="flex-1 overflow-y-auto min-h-0">
              {/* File info */}
              <div className="px-4 py-4 border-b border-paper-muted">
                <p className="font-mono text-[9px] tracking-widest uppercase text-ink-muted mb-2">Current File</p>
                <p className="font-heading font-bold text-[16px] text-ink leading-tight">{fileLabel(activeTab)}</p>
                <p className="font-mono text-[10px] text-ink-muted mt-0.5">{activeTab}</p>
                <div className="grid grid-cols-3 gap-2 mt-3">
                  {[
                    { label: 'Size',  val: fileSize(content) },
                    { label: 'Lines', val: content.split('\n').length },
                    { label: 'Lang',  val: lang },
                  ].map(({ label, val }) => (
                    <div key={label}>
                      <p className="font-mono text-[8px] tracking-widest uppercase text-ink-muted">{label}</p>
                      <p className="font-mono text-[11px] font-semibold text-ink truncate">{val}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Source control */}
              <div className="mx-3 my-3 border-2 border-ink bg-paper-bright px-3 py-3">
                <p className="font-mono text-[9px] tracking-widest uppercase text-ink-muted mb-2">Source Control</p>
                <div className="flex items-center gap-2 mb-1.5">
                  <GitBranch size={12} className={
                    inspector.gitStatus === 'modified'  ? 'text-accent-yellow' :
                    inspector.gitStatus === 'untracked' ? 'text-accent-red'    : 'text-[#4EC9B0]'
                  } />
                  <span className="font-mono text-[11px] font-semibold text-ink">
                    {inspector.gitStatus === 'clean' ? '✓ Clean'
                     : inspector.gitStatus === 'modified' ? 'Modified (M)' : 'Untracked (U)'}
                  </span>
                </div>
                <button className="btn btn-outline w-full justify-center text-[10px] py-1.5">
                  {inspector.gitStatus === 'clean' ? 'View Log' : 'Stage Changes'}
                </button>
              </div>

              {/* Metrics */}
              <div className="px-4 py-3 border-b border-paper-muted">
                <p className="font-mono text-[9px] tracking-widest uppercase text-ink-muted mb-3">Metrics</p>
                {[
                  {
                    label: 'Complexity',
                    val: inspector.complexity,
                    color: inspector.complexity > 70 ? 'bg-accent-red' : inspector.complexity > 40 ? 'bg-accent-yellow' : 'bg-[#4EC9B0]',
                    text:  inspector.complexity > 70 ? 'text-accent-red' : inspector.complexity > 40 ? 'text-accent-yellow' : 'text-[#4EC9B0]',
                    disp:  inspector.complexity > 70 ? 'High' : inspector.complexity > 40 ? 'Med' : 'Low',
                  },
                  { label: 'Coverage', val: inspector.coverage, color: 'bg-accent-blue', text: 'text-accent-blue', disp: `${inspector.coverage}%` },
                ].map(m => (
                  <div key={m.label} className="mb-3">
                    <div className="flex justify-between mb-1">
                      <span className="font-mono text-[11px] text-ink">{m.label}</span>
                      <span className={`font-mono text-[11px] font-semibold ${m.text}`}>{m.disp}</span>
                    </div>
                    <div className="metric-bar">
                      <div className={`metric-bar-fill ${m.color} transition-all duration-500`} style={{ width: `${m.val}%` }} />
                    </div>
                  </div>
                ))}
              </div>

              {/* Imports */}
              {inspector.imports.length > 0 && (
                <div className="px-4 py-3 border-b border-paper-muted">
                  <p className="font-mono text-[9px] tracking-widest uppercase text-ink-muted mb-2">
                    Imports ({inspector.imports.length})
                  </p>
                  {inspector.imports.map((imp, i) => (
                    <button
                      key={i}
                      onClick={() => fileContents[imp.from] !== undefined && openFile(imp.from)}
                      disabled={fileContents[imp.from] === undefined}
                      title={fileContents[imp.from] !== undefined ? `Open ${imp.from}` : 'External dependency'}
                      className="flex items-start gap-1.5 py-1 hover:bg-paper-dim px-1 -mx-1 cursor-pointer group w-full text-left disabled:cursor-default disabled:hover:bg-transparent"
                    >
                      <ArrowRight size={11} className="text-ink-muted mt-0.5 flex-shrink-0 group-hover:text-ink" />
                      <div className="min-w-0">
                        <span className="font-mono text-[11px] text-ink block truncate">{imp.name}</span>
                        <span className="font-mono text-[10px] text-ink-muted truncate block">{imp.from}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {/* Symbols */}
              {inspector.symbols.length > 0 && (
                <div className="px-4 py-3 border-b border-paper-muted">
                  <p className="font-mono text-[9px] tracking-widest uppercase text-ink-muted mb-2">
                    Symbols ({inspector.symbols.length})
                  </p>
                  {inspector.symbols.map((sym, i) => (
                    <button
                      key={i}
                      onClick={() => {
                        setSearchQuery(sym.name)
                        setSearchOpen(true)
                        setTimeout(() => searchRef.current?.focus(), 50)
                      }}
                      className="flex items-center gap-2 py-1.5 hover:bg-paper-dim px-1 -mx-1 cursor-pointer group w-full text-left"
                      title={`Find ${sym.name} (line ${sym.line})`}
                    >
                      <span className="flex-shrink-0 w-4 flex items-center justify-center">{kindIcon(sym.kind)}</span>
                      <span className="font-mono text-[11px] text-ink flex-1 truncate">{sym.name}</span>
                      {sym.exported && (
                        <span className="font-mono text-[9px] text-[#4EC9B0] border border-[#4EC9B0] px-1 flex-shrink-0">exp</span>
                      )}
                      <span className="font-mono text-[10px] text-ink-muted flex-shrink-0 opacity-0 group-hover:opacity-100">:{sym.line}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Problems */}
              {inspector.problems.length > 0 && (
                <div className="px-4 py-3">
                  <p className="font-mono text-[9px] tracking-widest uppercase text-ink-muted mb-2">
                    Problems ({inspector.problems.length})
                  </p>
                  {inspector.problems.map((p, i) => (
                    <div key={i} className={`flex items-start gap-1.5 py-1.5 px-2 -mx-2 mb-1 border-l-2 ${p.severity === 'error' ? 'border-accent-red bg-[#FFCFCC]/20' : 'border-accent-yellow bg-[#FFCC00]/10'}`}>
                      {p.severity === 'error'
                        ? <AlertCircle size={11} className="text-accent-red flex-shrink-0 mt-0.5" />
                        : <Info size={11} className="text-accent-yellow flex-shrink-0 mt-0.5" />
                      }
                      <span className="font-body text-[11px] text-ink leading-snug">{p.msg}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Collapsed inspector */
          <button
            className="hidden w-8 shrink-0 items-center justify-center border-l border-outline bg-paper transition-colors hover:bg-paper-dim lg:flex"
            onClick={() => setInspOpen(true)}
            title="Open Inspector"
          >
            <span className="font-mono text-[9px] tracking-widest uppercase text-ink-muted" style={{ writingMode: 'vertical-rl' }}>
              Inspector
            </span>
          </button>
        )}
      </div>

      {/* ── Context menu ──────────────────────────────────────────────────────── */}
      {ctxMenu && (
        <ContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={buildCtxItems(ctxMenu.node)}
          onClose={() => setCtxMenu(null)}
        />
      )}
      {/* ── Selection Hint (floating "Explain" button) ────────────────────────── */}
      {codeSelection && (
        <SelectionHint
          x={codeSelection.hintX}
          y={codeSelection.hintY}
          lineCount={codeSelection.endLine - codeSelection.startLine + 1}
          audienceLevel={explainLevel}
          onAudienceChange={changeExplainLevel}
          onExplain={handleExplain}
          onDismiss={() => setCodeSelection(null)}
        />
      )}
    </AppShell>
  )
}
