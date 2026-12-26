import { useEffect, useRef } from 'react'
import { MessageBubble } from './MessageBubble'
import type { ChatMessage } from '@/types/chat'
import { Bot } from 'lucide-react'

interface ChatPanelProps {
  messages: ChatMessage[]
}

function EmptyState() {
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 px-5 py-8 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-lg border border-accent-signal/20 bg-signal-soft text-accent-signal">
        <Bot size={24} strokeWidth={1.6} />
      </div>
      <div>
        <h2 className="mb-2 font-heading text-2xl font-bold tracking-tight text-ink">
          Ask about your codebase
        </h2>
        <p className="max-w-sm text-sm leading-relaxed text-ink-muted">
          Ask about the project or select code in Explorer to focus your question on a specific block.
        </p>
      </div>
    </div>
  )
}

export function ChatPanel({ messages }: ChatPanelProps) {
  const bottomRef = useRef<HTMLDivElement>(null)

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, messages[messages.length - 1]?.content?.length])

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {messages.length === 0 ? (
        <EmptyState />
      ) : (
        <div className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-6 sm:px-6">
          {messages.map((msg) => (
            <MessageBubble
              key={msg.id}
              message={msg}
            />
          ))}
          <div ref={bottomRef} />
        </div>
      )}
    </div>
  )
}
