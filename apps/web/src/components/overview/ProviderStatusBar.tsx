import { CheckCircle2, AlertCircle, Loader2 } from 'lucide-react'
import type { ProviderStatus } from '@/types/chat'

function StatusDot({ status }: { status: 'ok' | 'error' | 'checking' | 'disabled' }) {
  if (status === 'ok')       return <CheckCircle2 size={11} strokeWidth={2} className="text-green-600" />
  if (status === 'error')    return <AlertCircle  size={11} strokeWidth={2} className="text-accent-red" />
  if (status === 'checking') return <Loader2      size={11} strokeWidth={2} className="text-accent-yellow animate-spin" />
  return <span className="w-2.5 h-2.5 rounded-full bg-ink-muted/40 flex-shrink-0" />
}

interface ProviderStatusBarProps {
  providers?: ProviderStatus
  settings?: any
  sessionTokens?: { input: number; output: number; cost?: number }
}

export function ProviderStatusBar({
  providers,
  settings,
  sessionTokens,
}: ProviderStatusBarProps) {
  // If settings are passed, compute dynamic LLM status
  const providerName = settings
    ? (settings.primaryProvider === 'auto'
        ? (settings.anthropicKey ? 'Anthropic (Auto)' :
           settings.openaiKey ? 'OpenAI (Auto)' :
           settings.googleKey ? 'Google (Auto)' :
           settings.mistralKey ? 'Mistral (Auto)' :
           settings.groqKey ? 'Groq (Auto)' :
           settings.cohereKey ? 'Cohere (Auto)' :
           settings.azureKey ? 'Azure (Auto)' :
           settings.ollamaModel ? 'Ollama (Auto)' : 'Auto (No Key)')
        : settings.primaryProvider.toUpperCase())
    : (providers?.llm.name ?? 'Anthropic')

  const modelName = settings?.activeModel || settings?.ollamaModel || providers?.llm.model || 'Default Model'
  const hasKey = settings ? (
    settings.anthropicKey || settings.openaiKey || settings.googleKey ||
    settings.mistralKey || settings.groqKey || settings.cohereKey ||
    (settings.azureKey && settings.azureEndpoint) || settings.ollamaModel || settings.customEndpoint
  ) : (providers?.llm.status === 'ok')

  const llmStatus = hasKey ? 'ok' : 'disabled'

  return (
    <div className="flex items-center gap-0 px-4 py-2 border-t-2 border-ink bg-paper-bright divide-x divide-ink/20 overflow-x-auto">
      {/* LLM */}
      <div className="flex items-center gap-1.5 pr-3">
        <StatusDot status={llmStatus} />
        <span className="font-mono text-[10px] text-ink whitespace-nowrap">
          {providerName} · <span className="text-ink-muted">{modelName}</span>
        </span>
      </div>

      {/* Embeddings */}
      <div className="flex items-center gap-1.5 px-3">
        <StatusDot status={providers?.embedding?.status ?? 'ok'} />
        <span className="font-mono text-[10px] text-ink-dim whitespace-nowrap">
          Rank: {providers?.embedding?.name ?? 'Keyword + symbols'}
        </span>
      </div>

      {/* Vector */}
      <div className="flex items-center gap-1.5 px-3">
        <StatusDot status={providers?.vectorStore?.status ?? 'ok'} />
        <span className="font-mono text-[10px] text-ink-dim whitespace-nowrap">
          {providers?.vectorStore?.name ?? 'SQLite FTS5 + graph'}
        </span>
      </div>

      {/* STT */}
      <div className="flex items-center gap-1.5 px-3">
        <StatusDot status={providers?.stt?.status ?? 'ok'} />
        <span className="font-mono text-[10px] text-ink-dim whitespace-nowrap">
          STT: {providers?.stt?.name ?? 'Browser Web Speech'}
        </span>
      </div>

      {/* Spacer */}
      <div className="flex-1" />

      {/* Session tokens */}
      {sessionTokens && (
        <div className="pl-3 font-mono text-[10px] text-ink-muted whitespace-nowrap">
          Session: {sessionTokens.input.toLocaleString()} in · {sessionTokens.output.toLocaleString()} out
          {sessionTokens.cost && ` · $${sessionTokens.cost.toFixed(4)}`}
        </div>
      )}
    </div>
  )
}
