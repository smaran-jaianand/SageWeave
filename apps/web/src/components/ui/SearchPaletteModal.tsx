import { useState, useEffect, useRef, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Search, FileCode2, Box, Braces, Hash, Layers,
  Terminal, ArrowRight, X, Sparkles, Folder,
} from 'lucide-react'
import { useProject } from '@/context/ProjectContext'

interface SearchPaletteModalProps {
  isOpen: boolean
  onClose: () => void
}

interface PaletteItem {
  id: string
  type: 'file' | 'symbol' | 'graph' | 'command'
  title: string
  subtitle: string
  icon: React.ReactNode
  searchText?: string
  action: () => void
}

export function SearchPaletteModal({ isOpen, onClose }: SearchPaletteModalProps) {
  const navigate = useNavigate()
  const { indexedFiles, graphNodes } = useProject()
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (isOpen) {
      setQuery('')
      setSelectedIndex(0)
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }, [isOpen])

  // Build searchable items
  const allItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = []

    // Quick Commands
    items.push(
      {
        id: 'cmd-overview',
        type: 'command',
        title: 'Open Overview & Chat',
        subtitle: 'Navigate to project overview',
        icon: <Terminal size={14} className="text-accent-yellow" />,
        action: () => {
          navigate('/')
          onClose()
        },
      },
      {
        id: 'cmd-explorer',
        type: 'command',
        title: 'Open Code Explorer',
        subtitle: 'Browse files & tree hierarchy',
        icon: <Folder size={14} className="text-[#3178C6]" />,
        action: () => {
          navigate('/explorer')
          onClose()
        },
      },
      {
        id: 'cmd-graph',
        type: 'command',
        title: 'Open Context Graph',
        subtitle: 'View live dependency graph',
        icon: <Layers size={14} className="text-[#4EC9B0]" />,
        action: () => {
          navigate('/graph')
          onClose()
        },
      },
      {
        id: 'cmd-analyses',
        type: 'command',
        title: 'Open Analyses & Reports',
        subtitle: 'View generated architecture analyses',
        icon: <Sparkles size={14} className="text-[#D4613A]" />,
        action: () => {
          navigate('/analyses')
          onClose()
        },
      }
    )

    // Files
    indexedFiles.forEach((file) => {
      items.push({
        id: `file-${file.id}`,
        type: 'file',
        title: file.name,
        subtitle: `${file.path} (${file.lineCount} lines · ${file.language})`,
        icon: <FileCode2 size={14} className="text-ink" />,
        searchText: file.content,
        action: () => {
          navigate('/explorer', { state: { filePath: file.path } })
          onClose()
        },
      })

      // Symbols within file
      file.symbols.forEach((sym) => {
        const kindIcon =
          sym.kind === 'class' ? <Box size={13} className="text-[#4EC9B0]" /> :
          sym.kind === 'interface' ? <Braces size={13} className="text-[#569CD6]" /> :
          sym.kind === 'type' ? <Hash size={13} className="text-[#9CDCFE]" /> :
          <span className="text-[#DCDCAA] font-bold font-mono text-[11px]">ƒ</span>

        items.push({
          id: `sym-${file.id}-${sym.name}-${sym.line}`,
          type: 'symbol',
          title: sym.name,
          subtitle: `${sym.kind} in ${file.path}:${sym.line}`,
          icon: kindIcon,
          searchText: `${sym.name} ${sym.kind} ${file.path}`,
          action: () => {
            navigate('/explorer', { state: { filePath: file.path, line: sym.line } })
            onClose()
          },
        })
      })
    })

    // Graph Nodes
    graphNodes.forEach((node) => {
      items.push({
        id: `graph-${node.id}`,
        type: 'graph',
        title: `Graph: ${node.data.label}`,
        subtitle: `${node.data.category} · ${node.data.complexity} complexity`,
        icon: <Layers size={14} className="text-accent-yellow" />,
        action: () => {
          navigate('/graph', { state: { nodeId: node.id, filePath: node.data.path } })
          onClose()
        },
      })
    })

    return items
  }, [indexedFiles, graphNodes, navigate, onClose])

  const filteredItems = useMemo(() => {
    if (!query.trim()) return allItems.slice(0, 10)
    const q = query.toLowerCase()
    return allItems
      .filter((item) => item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q) || item.searchText?.toLowerCase().includes(q))
      .slice(0, 12)
  }, [allItems, query])

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedIndex((prev) => (prev + 1) % Math.max(1, filteredItems.length))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedIndex((prev) => (prev - 1 + filteredItems.length) % Math.max(1, filteredItems.length))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (filteredItems[selectedIndex]) {
        filteredItems[selectedIndex].action()
      }
    } else if (e.key === 'Escape') {
      onClose()
    }
  }

  if (!isOpen) return null

  return (
    <div onClick={onClose} className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-3 pt-20 backdrop-blur-[2px] animate-fadein">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search repository"
        className="flex w-full max-w-xl flex-col overflow-hidden rounded-lg border border-outline bg-paper-bright shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search header input */}
        <div className="flex items-center border-b border-outline bg-paper px-4 py-3">
          <Search size={16} className="text-ink-muted mr-3 flex-shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setSelectedIndex(0)
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search files, symbols, commands, or graph nodes…"
            aria-label="Search files, symbols, commands, or graph nodes"
            className="flex-1 bg-transparent font-mono text-[13px] text-ink outline-none placeholder:text-ink-muted"
          />
          <div className="flex items-center gap-1.5 ml-2">
            <kbd className="font-mono text-[10px] px-1.5 py-0.5 border border-ink/30 bg-paper-dim text-ink-muted">ESC</kbd>
            <button
              onClick={onClose}
              className="w-6 h-6 flex items-center justify-center hover:bg-paper-dim text-ink-muted hover:text-ink"
            >
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Results List */}
        <div className="max-h-96 overflow-y-auto divide-y divide-ink/10">
          {filteredItems.length === 0 ? (
            <div className="py-10 text-center text-ink-muted font-mono text-[11px]">
              No matching files or symbols found for "{query}".
            </div>
          ) : (
            filteredItems.map((item, idx) => {
              const isSelected = idx === selectedIndex
              return (
                <button
                  key={item.id}
                  onClick={item.action}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`w-full flex items-center justify-between px-4 py-3 text-left transition-colors
                    ${isSelected ? 'bg-ink text-paper-bright' : 'hover:bg-paper-dim text-ink'}`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-6 h-6 flex items-center justify-center flex-shrink-0">
                      {item.icon}
                    </div>
                    <div className="min-w-0">
                      <p className={`font-mono text-[12px] font-semibold truncate ${isSelected ? 'text-paper-bright' : 'text-ink'}`}>
                        {item.title}
                      </p>
                      <p className={`font-mono text-[10px] truncate ${isSelected ? 'text-paper-bright/70' : 'text-ink-muted'}`}>
                        {item.subtitle}
                      </p>
                    </div>
                  </div>
                  <ArrowRight
                    size={12}
                    className={`flex-shrink-0 ml-2 ${isSelected ? 'text-accent-yellow opacity-100' : 'opacity-0'}`}
                  />
                </button>
              )
            })
          )}
        </div>

        {/* Palette Footer */}
        <div className="px-4 py-2 border-t border-ink/20 bg-paper flex items-center justify-between font-mono text-[10px] text-ink-muted">
          <span>Navigate: <kbd className="border border-ink/30 px-1">↑</kbd> <kbd className="border border-ink/30 px-1">↓</kbd></span>
          <span>Select: <kbd className="border border-ink/30 px-1">↵ Enter</kbd></span>
          <span>Close: <kbd className="border border-ink/30 px-1">Esc</kbd></span>
        </div>
      </div>
    </div>
  )
}
