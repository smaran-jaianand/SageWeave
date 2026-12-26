import { useState, useRef, useEffect, type KeyboardEvent } from 'react'
import { Mic, MicOff, Send, Square, Code2, Zap } from 'lucide-react'
import { useVoice } from '@/hooks/useVoice'
import type { CodeSelection } from '@/types/chat'

interface ChatInputProps {
  onSend: (text: string, selection?: CodeSelection) => void
  onStop: () => void
  isStreaming: boolean
  interimVoiceText?: string
  activeSelection?: CodeSelection | null
  onClearSelection?: () => void
  disabled?: boolean
  placeholder?: string
}

const QUICK_PROMPTS = [
  { icon: Zap,   label: 'Explain the main entry point' },
  { icon: Code2, label: 'How is authentication handled?' },
  { icon: Zap,   label: 'What are the core data models?' },
  { icon: Code2, label: 'Trace the API request lifecycle' },
]

export function ChatInput({
  onSend,
  onStop,
  isStreaming,
  activeSelection,
  onClearSelection,
  disabled = false,
  placeholder = 'Ask a question about the codebase…',
}: ChatInputProps) {
  const [text, setText] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [showQuick, setShowQuick] = useState(true)

  // Auto-resize textarea
  useEffect(() => {
    const ta = textareaRef.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`
  }, [text])

  const { state: voiceState, interimText, isSupported, startListening } = useVoice({
    onTranscript: (t) => {
      setText((prev) => prev ? `${prev} ${t}` : t)
      textareaRef.current?.focus()
    },
  })

  const handleSend = () => {
    const trimmed = text.trim() || interimText.trim()
    if (!trimmed || isStreaming) return
    onSend(trimmed, activeSelection ?? undefined)
    setText('')
    setShowQuick(false)
  }

  const handleKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
    if (e.key === 'Escape' && isStreaming) {
      onStop()
    }
  }

  const displayValue = voiceState === 'listening' ? interimText : text

  return (
    <div className="shrink-0 border-t border-outline bg-paper-bright px-3 py-3 sm:px-5">
      <div className="mx-auto max-w-4xl">
      {/* Active selection indicator */}
      {activeSelection && (
        <div className="mb-2 flex items-center gap-2 rounded border border-outline bg-paper-dim px-3 py-2">
          <Code2 size={12} strokeWidth={2} className="text-accent-blue flex-shrink-0" />
          <span className="min-w-0 truncate font-mono text-[11px] font-semibold text-accent-blue">
            {activeSelection.file}:{activeSelection.startLine}–{activeSelection.endLine}
          </span>
          <button
            onClick={onClearSelection}
            className="ml-auto shrink-0 text-xs text-ink-muted hover:text-ink"
          >
            ✕ clear
          </button>
        </div>
      )}

      {/* Quick prompts (shown before first message) */}
      {showQuick && (
        <div className="mb-2 flex items-center gap-2 overflow-x-auto py-1">
          {QUICK_PROMPTS.map(({ icon: Icon, label }) => (
            <button
              key={label}
              onClick={() => {
                setText(label)
                setShowQuick(false)
                textareaRef.current?.focus()
              }}
              className="flex items-center gap-1.5 rounded-full border border-outline px-2.5 py-1
                text-xs text-ink-dim hover:text-ink hover:bg-paper-dim
                transition-colors flex-shrink-0 whitespace-nowrap"
            >
              <Icon size={10} strokeWidth={2} />
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Main input row */}
      <div className="flex items-end gap-2 rounded-lg border border-outline bg-paper p-2 shadow-sm focus-within:border-accent-blue">
        {/* Textarea */}
        <div className="relative min-w-0 flex-1">
          <textarea
            ref={textareaRef}
            id="chat-input"
            aria-label="Ask a question about the codebase"
            value={displayValue}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKey}
            placeholder={
              voiceState === 'listening'
                ? 'Listening…'
                : voiceState === 'processing'
                ? 'Processing voice…'
                : placeholder
            }
            disabled={disabled || voiceState === 'processing'}
            rows={1}
            className={`
              block w-full resize-none rounded px-2 py-2 outline-none
              font-body text-[14px] text-ink placeholder:text-ink-muted
              border-0 bg-transparent
              transition-colors
              ${voiceState === 'listening' ? 'bg-accent-yellow/10 placeholder:text-ink' : ''}
            `}
            style={{ minHeight: '36px', maxHeight: '200px' }}
          />
        </div>

        {/* Action buttons */}
        <div className="flex shrink-0 items-end gap-2">
          {/* Voice button */}
          <button
            id="voice-btn"
            onClick={startListening}
            disabled={!isSupported || disabled}
            title={
              !isSupported
                ? 'Voice not supported in this browser'
                : voiceState === 'listening'
                ? 'Stop listening (click or speak again)'
                : 'Push-to-talk (Web Speech API)'
            }
            className={`
              icon-button
              ${voiceState === 'listening'
                ? 'bg-signal-soft text-accent-signal'
                : !isSupported
                ? 'opacity-40 cursor-not-allowed bg-paper'
                : 'bg-paper text-ink-dim hover:bg-paper-dim hover:text-ink'
              }
            `}
          >
            {voiceState === 'listening'
              ? <MicOff size={18} strokeWidth={2} />
              : <Mic size={18} strokeWidth={1.8} />
            }
          </button>

          {/* Send / Stop button */}
          {isStreaming ? (
            <button
              id="stop-btn"
              onClick={onStop}
              title="Stop response (Esc)"
              className="btn btn-danger h-8 justify-center px-2.5 py-0"
            >
              <Square size={16} strokeWidth={2} fill="currentColor" />
            </button>
          ) : (
            <button
              id="send-btn"
              onClick={handleSend}
              disabled={!text.trim() || disabled}
              title="Send message (Enter)"
              className="btn btn-primary h-8 justify-center px-2.5 py-0 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Send size={16} strokeWidth={2} />
            </button>
          )}
        </div>
      </div>

      {/* Footer hint */}
      <div className="mt-2 hidden items-center text-xs text-ink-muted sm:flex">
        <span>
          Enter to send · Shift+Enter for newline · Esc to stop
        </span>
      </div>
      </div>
    </div>
  )
}
