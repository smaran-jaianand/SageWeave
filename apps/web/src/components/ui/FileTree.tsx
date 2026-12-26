import { useState, useRef } from 'react'
import {  ChevronRight, Folder, FolderOpen, FileCode, FileJson,
  FileText, File, FileSpreadsheet, FilePlus, FolderPlus,
} from 'lucide-react'
import { getFolderTheme } from '@/services/folderTheme'

export interface FileTreeNode {
  id: string
  name: string
  type: 'file' | 'folder'
  children?: FileTreeNode[]
  language?: string
}

// ─── Icon helpers with rich extension support ────────────────────────────────
function getFileIcon(name: string) {
  const ext = name.split('.').pop()?.toLowerCase()
  switch (ext) {
    case 'ts':
    case 'tsx':
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
    case 'py':
      return FileCode
    case 'json':
    case 'yaml':
    case 'yml':
    case 'toml':
      return FileJson
    case 'md':
    case 'txt':
    case 'doc':
      return FileText
    case 'csv':
    case 'sql':
      return FileSpreadsheet
    default:
      return File
  }
}

function getFileColor(name: string, isSelected: boolean) {
  if (isSelected) return 'inherit'
  const ext = name.split('.').pop()?.toLowerCase()
  switch (ext) {
    case 'ts':
    case 'tsx':
      return '#3178C6'
    case 'js':
    case 'jsx':
      return '#E5A00D'
    case 'py':
      return '#3572A5'
    case 'json':
      return '#CBCB41'
    case 'css':
    case 'scss':
      return '#563D7C'
    case 'md':
      return '#4EC9B0'
    default:
      return '#5A5A5A'
  }
}

// ─── FileTreeItem ─────────────────────────────────────────────────────────────
interface FileTreeItemProps {
  node: FileTreeNode
  depth?: number
  selectedId?: string
  onSelect?: (node: FileTreeNode) => void
  onContextMenu?: (node: FileTreeNode, e: React.MouseEvent) => void
  renamingId?: string | null
  renameValue?: string
  onRenameChange?: (v: string) => void
  onRenameCommit?: () => void
  onRenameCancel?: () => void
  creatingIn?: string | null
  creatingType?: 'file' | 'folder'
  newName?: string
  onNewNameChange?: (v: string) => void
  onNewNameCommit?: () => void
  onNewNameCancel?: () => void
}

function FileTreeItem({
  node,
  depth = 0,
  selectedId,
  onSelect,
  onContextMenu,
  renamingId,
  renameValue,
  onRenameChange,
  onRenameCommit,
  onRenameCancel,
  creatingIn,
  creatingType,
  newName,
  onNewNameChange,
  onNewNameCommit,
  onNewNameCancel,
}: FileTreeItemProps) {
  // Keep the explorer compact on first load. A folder only expands after the
  // user explicitly opens it, rather than rendering the entire project tree.
  const [expanded, setExpanded] = useState(false)
  const renameRef = useRef<HTMLInputElement>(null)
  const newRef = useRef<HTMLInputElement>(null)

  const isFolder = node.type === 'folder'
  const isSelected = selectedId === node.id
  const isRenaming = renamingId === node.id
  const folderTheme = getFolderTheme(node.id || node.name)
  const hasSemanticFolderTheme = isFolder && folderTheme.id !== 'generic'

  const Icon = isFolder ? (expanded ? FolderOpen : Folder) : getFileIcon(node.name)
  const iconColor = isFolder
    ? (isSelected ? 'inherit' : folderTheme.color)
    : getFileColor(node.name, isSelected)

  const handleClick = () => {
    if (isFolder) setExpanded((e) => !e)
    else onSelect?.(node)
  }

  const handleDblClick = () => {
    if (onRenameChange && onRenameCommit) {
      onRenameChange(node.name)
      setTimeout(() => renameRef.current?.select(), 0)
    }
  }

  const sharedChildProps = {
    selectedId,
    onSelect,
    onContextMenu,
    renamingId,
    renameValue,
    onRenameChange,
    onRenameCommit,
    onRenameCancel,
    creatingIn,
    creatingType,
    newName,
    onNewNameChange,
    onNewNameCommit,
    onNewNameCancel,
  }

  return (
    <div>
      {/* Node Row */}
      <div
        role="button"
        tabIndex={0}
        data-file-context-menu={onContextMenu ? '' : undefined}
        onClick={handleClick}
        onDoubleClick={handleDblClick}
        onContextMenu={(e) => {
          e.preventDefault()
          onContextMenu?.(node, e)
        }}
        onKeyDown={(e) => e.key === 'Enter' && handleClick()}
        className={`
          flex items-center gap-1.5 py-[3px] px-2 cursor-pointer select-none
          font-mono text-[12px] transition-colors group
          ${isSelected ? 'bg-signal-soft text-ink shadow-[inset_2px_0_var(--color-signal)]' : 'text-ink hover:bg-paper-dim'}
        `}
        style={{
          paddingLeft: `${8 + depth * 16}px`,
          ...(hasSemanticFolderTheme && !isSelected
            ? { borderLeft: `3px solid ${folderTheme.color}`, backgroundColor: folderTheme.tint }
            : {}),
        }}
      >
        {isFolder && (
          <ChevronRight
            size={12}
            strokeWidth={2}
            className={`transition-transform flex-shrink-0 ${expanded ? 'rotate-90' : ''}`}
          />
        )}
        {!isFolder && <span className="w-3 flex-shrink-0" />}

        <Icon
          size={13}
          strokeWidth={1.6}
          className="flex-shrink-0"
          style={{ color: iconColor }}
        />

        {isRenaming ? (
          <input
            ref={renameRef}
            autoFocus
            value={renameValue}
            onChange={(e) => onRenameChange?.(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onRenameCommit?.()
              if (e.key === 'Escape') onRenameCancel?.()
              e.stopPropagation()
            }}
            onBlur={onRenameCancel}
            onClick={(e) => e.stopPropagation()}
            className="flex-1 bg-paper-bright text-ink px-1 outline outline-2 outline-accent-blue font-mono text-[12px]"
          />
        ) : (
          <span
            className={`${isFolder ? 'font-semibold' : ''} flex-1 truncate`}
            style={hasSemanticFolderTheme && !isSelected ? { color: folderTheme.color } : undefined}
          >
            {node.name}
          </span>
        )}
      </div>

      {/* Children */}
      {isFolder && expanded && (
        <div>
          {node.children?.map((child) => (
            <FileTreeItem key={child.id} node={child} depth={depth + 1} {...sharedChildProps} />
          ))}

          {/* Child new-item creation */}
          {creatingIn === node.id && (
            <div
              className="flex items-center gap-1.5 py-[3px] px-2 animate-fadein"
              style={{ paddingLeft: `${8 + (depth + 1) * 16}px` }}
            >
              <span className="w-3 flex-shrink-0" />
              {creatingType === 'folder' ? (
                <Folder size={13} className="text-accent-blue flex-shrink-0" />
              ) : (
                <File size={13} className="text-ink-dim flex-shrink-0" />
              )}
              <input
                ref={newRef}
                autoFocus
                value={newName}
                onChange={(e) => onNewNameChange?.(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onNewNameCommit?.()
                  if (e.key === 'Escape') onNewNameCancel?.()
                  e.stopPropagation()
                }}
                onBlur={onNewNameCancel}
                placeholder={creatingType === 'folder' ? 'folder name' : 'file name'}
                className="flex-1 bg-paper-bright text-ink px-1 outline outline-2 outline-accent-blue font-mono text-[12px] placeholder:text-ink-muted"
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── FileTree ─────────────────────────────────────────────────────────────────
export interface FileTreeProps {
  nodes: FileTreeNode[]
  selectedId?: string
  onSelect?: (node: FileTreeNode) => void
  onContextMenu?: (node: FileTreeNode, e: React.MouseEvent) => void
  renamingId?: string | null
  renameValue?: string
  onRenameChange?: (v: string) => void
  onRenameCommit?: () => void
  onRenameCancel?: () => void
  creatingIn?: string | null
  creatingType?: 'file' | 'folder'
  newName?: string
  onNewNameChange?: (v: string) => void
  onNewNameCommit?: () => void
  onNewNameCancel?: () => void
  onTriggerCreateRoot?: (type: 'file' | 'folder') => void
}

export function FileTree(props: FileTreeProps) {
  const {
    nodes,
    creatingIn,
    creatingType,
    newName,
    onNewNameChange,
    onNewNameCommit,
    onNewNameCancel,
    onTriggerCreateRoot,
    ...rest
  } = props

  return (
    <div className="overflow-y-auto h-full flex flex-col">
      {/* Nodes list */}
      <div className="flex-1">
        {nodes.map((node) => (
          <FileTreeItem
            key={node.id}
            node={node}
            creatingIn={creatingIn}
            creatingType={creatingType}
            newName={newName}
            onNewNameChange={onNewNameChange}
            onNewNameCommit={onNewNameCommit}
            onNewNameCancel={onNewNameCancel}
            {...rest}
          />
        ))}

        {/* Root-level inline new-item input */}
        {creatingIn === '' && (
          <div className="flex items-center gap-1.5 py-[3px] px-2 animate-fadein" style={{ paddingLeft: '8px' }}>
            <span className="w-3 flex-shrink-0" />
            {creatingType === 'folder' ? (
              <Folder size={13} className="text-accent-blue flex-shrink-0" />
            ) : (
              <File size={13} className="text-ink-dim flex-shrink-0" />
            )}
            <input
              autoFocus
              value={newName}
              onChange={(e) => onNewNameChange?.(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onNewNameCommit?.()
                if (e.key === 'Escape') onNewNameCancel?.()
                e.stopPropagation()
              }}
              onBlur={onNewNameCancel}
              placeholder={creatingType === 'folder' ? 'folder name' : 'file name'}
              className="flex-1 bg-paper-bright text-ink px-1 outline outline-2 outline-accent-blue font-mono text-[12px] placeholder:text-ink-muted"
            />
          </div>
        )}

        {/* Empty state when tree has 0 files and not creating */}
        {nodes.length === 0 && creatingIn === null && (
          <div className="px-4 py-8 flex flex-col items-center justify-center gap-3 text-center">
            <span className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">Empty workspace</span>
            <p className="font-body text-[11px] text-ink-muted leading-snug">
              Create a file or folder to start working.
            </p>
            <div className="flex items-center gap-2 mt-1">
              <button
                onClick={() => onTriggerCreateRoot?.('file')}
                className="flex items-center gap-1 px-2 py-1 border border-ink bg-paper-bright hover:bg-paper-dim font-mono text-[9px] font-bold uppercase transition-colors"
              >
                <FilePlus size={10} /> + File
              </button>
              <button
                onClick={() => onTriggerCreateRoot?.('folder')}
                className="flex items-center gap-1 px-2 py-1 border border-ink bg-paper-bright hover:bg-paper-dim font-mono text-[9px] font-bold uppercase transition-colors"
              >
                <FolderPlus size={10} /> + Folder
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
