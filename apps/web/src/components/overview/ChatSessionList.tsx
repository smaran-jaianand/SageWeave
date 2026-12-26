import { useState } from 'react'
import {  MessageSquare, Plus, Trash2, Edit2, Check,
  Clock, Sparkles,
} from 'lucide-react'
import { useSession, type ChatSession } from '@/context/SessionContext'

function formatTimeAgo(isoString: string): string {
  try {
    const diffMs = Date.now() - new Date(isoString).getTime()
    const diffMins = Math.floor(diffMs / 60000)
    if (diffMins < 1) return 'just now'
    if (diffMins < 60) return `${diffMins}m ago`
    const diffHours = Math.floor(diffMins / 60)
    if (diffHours < 24) return `${diffHours}h ago`
    const diffDays = Math.floor(diffHours / 24)
    return `${diffDays}d ago`
  } catch {
    return 'recently'
  }
}

export function ChatSessionList() {
  const {
    sessions,
    activeSessionId,
    createSession,
    selectSession,
    deleteSession,
    renameSession,
    hasEarlierChats,
    restoreEarlierChats,
  } = useSession()

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [restoreError, setRestoreError] = useState(false)

  const handleStartRename = (s: ChatSession, e: React.MouseEvent) => {
    e.stopPropagation()
    setEditingId(s.id)
    setEditTitle(s.title)
  }

  const handleSaveRename = (s: ChatSession, e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation()
    renameSession(s.id, editTitle)
    setEditingId(null)
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-paper overflow-hidden">
      {/* Sessions Header with + New Chat button */}
      <div className="flex h-14 shrink-0 items-center justify-between gap-1 border-b border-outline bg-paper-bright px-3">
        <div className="flex items-center gap-1.5">
          <MessageSquare size={12} className="text-ink-muted" />
          <span className="text-xs font-semibold text-ink">
            Chat history
          </span>
        </div>
        <button
          id="new-chat-button"
          onClick={() => createSession()}
          className="btn btn-outline gap-1 px-2 py-1 text-xs"
          title="Start a new chat session"
        >
          <Plus size={10} strokeWidth={2.5} />
          <span>New Chat</span>
        </button>
      </div>

      {/* Sessions List */}
      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {hasEarlierChats && (
          <div className="space-y-1 px-2 py-2">
            <button
              type="button"
              className="btn btn-outline text-xs"
              onClick={() => {
                if (window.confirm('Earlier chats were saved by project name. Restore them here only if this is the project they came from.')) {
                  setRestoreError(!restoreEarlierChats())
                }
              }}
            >
              Restore earlier chats
            </button>
            {restoreError && <p role="status" className="text-xs text-ink-muted">Could not restore chats in this browser.</p>}
          </div>
        )}
        {sessions.length === 0 ? (
          <div className="px-4 py-8 flex flex-col items-center justify-center gap-2 text-center">
            <Sparkles size={20} className="text-ink-muted/40" />
            <span className="font-mono text-[10px] uppercase tracking-widest text-ink-muted">No chats yet</span>
            <p className="font-body text-[11px] text-ink-muted leading-snug">
              Ask a question in chat or click <strong>New Chat</strong> above to start.
            </p>
          </div>
        ) : (
          sessions.map((s) => {
            const isActive = s.id === activeSessionId
            const isEditing = s.id === editingId

            return (
              <div
                key={s.id}
                onClick={() => selectSession(s.id)}
                className={`group relative flex w-full cursor-pointer items-start gap-1 rounded-md border px-2 py-2.5 text-left transition-colors
                  ${isActive ? 'border-accent-signal/20 bg-signal-soft text-ink' : 'border-transparent text-ink hover:bg-paper-dim'}`}
              >
                {/* Active indicator bar */}
                {isActive && (
                  <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-accent-signal" />
                )}

                <div className="flex-1 min-w-0">
                  {isEditing ? (
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveRename(s, e)
                          if (e.key === 'Escape') setEditingId(null)
                        }}
                        autoFocus
                        className="bg-paper-bright border border-ink text-ink font-mono text-[10px] px-1.5 py-0.5 w-full outline-none"
                      />
                      <button
                        onClick={(e) => handleSaveRename(s, e)}
                        className="p-1 text-[#4EC9B0] hover:text-green-400"
                      >
                        <Check size={11} />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="block w-full truncate text-left text-xs font-semibold leading-tight text-ink"
                      title={s.title}
                      aria-current={isActive ? 'true' : undefined}
                    >
                      {s.title}
                    </button>
                  )}

                  <div className="flex items-center gap-2 mt-1">
                    <span
                      className="flex items-center gap-0.5 font-mono text-[10px] text-ink-muted"
                    >
                      <Clock size={8} />
                      {formatTimeAgo(s.updatedAt)}
                    </span>
                    <span
                      className="font-mono text-[9px] text-ink-muted"
                    >
                      {s.messages.length} msg{s.messages.length !== 1 ? 's' : ''}
                    </span>
                  </div>
                </div>

                {/* Hover action buttons */}
                {!isEditing && (
                  <div
                    className="flex shrink-0 items-center gap-1 pt-0.5 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={(e) => handleStartRename(s, e)}
                      className="p-1 text-ink-muted hover:text-accent-signal"
                      title="Rename chat"
                    >
                      <Edit2 size={10} />
                    </button>
                    <button
                      onClick={() => deleteSession(s.id)}
                      className="p-1 text-accent-red/80 hover:text-accent-red"
                      title="Delete chat"
                    >
                      <Trash2 size={10} />
                    </button>
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
