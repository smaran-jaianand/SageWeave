import { useState, useCallback, useEffect } from 'react'
import { AppShell } from '@/components/layout/AppShell'
import { ChatPanel } from '@/components/chat/ChatPanel'
import { ChatInput } from '@/components/chat/ChatInput'
import { ChatSessionList } from '@/components/overview/ChatSessionList'
import { ProviderStatusBar } from '@/components/overview/ProviderStatusBar'
import { QuickActionsPanel } from '@/components/overview/QuickActionsPanel'
import { useChat } from '@/hooks/useChat'
import { useSession } from '@/context/SessionContext'
import { listOllamaModels } from '@/services/rag/backendClient'
import type { ChatMessage, CodeSelection } from '@/types/chat'
import {  PanelRight, PanelLeft, SlidersHorizontal, Network,
  ChevronRight, ChevronDown, Check, Eye, EyeOff,
  RefreshCw, CheckCircle2,
} from 'lucide-react'

// ─── Settings types (subset of the full AppSettings) ─────────────────────────
type AudienceLevel = 'junior' | 'mid' | 'senior' | 'expert'
type ProviderID = 'auto' | 'anthropic' | 'openai' | 'google' | 'mistral' | 'groq' | 'cohere' | 'azure' | 'ollama' | 'custom'

interface LocalSettings {
  audienceLevel:     AudienceLevel
  primaryProvider:   ProviderID
  activeModel:       string | null
  anthropicKey:      string
  openaiKey:         string
  googleKey:         string
  mistralKey:        string
  groqKey:           string
  cohereKey:         string
  azureKey:          string
  azureEndpoint:     string
  customEndpoint:    string
  ollamaModel:       string | null
}

const SETTINGS_KEY = 'app-settings'
const DEFAULT_SETTINGS: LocalSettings = {
  audienceLevel:   'mid',
  primaryProvider: 'auto',
  activeModel:     null,
  anthropicKey:    '',
  openaiKey:       '',
  googleKey:       '',
  mistralKey:      '',
  groqKey:         '',
  cohereKey:       '',
  azureKey:        '',
  azureEndpoint:   '',
  customEndpoint:  '',
  ollamaModel:     null,
}

function loadLocalSettings(): LocalSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return DEFAULT_SETTINGS
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }
  } catch { return DEFAULT_SETTINGS }
}

function saveLocalSettings(s: LocalSettings) {
  // Merge with whatever else is in app-settings (e.g. from the Settings page)
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    const existing = raw ? JSON.parse(raw) : {}
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...existing, ...s }))
  } catch { /* ignore */ }
}

// ─── Provider catalogue ───────────────────────────────────────────────────────
interface ProviderInfo {
  id:       ProviderID
  name:     string
  icon:     string
  color:    string
  keyField: keyof LocalSettings | null
  keyLabel: string | null
  models:   string[]
  local?:   boolean
  custom?:  boolean
}

const PROVIDERS: ProviderInfo[] = [
  {
    id: 'auto', name: 'Auto (Recommended)', icon: '⚡', color: 'text-accent-yellow',
    keyField: null, keyLabel: null,
    models: [],
  },
  {
    id: 'anthropic', name: 'Anthropic Claude', icon: '◆', color: 'text-[#D4613A]',
    keyField: 'anthropicKey', keyLabel: 'API Key',
    models: ['claude-opus-4-5', 'claude-sonnet-4-5', 'claude-haiku-3-5', 'claude-3-5-haiku-latest'],
  },
  {
    id: 'openai', name: 'OpenAI', icon: '⬡', color: 'text-[#10A37F]',
    keyField: 'openaiKey', keyLabel: 'API Key',
    models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'o1-preview', 'o1-mini'],
  },
  {
    id: 'google', name: 'Google Gemini', icon: '✦', color: 'text-[#4285F4]',
    keyField: 'googleKey', keyLabel: 'API Key',
    models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-1.5-pro', 'gemini-1.5-flash'],
  },
  {
    id: 'mistral', name: 'Mistral AI', icon: '⊛', color: 'text-[#F54E2C]',
    keyField: 'mistralKey', keyLabel: 'API Key',
    models: ['mistral-large-latest', 'mistral-medium-latest', 'codestral-latest', 'mistral-small-latest'],
  },
  {
    id: 'groq', name: 'Groq', icon: '▲', color: 'text-[#F55036]',
    keyField: 'groqKey', keyLabel: 'API Key',
    models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'mixtral-8x7b-32768', 'gemma2-9b-it'],
  },
  {
    id: 'cohere', name: 'Cohere', icon: '○', color: 'text-[#39594D]',
    keyField: 'cohereKey', keyLabel: 'API Key',
    models: ['command-r-plus', 'command-r', 'command-light'],
  },
  {
    id: 'azure', name: 'Azure OpenAI', icon: '☁', color: 'text-[#0078D4]',
    keyField: 'azureKey', keyLabel: 'API Key',
    models: ['gpt-4o', 'gpt-4-turbo', 'gpt-35-turbo'],
  },
  {
    id: 'ollama', name: 'Ollama (Local)', icon: '⬢', color: 'text-[#4EC9B0]',
    keyField: null, keyLabel: null,
    models: [],
    local: true,
  },
  {
    id: 'custom', name: 'Custom Endpoint', icon: '⟐', color: 'text-ink-muted',
    keyField: 'customEndpoint', keyLabel: 'Base URL',
    models: [],
    custom: true,
  },
]

function autoResolve(s: LocalSettings): ProviderID | null {
  if (s.anthropicKey) return 'anthropic'
  if (s.openaiKey)    return 'openai'
  if (s.googleKey)    return 'google'
  if (s.mistralKey)   return 'mistral'
  if (s.groqKey)      return 'groq'
  if (s.cohereKey)    return 'cohere'
  if (s.azureKey)     return 'azure'
  if (s.ollamaModel)  return 'ollama'
  return null
}

// ─── KeyInput ─────────────────────────────────────────────────────────────────
function KeyInput({
  value, onChange, placeholder = 'sk-••••••••••••••••', isUrl = false,
}: { value: string; onChange: (v: string) => void; placeholder?: string; isUrl?: boolean }) {
  const [show, setShow] = useState(false)
  return (
    <div className="flex items-center border border-ink/30 bg-paper-bright">
      <input
        type={!isUrl && !show ? 'password' : 'text'}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        className="flex-1 bg-transparent font-mono text-[10px] text-ink px-2 py-1.5 outline-none placeholder:text-ink-muted min-w-0"
      />
      {value && <CheckCircle2 size={11} className="text-[#4EC9B0] mr-1.5 flex-shrink-0" />}
      {!isUrl && (
        <button
          onClick={() => setShow(s => !s)}
          className="w-6 h-6 flex items-center justify-center text-ink-muted hover:text-ink flex-shrink-0"
        >
          {show ? <EyeOff size={10} /> : <Eye size={10} />}
        </button>
      )}
    </div>
  )
}

// ─── ProvidersTab ─────────────────────────────────────────────────────────────
function ProvidersTab({
  settings, onChange,
}: { settings: LocalSettings; onChange: (patch: Partial<LocalSettings>) => void }) {
  const [expanded, setExpanded] = useState<ProviderID | null>(null)
  const [ollamaModels, setOllamaModels] = useState<string[]>([])
  const [ollamaStatus, setOllamaStatus] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle')

  const resolvedProvider = settings.primaryProvider === 'auto'
    ? autoResolve(settings)
    : settings.primaryProvider

  // Fetch Ollama models when expanded
  useEffect(() => {
    if (expanded !== 'ollama') return
    setOllamaStatus('loading')
    listOllamaModels()
      .then(models => { setOllamaModels(models); setOllamaStatus('ok') })
      .catch(() => { setOllamaStatus('error'); setOllamaModels([]) })
  }, [expanded])

  return (
    <div className="flex flex-col overflow-y-auto flex-1">
      {/* Active indicator */}
      <div className="px-4 py-2.5 border-b border-ink/10 bg-paper-dim flex-shrink-0">
        <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-0.5">Active Provider</p>
        <p className="font-mono text-[12px] font-bold text-ink">
          {settings.primaryProvider === 'auto'
            ? `Auto → ${PROVIDERS.find(p => p.id === resolvedProvider)?.name ?? 'No configured provider'}`
            : PROVIDERS.find(p => p.id === settings.primaryProvider)?.name}
        </p>
        {settings.activeModel && (
          <p className="font-mono text-[10px] text-ink-muted mt-0.5 truncate">
            Model: {settings.activeModel}
          </p>
        )}
      </div>

      {/* Provider tree */}
      <div className="flex flex-col divide-y divide-ink/10">
        {PROVIDERS.map(provider => {
          const isExpanded = expanded === provider.id
          const isActive   = settings.primaryProvider === provider.id
          const keyField   = provider.keyField as keyof LocalSettings | null
          const keyVal     = keyField ? (settings[keyField] as string) : ''
          const hasKey     = !!keyVal
          const isResolved = provider.id !== 'auto' && resolvedProvider === provider.id

          return (
            <div key={provider.id} className="flex flex-col">
              {/* Provider header row */}
              <button
                onClick={() => setExpanded(isExpanded ? null : provider.id)}
                className={`flex items-center gap-2.5 px-3 py-2.5 text-left transition-colors w-full
                  ${isActive ? 'bg-ink/5' : 'hover:bg-paper-dim'}`}
              >
                {/* Expand arrow */}
                {isExpanded
                  ? <ChevronDown size={11} strokeWidth={2} className="text-ink-muted flex-shrink-0" />
                  : <ChevronRight size={11} strokeWidth={2} className="text-ink-muted flex-shrink-0" />
                }
                {/* Provider icon */}
                <span className={`text-[14px] leading-none flex-shrink-0 ${provider.color}`}>
                  {provider.icon}
                </span>
                {/* Name */}
                <span className={`font-mono text-[11px] font-semibold flex-1 min-w-0 truncate
                  ${isActive ? 'text-ink' : 'text-ink-dim'}`}>
                  {provider.name}
                </span>
                {/* Status badges */}
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  {provider.id === 'auto' && (
                    <span className="font-mono text-[8px] bg-accent-yellow text-ink px-1.5 py-0.5 font-bold">AUTO</span>
                  )}
                  {isActive && provider.id !== 'auto' && (
                    <span className="font-mono text-[8px] bg-ink text-paper-bright px-1.5 py-0.5 font-bold">ACTIVE</span>
                  )}
                  {isResolved && settings.primaryProvider === 'auto' && (
                    <span className="font-mono text-[8px] border border-accent-yellow text-accent-yellow px-1 py-0.5">→</span>
                  )}
                  {hasKey && !provider.local && (
                    <CheckCircle2 size={10} className="text-[#4EC9B0]" />
                  )}
                </div>
              </button>

              {/* Expanded content */}
              {isExpanded && (
                <div className="bg-paper-dim border-t border-ink/10 animate-fadein">
                  <div className="px-3 py-3 flex flex-col gap-3">

                    {/* Set as active button */}
                    {provider.id !== 'auto' && (
                      <button
                        onClick={() => onChange({
                          primaryProvider: provider.id,
                          activeModel: provider.local
                            ? settings.ollamaModel
                            : provider.models[0] ?? (provider.custom ? 'default-model' : null),
                        })}
                        disabled={isActive}
                        className={`w-full font-mono text-[10px] py-1.5 border-2 transition-colors
                          ${isActive
                            ? 'border-ink bg-ink text-paper-bright cursor-default'
                            : 'border-ink/40 text-ink hover:border-ink hover:bg-ink hover:text-paper-bright'
                          }`}
                      >
                        {isActive ? <><Check size={10} className="inline mr-1" />Active</> : 'Set as active provider'}
                      </button>
                    )}

                    {provider.id === 'auto' && (
                      <div className="flex flex-col gap-1.5">
                        <button
                          onClick={() => onChange({ primaryProvider: 'auto' })}
                          disabled={settings.primaryProvider === 'auto'}
                          className={`w-full font-mono text-[10px] py-1.5 border-2 transition-colors
                            ${settings.primaryProvider === 'auto'
                              ? 'border-ink bg-ink text-paper-bright cursor-default'
                              : 'border-ink/40 text-ink hover:border-ink hover:bg-ink hover:text-paper-bright'
                            }`}
                        >
                          {settings.primaryProvider === 'auto' ? <><Check size={10} className="inline mr-1" />Auto active</> : 'Enable Auto mode'}
                        </button>
                        <p className="font-body text-[10px] text-ink-muted leading-snug">
                          Picks the first provider with a configured key: Anthropic → OpenAI → Google → Mistral → Groq → Cohere → Azure → Ollama.
                        </p>
                        <div className="border border-ink/10 bg-paper px-2 py-1.5">
                          <p className="font-mono text-[9px] text-ink-muted uppercase tracking-widest mb-0.5">Currently resolves to</p>
                          <p className="font-mono text-[11px] font-semibold text-ink">
                            {PROVIDERS.find(p => p.id === autoResolve(settings))?.name ?? '—'}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* API Key input */}
                    {keyField && !provider.local && (
                      <div>
                        <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-1">
                          {provider.keyLabel}
                        </p>
                        <KeyInput
                          value={keyVal}
                          onChange={v => onChange({ [keyField]: v } as Partial<LocalSettings>)}
                          isUrl={provider.id === 'custom'}
                          placeholder={provider.id === 'custom' ? 'https://api.example.com/v1' : 'sk-••••••••••••••••'}
                        />
                        {provider.id === 'azure' && (
                          <div className="mt-2">
                            <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-1">Endpoint URL</p>
                            <KeyInput
                              value={settings.azureEndpoint}
                              onChange={v => onChange({ azureEndpoint: v })}
                              isUrl
                              placeholder="https://xxx.openai.azure.com"
                            />
                          </div>
                        )}
                        {provider.custom && (
                          <div className="mt-2">
                            <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-1">Model name</p>
                            <KeyInput
                              value={settings.activeModel ?? ''}
                              onChange={v => onChange({ activeModel: v })}
                              isUrl
                              placeholder="your-model-name"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {/* Ollama: show live model list */}
                    {provider.local && (
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted">Local models</p>
                          {ollamaStatus === 'loading' && <RefreshCw size={10} className="animate-spin text-ink-muted" />}
                        </div>
                        {ollamaStatus === 'error' && (
                          <p className="font-body text-[10px] text-accent-red">Ollama not running at localhost:11434</p>
                        )}
                        {ollamaStatus === 'ok' && ollamaModels.length === 0 && (
                          <p className="font-body text-[10px] text-ink-muted">No models installed. Run <code className="font-mono bg-paper-dim px-1">ollama pull &lt;model&gt;</code></p>
                        )}
                        <div className="flex flex-col gap-1 mt-1">
                          {ollamaModels.map(m => (
                            <button
                              key={m}
                              onClick={() => {
                                onChange({ ollamaModel: m, primaryProvider: 'ollama', activeModel: m })
                              }}
                              className={`flex items-center justify-between px-2 py-1.5 border text-left transition-colors
                                ${settings.ollamaModel === m
                                  ? 'border-[#4EC9B0] bg-[#4EC9B0]/10 text-ink'
                                  : 'border-ink/20 hover:border-ink/50 text-ink-dim'
                                }`}
                            >
                              <span className="font-mono text-[10px] truncate">{m}</span>
                              {settings.ollamaModel === m && <Check size={10} className="text-[#4EC9B0] flex-shrink-0" />}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Cloud model list */}
                    {provider.models.length > 0 && (
                      <div>
                        <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-1.5">Models</p>
                        <div className="flex flex-col gap-1">
                          {provider.models.map(m => (
                            <button
                              key={m}
                              onClick={() => onChange({ activeModel: m, primaryProvider: provider.id })}
                              className={`flex items-center justify-between px-2 py-1.5 border text-left transition-colors
                                ${settings.activeModel === m && settings.primaryProvider === provider.id
                                  ? 'border-ink bg-ink text-paper-bright'
                                  : 'border-ink/20 hover:border-ink/50 text-ink-dim'
                                }`}
                            >
                              <span className="font-mono text-[10px] truncate">{m}</span>
                              {settings.activeModel === m && settings.primaryProvider === provider.id && (
                                <Check size={10} className="text-accent-yellow flex-shrink-0" />
                              )}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── SettingsTab (audience + model summary) ───────────────────────────────────
const AUDIENCE_LEVELS: { id: AudienceLevel; label: string; desc: string }[] = [
  { id: 'junior', label: 'Junior',  desc: 'Step-by-step, no assumed knowledge' },
  { id: 'mid',    label: 'Mid',     desc: 'Balanced depth, common patterns' },
  { id: 'senior', label: 'Senior',  desc: 'Concise, architectural focus' },
  { id: 'expert', label: 'Expert',  desc: 'Dense, assume full stack knowledge' },
]

function SettingsTab({
  settings, onChange,
}: { settings: LocalSettings; onChange: (patch: Partial<LocalSettings>) => void }) {
  const resolvedProvider = settings.primaryProvider === 'auto'
    ? autoResolve(settings)
    : settings.primaryProvider
  const providerInfo = PROVIDERS.find(p => p.id === resolvedProvider)

  return (
    <div className="flex flex-col overflow-y-auto">
      {/* Audience */}
      <div className="px-4 py-4 border-b border-ink/20">
        <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-3">Audience Level</p>
        <div className="flex flex-col gap-1">
          {AUDIENCE_LEVELS.map(({ id, label, desc }) => {
            const active = settings.audienceLevel === id
            return (
              <button
                key={id}
                onClick={() => onChange({ audienceLevel: id })}
                className={`flex items-start gap-2.5 px-3 py-2 text-left border-2 transition-colors
                  ${active ? 'border-ink bg-ink text-paper-bright' : 'border-ink/20 text-ink-dim hover:border-ink hover:bg-paper-dim'}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0
                  ${active ? 'bg-accent-yellow' : 'border border-ink/40'}`}
                />
                <div className="min-w-0">
                  <p className={`font-mono text-[11px] font-semibold ${active ? 'text-paper-bright' : 'text-ink'}`}>{label}</p>
                  <p className={`font-body text-[10px] mt-0.5 leading-tight ${active ? 'text-paper-bright/60' : 'text-ink-muted'}`}>{desc}</p>
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* Current AI model */}
      <div className="px-4 py-4 border-b border-ink/20">
        <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-2">Active AI Model</p>
        <div className="border-2 border-ink bg-paper-bright px-3 py-2.5">
          <div className="flex items-start gap-2">
            <span className={`text-[14px] leading-none ${providerInfo?.color ?? 'text-ink-muted'}`}>
              {providerInfo?.icon ?? '?'}
            </span>
            <div className="min-w-0">
              <p className="font-mono text-[11px] font-semibold text-ink">
                {settings.activeModel ?? (
                  providerInfo?.models[1] ?? providerInfo?.models[0] ?? 'Not selected'
                )}
              </p>
              <p className="font-mono text-[9px] text-ink-muted mt-0.5">
                {settings.primaryProvider === 'auto'
                  ? `Auto → ${providerInfo?.name ?? 'No configured provider'}`
                  : providerInfo?.name}
              </p>
            </div>
            {(settings.anthropicKey || settings.openaiKey || settings.googleKey ||
              settings.mistralKey || settings.groqKey || settings.cohereKey ||
              (settings.azureKey && settings.azureEndpoint) || settings.ollamaModel || settings.customEndpoint) ? (
              <span className="ml-auto font-mono text-[8px] bg-[#4EC9B0] text-[#1E1E1E] px-1.5 py-0.5 font-bold flex-shrink-0">READY</span>
            ) : (
              <span className="ml-auto font-mono text-[8px] border border-accent-yellow text-accent-yellow px-1.5 py-0.5 flex-shrink-0">NO KEY</span>
            )}
          </div>
        </div>
        <p className="font-body text-[10px] text-ink-muted mt-2 leading-snug">
          Configure API keys in the <strong>Providers</strong> tab.
        </p>
      </div>

      {/* Voice */}
      <div className="px-4 py-4 border-b border-ink/20">
        <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-2">Voice</p>
        <div className="flex flex-col gap-1.5">
          {[
            { label: 'STT', value: 'Browser Web Speech', ok: true  },
            { label: 'TTS', value: 'Browser Synthesis',  ok: false },
          ].map(({ label, value, ok }) => (
            <div key={label} className="flex items-center justify-between">
              <span className="font-mono text-[11px] text-ink">{label}</span>
              <span className={`font-mono text-[10px] border px-1.5 py-0.5 ${ok ? 'border-ink/30 text-ink-dim' : 'border-ink/10 text-ink-muted opacity-40'}`}>
                {ok ? value : 'Disabled'}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Privacy */}
      <div className="px-4 py-4">
        <p className="font-mono text-[9px] uppercase tracking-widest text-ink-muted mb-2">Privacy</p>
        <div className="flex flex-col gap-1.5">
          {[
            { label: 'Source index', value: 'Local ✓',  warn: false },
            { label: 'Retrieval',   value: 'FTS5 + graph ✓', warn: false },
            { label: 'Storage',     value: 'SQLite local ✓', warn: false },
            { label: 'LLM',
              value: providerInfo?.local
                ? 'Local ✓'
                : `${providerInfo?.name ?? 'Cloud'} ⚠`,
              warn: !providerInfo?.local,
            },
          ].map(({ label, value, warn }) => (
            <div key={label} className="flex items-center justify-between">
              <span className="font-mono text-[10px] text-ink-dim">{label}</span>
              <span className={`font-mono text-[10px] font-semibold ${warn ? 'text-accent-red' : 'text-[#4EC9B0]'}`}>{value}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

// ─── OverviewPage ─────────────────────────────────────────────────────────────
export function OverviewPage() {
  const { messages, isStreaming, sendMessage, stopStreaming } = useChat()
  const { createSession, updateSessionMessages } = useSession()
  const [activeSelection, setActiveSelection] = useState<CodeSelection | null>(null)
  const [rightPanelOpen, setRightPanelOpen] = useState(() => window.matchMedia('(min-width: 1280px)').matches)
  const [sessionPanelOpen, setSessionPanelOpen] = useState(false)
  const [activeRightTab, setActiveRightTab] = useState<'actions' | 'settings' | 'providers'>('actions')

  // Real persisted settings
  const [settings, setSettings] = useState<LocalSettings>(loadLocalSettings)

  useEffect(() => {
    const prefillRaw = localStorage.getItem('explain-prefill')
    if (prefillRaw) {
      localStorage.removeItem('explain-prefill')
      try {
        const prefill = JSON.parse(prefillRaw) as {
          userPrompt?: string; aiResponse?: string; file?: string; startLine?: number; endLine?: number; timestamp?: string
        }
        if (prefill.userPrompt && prefill.aiResponse) {
          const session = createSession(prefill.userPrompt.slice(0, 42))
          const timestamp = prefill.timestamp ? new Date(prefill.timestamp) : new Date()
          const selection = prefill.file ? {
            file: prefill.file,
            startLine: prefill.startLine ?? 1,
            endLine: prefill.endLine ?? prefill.startLine ?? 1,
            text: '',
          } : undefined
          const imported: ChatMessage[] = [
            { id: `import-user-${Date.now()}`, role: 'user', content: prefill.userPrompt, status: 'complete', timestamp, selection },
            {
              id: `import-assistant-${Date.now()}`, role: 'assistant', content: prefill.aiResponse,
              status: 'complete', timestamp, model: 'history · stored generation',
              citations: selection ? [{ file: selection.file, startLine: selection.startLine, endLine: selection.endLine }] : [],
            },
          ]
          updateSessionMessages(session.id, () => imported)
        }
      } catch { /* ignore malformed hand-off */ }
    }

    const rerun = localStorage.getItem('chat-rerun')
    if (rerun) {
      localStorage.removeItem('chat-rerun')
      void sendMessage(rerun)
    }
  }, [createSession, sendMessage, updateSessionMessages])

  const patchSettings = useCallback((patch: Partial<LocalSettings>) => {
    setSettings(prev => {
      const next = { ...prev, ...patch }
      saveLocalSettings(next)
      return next
    })
  }, [])

  const handleSend = useCallback(
    (text: string, sel?: CodeSelection) => {
      sendMessage(text, sel ?? activeSelection ?? undefined)
    },
    [sendMessage, activeSelection]
  )

  const handleQuickAction = useCallback(
    (action: { label: string; command?: string }) => {
      const text = action.command
        ? action.command.replace(/<\w+>/, '').trim() || action.label
        : action.label
      sendMessage(text)
    },
    [sendMessage]
  )

  const handleRecentQuery = useCallback(
    (q: string) => sendMessage(q),
    [sendMessage]
  )

  // Tab definitions
  const RIGHT_TABS = [
    { id: 'actions'   as const, icon: <PanelRight size={11} strokeWidth={2} />,       label: 'Actions'   },
    { id: 'settings'  as const, icon: <SlidersHorizontal size={11} strokeWidth={2} />, label: 'Settings'  },
    { id: 'providers' as const, icon: <Network size={11} strokeWidth={2} />,           label: 'Providers' },
  ]

  const hasAnyKey = !!(settings.anthropicKey || settings.openaiKey || settings.googleKey ||
    settings.mistralKey || settings.groqKey || settings.cohereKey ||
    (settings.azureKey && settings.azureEndpoint) || settings.ollamaModel || settings.customEndpoint)

  return (
    <AppShell topbarTitle="Overview">
      <div className="relative flex h-full overflow-hidden bg-paper-bright">

        {/* ── Left sidebar: Chat History ──────────────────────────────── */}
        <div id="chat-history-panel" className={`${sessionPanelOpen ? 'absolute inset-y-14 left-0 z-20 flex shadow-lg lg:shadow-none' : 'hidden'} w-[216px] shrink-0 flex-col overflow-hidden border-r border-outline bg-paper lg:static lg:flex`}>
          <ChatSessionList />
        </div>

        {/* ── Center: Chat area ────────────────────────────────────────── */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          {/* Chat header */}
          <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-outline bg-paper-bright px-3 sm:px-5">
            <div className="flex min-w-0 items-center gap-2 sm:gap-3">
              <button
                type="button"
                className="rounded border border-outline px-2 py-1 text-xs font-semibold hover:bg-paper-dim lg:hidden"
                aria-controls="chat-history-panel"
                aria-expanded={sessionPanelOpen}
                onClick={() => { setSessionPanelOpen(open => !open); setRightPanelOpen(false) }}
              >
                Chats
              </button>
              <h1 className="font-heading text-xl font-bold tracking-tight">Chat</h1>
              {isStreaming && (
                <div className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-accent-signal" />
                  <span className="truncate text-xs text-ink-muted">Retrieving &amp; answering…</span>
                </div>
              )}
              {messages.length > 0 && !isStreaming && (
                <span className="font-mono text-[10px] text-ink-muted">
                  {messages.filter(m => m.role === 'user').length} question{messages.filter(m => m.role === 'user').length !== 1 ? 's' : ''}
                </span>
              )}
            </div>
            <button
              id="toggle-right-panel"
              onClick={() => { setRightPanelOpen(v => !v); setSessionPanelOpen(false) }}
              className="icon-button"
              aria-label={rightPanelOpen ? 'Hide workspace inspector' : 'Show workspace inspector'}
              aria-expanded={rightPanelOpen}
              aria-controls="chat-workspace-inspector"
              title={rightPanelOpen ? 'Hide sidebar' : 'Show sidebar'}
            >
              {rightPanelOpen
                ? <PanelRight size={14} strokeWidth={1.8} className="text-ink-dim" />
                : <PanelLeft  size={14} strokeWidth={1.8} className="text-ink-dim" />
              }
            </button>
          </div>

          <ChatPanel messages={messages} />

          <ChatInput
            onSend={handleSend}
            onStop={stopStreaming}
            isStreaming={isStreaming}
            activeSelection={activeSelection}
            onClearSelection={() => setActiveSelection(null)}
          />

          {/* Provider status bar — reads from real settings */}
          <ProviderStatusBar settings={settings} />
        </div>

        {/* ── Right panel ─────────────────────────────────────────────── */}
        {rightPanelOpen && (
          <aside id="chat-workspace-inspector" aria-label="Workspace inspector" className="absolute inset-y-14 right-0 z-20 flex w-[min(280px,100%)] shrink-0 flex-col overflow-hidden border-l border-outline bg-paper shadow-lg xl:static xl:shadow-none">
            {/* Tab bar */}
            <div className="flex shrink-0 gap-1 border-b border-outline bg-paper-bright p-2">
              {RIGHT_TABS.map(({ id, icon, label }) => (
                <button
                  key={id}
                  onClick={() => setActiveRightTab(id)}
                  className={`
                    flex flex-1 items-center justify-center gap-1 rounded px-1 py-2 text-xs font-semibold transition-colors
                    ${activeRightTab === id
                      ? 'bg-signal-soft text-accent-signal'
                      : 'text-ink-muted hover:bg-paper-dim'
                    }
                  `}
                >
                  {icon} {label}
                  {id === 'providers' && hasAnyKey && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#4EC9B0] flex-shrink-0" />
                  )}
                </button>
              ))}
            </div>

            {activeRightTab === 'actions' && (
              <QuickActionsPanel
                onAction={handleQuickAction}
                onRecentQuery={handleRecentQuery}
              />
            )}

            {activeRightTab === 'settings' && (
              <SettingsTab settings={settings} onChange={patchSettings} />
            )}

            {activeRightTab === 'providers' && (
              <ProvidersTab settings={settings} onChange={patchSettings} />
            )}
          </aside>
        )}
      </div>
    </AppShell>
  )
}
