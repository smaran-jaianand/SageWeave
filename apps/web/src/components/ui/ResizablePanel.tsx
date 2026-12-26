import { type ReactNode } from 'react'
import { useResize } from '@/hooks/useResize'

interface ResizableSidebarProps {
  side:        'left' | 'right'
  defaultWidth: number
  minWidth:    number
  maxWidth:    number
  children:    ReactNode
  className?:  string
}

/**
 * A panel that can be resized by dragging its inner edge.
 * side='left'  → divider on the right, handle increases width when dragged right
 * side='right' → divider on the left, handle decreases width when dragged left
 */
export function ResizableSidebar({
  side, defaultWidth, minWidth, maxWidth, children, className = '',
}: ResizableSidebarProps) {
  const direction = side === 'left' ? 'right' : 'left'
  const [width, handleRef] = useResize(defaultWidth, minWidth, maxWidth, direction)

  return (
    <div
      className={`flex-shrink-0 relative flex ${side === 'left' ? 'flex-row' : 'flex-row-reverse'} ${className}`}
      style={{ width }}
    >
      {/* Content */}
      <div className="flex-1 min-w-0 overflow-hidden flex flex-col">
        {children}
      </div>

      {/* Drag handle */}
      <div
        ref={handleRef}
        className={`
          w-1 flex-shrink-0 cursor-col-resize group
          ${side === 'left' ? 'border-r-2 border-ink' : 'border-l-2 border-ink'}
          hover:bg-accent-yellow/40 active:bg-accent-yellow/70 transition-colors
          relative z-10
        `}
        title="Drag to resize"
      >
        {/* Center pip */}
        <div className="
          absolute top-1/2 -translate-y-1/2 left-1/2 -translate-x-1/2
          flex flex-col gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity
        ">
          {[0,1,2].map(i => (
            <span key={i} className="w-0.5 h-3 bg-ink-muted rounded-full" />
          ))}
        </div>
      </div>
    </div>
  )
}

interface ResizableBottomPanelProps {
  defaultHeight: number
  minHeight:     number
  maxHeight:     number
  children:      ReactNode
  className?:    string
}

export function ResizableBottomPanel({
  defaultHeight, minHeight, maxHeight, children, className = '',
}: ResizableBottomPanelProps) {
  const [height, handleRef] = useResize(defaultHeight, minHeight, maxHeight, 'up')

  return (
    <div
      className={`flex-shrink-0 flex flex-col border-t-2 border-ink ${className}`}
      style={{ height }}
    >
      {/* Drag handle bar */}
      <div
        ref={handleRef}
        className="
          h-1 flex-shrink-0 cursor-row-resize group
          hover:bg-accent-yellow/40 active:bg-accent-yellow/70 transition-colors
          flex items-center justify-center
        "
        title="Drag to resize"
      >
        <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          {[0,1,2].map(i => (
            <span key={i} className="h-0.5 w-3 bg-ink-muted rounded-full" />
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
        {children}
      </div>
    </div>
  )
}
