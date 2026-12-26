import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { TopBar } from './TopBar'
import { WorkspaceWheel, type WheelPosition } from './WorkspaceWheel'

interface AppShellProps {
  children: React.ReactNode
  topbarTitle?: string
  topbarBreadcrumb?: string[]
}

function usesOwnContextMenu(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest(
    'input, textarea, select, a[href], [contenteditable]:not([contenteditable="false"]), .xterm, [role="dialog"], [data-file-context-menu]',
  ))
}

function containsSelectedText(position: WheelPosition) {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return false
  return Array.from(selection.getRangeAt(0).getClientRects()).some(rect =>
    position.x >= rect.left && position.x <= rect.right && position.y >= rect.top && position.y <= rect.bottom,
  )
}

export function AppShell({ children, topbarTitle, topbarBreadcrumb }: AppShellProps) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [navigationOpen, setNavigationOpen] = useState(false)
  const [searchPaletteOpen, setSearchPaletteOpen] = useState(false)
  const [wheelPosition, setWheelPosition] = useState<WheelPosition | null>(null)
  const navigationRef = useRef<HTMLDivElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)

  const closeWheel = useCallback((restoreFocus: boolean) => {
    setWheelPosition(null)
    if (restoreFocus && returnFocus.current?.isConnected) returnFocus.current.focus({ preventScroll: true })
  }, [])

  const openSearch = useCallback(() => {
    closeWheel(false)
    setSearchPaletteOpen(true)
  }, [closeWheel])

  const openWheel = (position: WheelPosition, main: HTMLElement) => {
    const focused = document.activeElement
    if (!(focused instanceof HTMLElement) || !focused.closest('.workspace-wheel')) {
      returnFocus.current = focused instanceof HTMLElement && focused !== document.body ? focused : main
    }
    setWheelPosition(position)
  }

  const handleContextMenu = (event: MouseEvent<HTMLElement>) => {
    if (event.defaultPrevented || searchPaletteOpen || usesOwnContextMenu(event.target)) return
    const position = { x: event.clientX, y: event.clientY }
    if (containsSelectedText(position)) return
    event.preventDefault()
    openWheel(position, event.currentTarget)
  }

  const handleContextKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || searchPaletteOpen || usesOwnContextMenu(event.target)) return
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
    const bounds = (event.target instanceof HTMLElement ? event.target : event.currentTarget).getBoundingClientRect()
    event.preventDefault()
    openWheel({ x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 }, event.currentTarget)
  }

  const chooseWheelAction = (to: string | null) => {
    if (to === null) {
      openSearch()
      return
    }
    closeWheel(to === pathname)
    if (to !== pathname) navigate(to)
  }

  useEffect(() => {
    if (!navigationOpen) return
    const navigation = navigationRef.current
    navigation?.querySelector<HTMLElement>('[aria-current="page"], nav a')?.focus()
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setNavigationOpen(false)
      document.getElementById('workspace-nav-toggle')?.focus()
    }
    const desktop = window.matchMedia('(min-width: 768px)')
    const reset = () => { if (desktop.matches) setNavigationOpen(false) }
    window.addEventListener('keydown', dismiss)
    desktop.addEventListener('change', reset)
    return () => {
      window.removeEventListener('keydown', dismiss)
      desktop.removeEventListener('change', reset)
    }
  }, [navigationOpen])

  return (
    <div className="workspace-shell">
      <TopBar
        title={topbarTitle}
        breadcrumb={topbarBreadcrumb}
        navigationOpen={navigationOpen}
        onToggleNavigation={() => setNavigationOpen(open => !open)}
        searchPaletteOpen={searchPaletteOpen}
        onOpenSearch={openSearch}
        onCloseSearch={() => setSearchPaletteOpen(false)}
      />
      <div className="relative flex min-h-0 flex-1">
        {navigationOpen && (
          <button
            type="button"
            className="absolute inset-0 z-30 cursor-default bg-black/40 md:hidden"
            aria-label="Close navigation"
            tabIndex={-1}
            onClick={() => {
              setNavigationOpen(false)
              document.getElementById('workspace-nav-toggle')?.focus()
            }}
          />
        )}
        <div id="workspace-navigation" ref={navigationRef} className={navigationOpen ? 'workspace-navigation is-open' : 'workspace-navigation'}>
          <Sidebar onNavigate={() => setNavigationOpen(false)} />
        </div>
        <main
          className="min-w-0 flex-1 overflow-hidden"
          tabIndex={0}
          onContextMenu={handleContextMenu}
          onKeyDown={handleContextKey}
        >
          {children}
        </main>
      </div>
      {wheelPosition && <WorkspaceWheel position={wheelPosition} pathname={pathname} onChoose={chooseWheelAction} onDismiss={closeWheel} />}
    </div>
  )
}
