import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { Search, X } from 'lucide-react'
import { supportLinks, workspaceLinks } from './workspaceNavigation'

const actions = [
  ...[...workspaceLinks, ...supportLinks].filter(link => link.quickAccess),
  { to: null, icon: Search, label: 'Search' },
]

function point(angle: number, radius: number) {
  return {
    x: 50 + Math.cos(angle) * radius,
    y: 50 + Math.sin(angle) * radius,
  }
}

const step = (2 * Math.PI) / actions.length
const sectors = actions.map((action, index) => {
  const angle = index * step - Math.PI / 2
  // Leave a small separator between sectors and enough room for the close button.
  const start = angle - step / 2 + 0.012
  const end = angle + step / 2 - 0.012
  const arc = Array.from({ length: 9 }, (_, segment) => start + segment * (end - start) / 8)
  const points = [...arc.map(value => point(value, 50)), ...arc.reverse().map(value => point(value, 17))]
  return {
    ...action,
    labelPosition: point(angle, 34),
    clipPath: 'polygon(' + points.map(({ x, y }) => `${x}% ${y}%`).join(', ') + ')',
  }
})

export type WheelPosition = { x: number; y: number }

interface WorkspaceWheelProps {
  position: WheelPosition
  pathname: string
  onChoose: (to: string | null) => void
  onDismiss: (restoreFocus: boolean) => void
}

export function WorkspaceWheel({ position, pathname, onChoose, onDismiss }: WorkspaceWheelProps) {
  const wheel = useRef<HTMLDivElement>(null)
  const items = useRef<Array<HTMLButtonElement | null>>([])
  const activeIndex = Math.max(0, sectors.findIndex(sector => sector.to === pathname))
  const gutter = 8
  const width = document.documentElement.clientWidth
  const height = document.documentElement.clientHeight
  const size = Math.min(292, width - gutter * 2, height - gutter * 2)
  const left = Math.min(Math.max(position.x - size / 2, gutter), width - size - gutter)
  const top = Math.min(Math.max(position.y - size / 2, gutter), height - size - gutter)

  useLayoutEffect(() => {
    items.current[activeIndex]?.focus({ preventScroll: true })
  }, [activeIndex, position])

  useLayoutEffect(() => {
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !wheel.current?.contains(event.target)) onDismiss(false)
    }
    const dismissOnResize = () => onDismiss(true)
    document.addEventListener('pointerdown', dismissOutside, true)
    window.addEventListener('resize', dismissOnResize)
    window.addEventListener('blur', dismissOnResize)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true)
      window.removeEventListener('resize', dismissOnResize)
      window.removeEventListener('blur', dismissOnResize)
    }
  }, [onDismiss])

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
      }
      onDismiss(true)
      return
    }
    const current = items.current.indexOf(document.activeElement as HTMLButtonElement)
    const index = current < 0 ? activeIndex : current
    let next: number
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown': next = (index + 1) % sectors.length; break
      case 'ArrowLeft':
      case 'ArrowUp': next = (index - 1 + sectors.length) % sectors.length; break
      case 'Home': next = 0; break
      case 'End': next = sectors.length - 1; break
      default: return
    }
    event.preventDefault()
    items.current[next]?.focus()
  }

  return (
    <div
      ref={wheel}
      className="workspace-wheel"
      style={{ left, top, width: size, height: size }}
      onContextMenu={event => event.preventDefault()}
      onKeyDown={moveFocus}
    >
      <div role="menu" aria-label="Workspace actions">
        {sectors.map(({ to, icon: Icon, label, clipPath, labelPosition }, index) => (
          <button
            key={label}
            ref={element => { items.current[index] = element }}
            type="button"
            role="menuitem"
            tabIndex={-1}
            aria-current={to === pathname ? 'page' : undefined}
            className="workspace-wheel-action"
            style={{ clipPath }}
            onClick={() => onChoose(to)}
          >
            <span className="workspace-wheel-label" style={{ left: `${labelPosition.x}%`, top: `${labelPosition.y}%` }}>
              <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
              {label}
            </span>
          </button>
        ))}
      </div>
      <button type="button" className="workspace-wheel-close" tabIndex={-1} aria-label="Close workspace actions" onClick={() => onDismiss(true)}>
        <X size={20} aria-hidden="true" />
      </button>
    </div>
  )
}
