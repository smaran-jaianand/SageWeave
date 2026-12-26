import type { ChatProviderConfig } from '@/services/rag/backendClient'

export type AudienceLevel = 'junior' | 'mid' | 'senior' | 'expert'
export type ProviderId = ChatProviderConfig['id']

export interface StoredChatSettings {
  audienceLevel?: AudienceLevel
  saveHistory?: boolean
  primaryProvider?: 'auto' | ProviderId
  activeModel?: string | null
  anthropicKey?: string
  openaiKey?: string
  googleKey?: string
  mistralKey?: string
  groqKey?: string
  cohereKey?: string
  azureKey?: string
  azureEndpoint?: string
  customEndpoint?: string
  ollamaModel?: string | null
}

const PROVIDER_DEFAULT_MODELS: Record<ProviderId, string> = {
  anthropic: 'claude-sonnet-4-5',
  openai: 'gpt-4o-mini',
  google: 'gemini-2.5-flash',
  mistral: 'mistral-small-latest',
  groq: 'llama-3.3-70b-versatile',
  cohere: 'command-r',
  azure: 'gpt-4o',
  ollama: 'llama3.2',
  custom: 'default-model',
}

const PROVIDER_KEY_FIELDS: Partial<Record<ProviderId, keyof StoredChatSettings>> = {
  anthropic: 'anthropicKey',
  openai: 'openaiKey',
  google: 'googleKey',
  mistral: 'mistralKey',
  groq: 'groqKey',
  cohere: 'cohereKey',
  azure: 'azureKey',
}

export function getChatSettings(): StoredChatSettings {
  try {
    const raw = localStorage.getItem('app-settings')
    return raw ? JSON.parse(raw) as StoredChatSettings : {}
  } catch {
    return {}
  }
}

export function saveAudienceLevel(audienceLevel: AudienceLevel) {
  try {
    localStorage.setItem('app-settings', JSON.stringify({ ...getChatSettings(), audienceLevel }))
  } catch {
    /* settings persistence is optional */
  }
}

export function resolveChatProvider(settings: StoredChatSettings): ChatProviderConfig | null {
  const configured = (id: ProviderId) => {
    if (id === 'ollama') return Boolean(settings.ollamaModel)
    if (id === 'custom') return Boolean(settings.customEndpoint)
    if (id === 'azure') return Boolean(settings.azureKey && settings.azureEndpoint)
    const keyField = PROVIDER_KEY_FIELDS[id]
    return Boolean(keyField && settings[keyField])
  }

  const autoOrder: ProviderId[] = ['anthropic', 'openai', 'google', 'mistral', 'groq', 'cohere', 'azure', 'ollama']
  const requested = settings.primaryProvider ?? 'auto'
  const id = requested === 'auto' ? autoOrder.find(configured) : requested
  if (!id || !configured(id)) return null

  const keyField = PROVIDER_KEY_FIELDS[id]
  const explicitModel = requested === 'auto' ? null : settings.activeModel
  return {
    id,
    model: id === 'ollama' ? settings.ollamaModel : explicitModel || PROVIDER_DEFAULT_MODELS[id],
    apiKey: keyField ? String(settings[keyField] ?? '') : undefined,
    endpoint: id === 'azure'
      ? settings.azureEndpoint
      : id === 'custom'
        ? settings.customEndpoint
        : undefined,
  }
}
