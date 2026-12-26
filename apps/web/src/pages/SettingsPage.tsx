import { useState, useEffect, useCallback } from 'react'
import { AppShell } from '@/components/layout/AppShell'
import { OllamaPanel } from '@/components/overview/OllamaPanel'
import { useProject } from '@/context/ProjectContext'
import { Settings, Cpu, Code2, Keyboard,
  Save, RotateCcw, Check, Eye, EyeOff,
  Zap,
  Minus, Plus,
} from 'lucide-react'
import {  applyApplicationTheme,
  notifySettingsChanged,
  SETTINGS_STORAGE_KEY,
  DEFAULT_EDITOR_PREFERENCES,
  type EditorPreferences,
  type ThemePreference,
} from '@/services/settings/appPreferences'

// ─── Settings schema & localStorage ──────────────────────────────────────────
export interface AppSettings {
  // General
  projectName:    string
  audienceLevel:  'junior' | 'mid' | 'senior' | 'expert'
  theme:          ThemePreference

  // AI / Models
  primaryProvider:  'auto' | 'anthropic' | 'openai' | 'google' | 'mistral' | 'groq' | 'cohere' | 'azure' | 'ollama' | 'custom'
  activeModel:      string | null
  anthropicKey:     string
  openaiKey:        string
  googleKey:        string
  mistralKey:       string
  groqKey:          string
  cohereKey:        string
  azureKey:         string
  azureEndpoint:    string
  customEndpoint:   string
  ollamaModel:       string | null

  // Editor
  fontSize:       number
  tabWidth:       2 | 4
  wordWrap:       boolean
  syntaxTheme:    EditorPreferences['syntaxTheme']
  showLineNums:   boolean
  showMinimap:    boolean

  // Privacy
  saveHistory:  boolean
}

const DEFAULTS: AppSettings = {
  projectName:    '',
  audienceLevel:  'mid',
  theme:          'light',
  primaryProvider: 'auto',
  activeModel:    null,
  anthropicKey:   '',
  openaiKey:      '',
  googleKey:      '',
  mistralKey:     '',
  groqKey:        '',
  cohereKey:      '',
  azureKey:       '',
  azureEndpoint:  '',
  customEndpoint: '',
  ollamaModel:       null,
  fontSize:       13,
  tabWidth:       2,
  wordWrap:       false,
  syntaxTheme:    DEFAULT_EDITOR_PREFERENCES.syntaxTheme,
  showLineNums:   true,
  showMinimap:    false,
  saveHistory:    true,
}

function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
    if (!raw) return DEFAULTS
    const stored = JSON.parse(raw) as Partial<AppSettings> & { activeLocalModel?: string | null }
    // Keep the initial Local LLM implementation's saved selection working.
    return {
      ...DEFAULTS,
      ...stored,
      ollamaModel: stored.ollamaModel ?? stored.activeLocalModel ?? null,
    }
  } catch { return DEFAULTS }
}

function saveSettings(s: AppSettings) {
  localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(s))
  notifySettingsChanged()
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function SectionHeader({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-4 pb-2 pt-6 sm:px-6">
      <h2 className="border-b border-outline pb-3 font-heading text-lg font-bold text-ink">
        {children}
      </h2>
    </div>
  )
}

function SettingRow({
  label, sublabel, children,
}: { label: string; sublabel?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 border-b border-outline/55 px-4 py-3.5 sm:px-6">
      <div className="min-w-[min(100%,160px)] flex-1 pt-0.5">
        <p className="text-sm font-semibold text-ink">{label}</p>
        {sublabel && <p className="mt-1 text-xs leading-snug text-ink-muted">{sublabel}</p>}
      </div>
      <div className="max-w-full">{children}</div>
    </div>
  )
}

function Toggle({
  value, onChange,
}: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      onClick={() => onChange(!value)}
      className={`relative h-[22px] w-10 shrink-0 rounded-full border border-outline transition-colors ${value ? 'bg-accent-signal' : 'bg-paper-dim'}`}
      role="switch"
      aria-checked={value}
    >
      <span
        className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-paper-bright shadow-sm transition-transform ${value ? 'translate-x-[18px]' : ''}`}
      />
    </button>
  )
}

function SegmentedControl<T extends string>({
  options, value, onChange,
}: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex max-w-full flex-wrap gap-0.5 rounded-md border border-outline bg-paper p-0.5">
      {options.map(opt => (
        <button
          key={opt.value}
          onClick={() => onChange(opt.value)}
          aria-pressed={value === opt.value}
          className={`
            flex-1 whitespace-nowrap rounded px-2.5 py-1.5 text-xs font-semibold transition-colors
            ${value === opt.value ? 'bg-signal-soft text-accent-signal shadow-sm' : 'text-ink-muted hover:bg-paper-dim'}
          `}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

function NumberStepper({
  value, min, max, step = 1, onChange,
}: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center rounded border border-outline">
      <button
        onClick={() => onChange(Math.max(min, value - step))}
        aria-label="Decrease value"
        className="w-7 h-7 flex items-center justify-center hover:bg-paper-dim border-r border-ink"
      >
        <Minus size={11} strokeWidth={2.5} />
      </button>
      <span className="w-10 text-center font-mono text-[12px] font-semibold text-ink select-none">
        {value}
      </span>
      <button
        onClick={() => onChange(Math.min(max, value + step))}
        aria-label="Increase value"
        className="w-7 h-7 flex items-center justify-center hover:bg-paper-dim border-l border-ink"
      >
        <Plus size={11} strokeWidth={2.5} />
      </button>
    </div>
  )
}

function KeyInput({
  value, onChange, masked = false,
}: { value: string; onChange: (v: string) => void; masked?: boolean }) {
  const [show, setShow] = useState(false)
  return (
    <div className="flex w-[220px] max-w-full items-center gap-1 rounded border border-outline bg-paper-bright focus-within:border-accent-blue">
      <input
        type={masked && !show ? 'password' : 'text'}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={masked ? 'sk-••••••••••••••••' : 'https://…'}
        className="flex-1 bg-transparent font-mono text-[11px] text-ink px-3 py-1.5 outline-none placeholder:text-ink-muted min-w-0"
        autoComplete="off"
        spellCheck={false}
      />
      {masked && (
        <button
          onClick={() => setShow(s => !s)}
          aria-label={show ? 'Hide key' : 'Show key'}
          className="w-7 h-7 flex items-center justify-center text-ink-muted hover:text-ink flex-shrink-0"
        >
          {show ? <EyeOff size={12} /> : <Eye size={12} />}
        </button>
      )}
      {value && (
        <span className="pr-2 flex-shrink-0">
          <Check size={12} className="text-[#4EC9B0]" />
        </span>
      )}
    </div>
  )
}

// ─── Tab: General ─────────────────────────────────────────────────────────────
function GeneralTab({
  s, set, projectName, onProjectNameChange,
}: {
  s: AppSettings
  set: <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => void
  projectName?: string
  onProjectNameChange: (name: string) => void
}) {
  return (
    <div className="flex flex-col">
      <SectionHeader>Project</SectionHeader>
      <SettingRow label="Project Name" sublabel="Displayed in the sidebar and report headers">
        <input
          type="text"
          value={projectName ?? s.projectName}
          onChange={e => {
            set('projectName', e.target.value)
            onProjectNameChange(e.target.value)
          }}
          className="border-2 border-ink bg-paper-bright font-body text-[13px] text-ink px-3 py-1.5 outline-none focus:border-accent-blue w-[200px]"
        />
      </SettingRow>

      <SectionHeader>Learning</SectionHeader>
      <SettingRow label="Audience Level" sublabel="Adjusts the depth of explanations and assumed knowledge">
        <SegmentedControl
          options={[
            { value: 'junior', label: 'Jr.' },
            { value: 'mid',    label: 'Mid' },
            { value: 'senior', label: 'Sr.' },
            { value: 'expert', label: 'Expert' },
          ]}
          value={s.audienceLevel}
          onChange={v => set('audienceLevel', v)}
        />
      </SettingRow>


      <SectionHeader>Appearance</SectionHeader>
      <SettingRow label="Reading Theme" sublabel="Warm paper by day, low-glare ink by night. Changes use a gentle page-turn transition.">
        <SegmentedControl
          options={[
            { value: 'light',  label: '☀ Paper' },
            { value: 'dark',   label: '☾ Ink' },
            { value: 'system', label: '⬡ System' },
          ]}
          value={s.theme}
          onChange={v => {
            applyApplicationTheme(v, true)
            set('theme', v)
          }}
        />
      </SettingRow>

      <SectionHeader>Privacy</SectionHeader>
      <SettingRow label="Save Chat History" sublabel="Save project chats and their generated answers. With this off, current chats are temporary and previously saved chats stay on disk.">
        <Toggle value={s.saveHistory} onChange={v => set('saveHistory', v)} />
      </SettingRow>
    </div>
  )
}

// ─── Tab: AI / Models ─────────────────────────────────────────────────────────
const PROVIDERS = [
  { id: 'auto',      name: 'Auto (Recommended)', icon: '⚡', color: 'text-accent-yellow', model: 'Auto-detect key' },
  { id: 'anthropic', name: 'Anthropic Claude',   icon: '◆', color: 'text-[#D4613A]', model: 'claude-sonnet-4-5' },
  { id: 'openai',    name: 'OpenAI',             icon: '⬡', color: 'text-[#10A37F]', model: 'gpt-4o' },
  { id: 'google',    name: 'Google Gemini',      icon: '✦', color: 'text-[#4285F4]', model: 'gemini-2.5-pro' },
  { id: 'mistral',   name: 'Mistral AI',         icon: '⊛', color: 'text-[#F54E2C]', model: 'mistral-large' },
  { id: 'groq',      name: 'Groq',               icon: '▲', color: 'text-[#F55036]', model: 'llama-3.3-70b' },
  { id: 'cohere',    name: 'Cohere',             icon: '○', color: 'text-[#39594D]', model: 'command-r-plus' },
  { id: 'azure',     name: 'Azure OpenAI',       icon: '☁', color: 'text-[#0078D4]', model: 'azure-gpt-4o' },
  { id: 'ollama',    name: 'Ollama (Local)',      icon: '⬢', color: 'text-[#4EC9B0]', model: 'local' },
  { id: 'custom',    name: 'Custom Endpoint',     icon: '⟐', color: 'text-ink-muted', model: 'custom' },
] as const

const PROVIDER_MODEL_OPTIONS: Partial<Record<AppSettings['primaryProvider'], string[]>> = {
  anthropic: ['claude-sonnet-4-5', 'claude-haiku-4-5'],
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-5-mini'],
  google: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  mistral: ['mistral-small-latest', 'mistral-large-latest', 'codestral-latest'],
  groq: ['llama-3.3-70b-versatile', 'qwen-qwq-32b'],
  cohere: ['command-r', 'command-r-plus'],
  azure: ['gpt-4o', 'gpt-4o-mini'],
  custom: ['default-model'],
}

function AIModelsTab({ s, set }: { s: AppSettings; set: <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => void }) {
  const modelOptions = PROVIDER_MODEL_OPTIONS[s.primaryProvider] ?? []
  const selectedProvider = PROVIDERS.find(provider => provider.id === s.primaryProvider)

  return (
    <div className="flex flex-col">
      <SectionHeader>Primary Provider</SectionHeader>
      <div className="px-6 py-3 grid grid-cols-2 gap-2">
        {PROVIDERS.map(p => (
          <button
            key={p.id}
            onClick={() => {
              set('primaryProvider', p.id as AppSettings['primaryProvider'])
              if (p.id !== 'auto' && p.id !== 'ollama') set('activeModel', p.model)
              if (p.id === 'ollama' && s.ollamaModel) set('activeModel', s.ollamaModel)
            }}
            className={`
              flex items-start gap-3 p-3 border-2 text-left transition-all
              ${s.primaryProvider === p.id
                ? 'border-ink bg-ink text-paper-bright'
                : 'border-ink/30 hover:border-ink bg-paper-bright'
              }
            `}
          >
            <span className={`text-[20px] leading-none flex-shrink-0 ${s.primaryProvider === p.id ? 'text-accent-yellow' : p.color}`}>
              {p.icon}
            </span>
            <div className="min-w-0">
              <p className={`font-mono text-[11px] font-bold ${s.primaryProvider === p.id ? 'text-paper-bright' : 'text-ink'}`}>
                {p.name}
              </p>
              <p className={`font-mono text-[9px] mt-0.5 ${s.primaryProvider === p.id ? 'text-accent-yellow' : 'text-ink-muted'}`}>
                {p.model}
              </p>
            </div>
          </button>
        ))}
      </div>

      <SectionHeader>Model Selection</SectionHeader>
      {s.primaryProvider === 'auto' ? (
        <SettingRow label="Model Selection" sublabel="Auto mode uses the first configured provider in its priority order.">
          <span className="font-mono text-[10px] text-ink-muted border border-ink/30 px-3 py-1.5">Automatic</span>
        </SettingRow>
      ) : s.primaryProvider === 'ollama' ? (
        <SettingRow label="Active Local Model" sublabel="Choose or pull a model from the Local LLMs tab.">
          <span className="font-mono text-[10px] text-ink-muted border border-ink/30 px-3 py-1.5 max-w-[220px] truncate">
            {s.ollamaModel ?? 'No local model selected'}
          </span>
        </SettingRow>
      ) : (
        <SettingRow label="Model" sublabel={`Model used by ${selectedProvider?.name ?? 'the selected provider'}. You can enter a deployment name not listed here.`}>
          <div className="border-2 border-ink bg-paper-bright w-[220px]">
            <input
              list="provider-model-options"
              value={s.activeModel ?? ''}
              onChange={event => set('activeModel', event.target.value || null)}
              placeholder={selectedProvider?.model ?? 'Model name'}
              className="w-full bg-transparent font-mono text-[11px] text-ink px-3 py-1.5 outline-none placeholder:text-ink-muted"
              spellCheck={false}
            />
            <datalist id="provider-model-options">
              {modelOptions.map(model => <option key={model} value={model} />)}
            </datalist>
          </div>
        </SettingRow>
      )}

      <SectionHeader>API Keys & Endpoints</SectionHeader>
      <SettingRow label="Anthropic API Key" sublabel="Required for Claude models">
        <KeyInput value={s.anthropicKey} onChange={v => set('anthropicKey', v)} masked />
      </SettingRow>
      <SettingRow label="OpenAI API Key" sublabel="Required for GPT models">
        <KeyInput value={s.openaiKey} onChange={v => set('openaiKey', v)} masked />
      </SettingRow>
      <SettingRow label="Google Gemini API Key" sublabel="Required for Gemini models">
        <KeyInput value={s.googleKey} onChange={v => set('googleKey', v)} masked />
      </SettingRow>
      <SettingRow label="Mistral API Key" sublabel="Required for Mistral & Codestral">
        <KeyInput value={s.mistralKey} onChange={v => set('mistralKey', v)} masked />
      </SettingRow>
      <SettingRow label="Groq API Key" sublabel="Required for fast Groq inference">
        <KeyInput value={s.groqKey} onChange={v => set('groqKey', v)} masked />
      </SettingRow>
      <SettingRow label="Cohere API Key" sublabel="Required for Command models">
        <KeyInput value={s.cohereKey} onChange={v => set('cohereKey', v)} masked />
      </SettingRow>
      <SettingRow label="Azure OpenAI Key" sublabel="Required for Azure OpenAI Service">
        <KeyInput value={s.azureKey} onChange={v => set('azureKey', v)} masked />
      </SettingRow>
      <SettingRow label="Azure Endpoint" sublabel="Azure OpenAI Resource endpoint URL">
        <KeyInput value={s.azureEndpoint} onChange={v => set('azureEndpoint', v)} />
      </SettingRow>
      <SettingRow label="Custom Endpoint" sublabel="OpenAI-compatible API base URL">
        <KeyInput value={s.customEndpoint} onChange={v => set('customEndpoint', v)} />
      </SettingRow>

    </div>
  )
}

// ─── Tab: Local LLMs ──────────────────────────────────────────────────────────
function LocalLLMsTab({ s, set }: { s: AppSettings; set: <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => void }) {
  return (
    <div className="flex flex-col flex-1 min-h-0">
      <SectionHeader>Ollama — Local Model Manager</SectionHeader>
      <div className="px-6 pb-3">
        <p className="font-body text-[12px] text-ink-muted leading-snug">
          Models are scored by their suitability for code explanation and learning tasks.
          The active model is used as the local fallback when no cloud provider is configured.
        </p>
      </div>
      <div className="flex-1 overflow-y-auto min-h-0 border-t border-ink/10">
        <OllamaPanel
          activeModel={s.ollamaModel}
          onSelectModel={name => {
            set('ollamaModel', name)
            set('activeModel', name)
          }}
        />
      </div>
    </div>
  )
}

// ─── Tab: Editor ─────────────────────────────────────────────────────────────
const SYNTAX_THEMES = [
  { value: 'workspace', label: 'Match workspace', preview: 'var(--color-paper-bright)' },
  { value: 'vscode-dark',   label: 'VS Code Dark',   preview: '#1E1E1E' },
  { value: 'monokai',       label: 'Monokai',         preview: '#272822' },
  { value: 'github-light',  label: 'GitHub Light',    preview: '#FFFFFF' },
  { value: 'dracula',       label: 'Dracula',         preview: '#282A36' },
] as const

function EditorTab({ s, set }: { s: AppSettings; set: <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => void }) {
  return (
    <div className="flex flex-col">
      <SectionHeader>Text</SectionHeader>
      <SettingRow label="Font Size" sublabel="Code editor and terminal font size (px)">
        <NumberStepper value={s.fontSize} min={10} max={22} step={1} onChange={v => set('fontSize', v)} />
      </SettingRow>
      <SettingRow label="Tab Width" sublabel="Number of spaces per indentation level">
        <SegmentedControl
          options={[{ value: '2', label: '2' }, { value: '4', label: '4' }]}
          value={String(s.tabWidth) as '2' | '4'}
          onChange={v => set('tabWidth', Number(v) as 2 | 4)}
        />
      </SettingRow>
      <SettingRow label="Word Wrap" sublabel="Wrap long lines within the editor viewport">
        <Toggle value={s.wordWrap} onChange={v => set('wordWrap', v)} />
      </SettingRow>

      <SectionHeader>Display</SectionHeader>
      <SettingRow label="Line Numbers" sublabel="Show line numbers in the code editor">
        <Toggle value={s.showLineNums} onChange={v => set('showLineNums', v)} />
      </SettingRow>
      <SettingRow label="Minimap" sublabel="Show a scrollable overview on the right edge of the editor">
        <Toggle value={s.showMinimap} onChange={v => set('showMinimap', v)} />
      </SettingRow>

      <SectionHeader>Syntax Theme</SectionHeader>
      <div className="grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-2 sm:px-6">
        {SYNTAX_THEMES.map(t => (
          <button
            key={t.value}
            onClick={() => set('syntaxTheme', t.value as AppSettings['syntaxTheme'])}
            aria-pressed={s.syntaxTheme === t.value}
            className={`
              flex items-center gap-2.5 rounded-md border px-3 py-2.5 text-left transition-colors
              ${s.syntaxTheme === t.value ? 'border-accent-signal/40 bg-signal-soft' : 'border-outline hover:bg-paper-dim'}
            `}
          >
            <span
              className="w-5 h-5 border border-ink/30 flex-shrink-0"
              style={{ background: t.preview }}
            />
            <span className={`font-mono text-[10px] leading-tight ${s.syntaxTheme === t.value ? 'font-bold text-ink' : 'text-ink-dim'}`}>
              {t.label}
            </span>
            {s.syntaxTheme === t.value && (
              <Check size={10} className="ml-auto text-ink flex-shrink-0" />
            )}
          </button>
        ))}
      </div>
    </div>
  )
}

// ─── Tab: Keybindings ─────────────────────────────────────────────────────────
const SHORTCUTS = [
  { section: 'Editor',   keys: [['Ctrl', 'S'], ['Save file to localStorage']] },
  { section: 'Editor',   keys: [['Ctrl', 'F'], ['Toggle find bar']] },
  { section: 'Editor',   keys: [['Tab'], ['Insert 2 spaces']] },
  { section: 'Editor',   keys: [['Escape'], ['Dismiss selection hint / search']] },
  { section: 'Explain',  keys: [['Select text', '+', 'Click Explain'], ['Trigger AI explanation']] },
  { section: 'Explain',  keys: [['Open in Chat'], ['Send explanation to Overview chat']] },
  { section: 'Nav',      keys: [['Ctrl', '1'], ['Go to Overview']] },
  { section: 'Nav',      keys: [['Ctrl', '2'], ['Go to Explorer']] },
  { section: 'Nav',      keys: [['Ctrl', '3'], ['Go to Graph']] },
  { section: 'Nav',      keys: [['Ctrl', '4'], ['Go to Analyses']] },
  { section: 'Nav',      keys: [['Ctrl', '5'], ['Go to Sensor Data']] },
  { section: 'Nav',      keys: [['Ctrl', '6'], ['Go to Git Tracking']] },
  { section: 'Nav',      keys: [['Ctrl', '7'], ['Go to Project Metrics']] },
  { section: 'Nav',      keys: [['Ctrl', ','], ['Open Settings']] },
  { section: 'Nav',      keys: [['Shift', 'F10'], ['Open workspace actions in the page content']] },
  { section: 'Terminal', keys: [['Ctrl', 'C'], ['Interrupt running process']] },
  { section: 'Terminal', keys: [['Tab'], ['Autocomplete']] },
] as const

function KeybindingsTab() {
  const grouped = SHORTCUTS.reduce<Record<string, typeof SHORTCUTS[number][]>>((acc, s) => {
    (acc[s.section] ??= []).push(s)
    return acc
  }, {})

  return (
    <div className="flex flex-col">
      {Object.entries(grouped).map(([section, items]) => (
        <div key={section}>
          <SectionHeader>{section}</SectionHeader>
          <div className="px-6 pb-3 flex flex-col gap-1">
            {items.map((item, i) => {
              const [keysArr, descArr] = item.keys
              const desc = Array.isArray(descArr) ? descArr[0] : descArr
              return (
                <div key={i} className="flex items-center justify-between py-2 border-b border-ink/10 last:border-0">
                  <span className="font-body text-[12px] text-ink-dim">{desc}</span>
                  <div className="flex items-center gap-1">
                    {(keysArr as readonly string[]).map((k, j) => (
                      k === '+' || k === 'then'
                        ? <span key={j} className="font-mono text-[10px] text-ink-muted">{k}</span>
                        : <kbd key={j} className="font-mono text-[10px] px-1.5 py-0.5 border border-ink/40 bg-paper-dim text-ink">{k}</kbd>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

// ─── Main SettingsPage ────────────────────────────────────────────────────────
type TabId = 'general' | 'ai' | 'local-llms' | 'editor' | 'keybindings'

const TABS: { id: TabId; label: string; icon: React.ReactNode }[] = [
  { id: 'general',     label: 'General',     icon: <Settings size={14} strokeWidth={1.8} /> },
  { id: 'ai',          label: 'AI & Models', icon: <Zap size={14} strokeWidth={1.8} /> },
  { id: 'local-llms',  label: 'Local LLMs',  icon: <Cpu size={14} strokeWidth={1.8} /> },
  { id: 'editor',      label: 'Editor',      icon: <Code2 size={14} strokeWidth={1.8} /> },
  { id: 'keybindings', label: 'Keybindings', icon: <Keyboard size={14} strokeWidth={1.8} /> },
]

export function SettingsPage() {
  const { project, renameProject } = useProject()
  const [settings, setSettings]  = useState<AppSettings>(loadSettings)
  const [activeTab, setActiveTab] = useState<TabId>('general')
  const [saved, setSaved]         = useState(false)
  const [dirty, setDirty]         = useState(false)

  const set = useCallback(<K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    setSettings(prev => ({ ...prev, [key]: val }))
    setDirty(true)
    setSaved(false)
  }, [])

  const handleSave = useCallback(() => {
    saveSettings(settings)
    setDirty(false)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }, [settings])

  const handleReset = useCallback(() => {
    setSettings(DEFAULTS)
    applyApplicationTheme(DEFAULTS.theme, true)
    setDirty(true)
    setSaved(false)
  }, [])

  // The project name belongs to the active workspace; mirror it into the
  // persisted settings so a reopened Settings page always shows the truth.
  useEffect(() => {
    if (!project?.name) return
    setSettings((current) => current.projectName === project.name
      ? current
      : { ...current, projectName: project.name })
  }, [project?.name])

  // Auto-save on tab change
  useEffect(() => {
    if (dirty) saveSettings(settings)
  }, [activeTab, dirty, settings])

  const tabProps = { s: settings, set }

  return (
    <AppShell topbarTitle="Settings">
      <div className="flex h-full flex-col overflow-hidden bg-paper">
        <header className="shrink-0 border-b border-outline bg-paper-bright">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-5 sm:px-6">
            <h1 className="font-heading text-3xl font-bold tracking-tight">Settings</h1>
            <div className="flex items-center gap-2">
              <span className="hidden text-xs text-ink-muted sm:inline" role="status">
                {saved ? 'Saved' : dirty ? 'Unsaved changes' : ''}
              </span>
              <button onClick={handleReset} className="btn btn-outline px-2.5 py-1.5 text-xs">
                <RotateCcw size={13} /> Reset
              </button>
              <button onClick={handleSave} className="btn btn-primary px-2.5 py-1.5 text-xs">
                {saved ? <><Check size={13} /> Saved</> : <><Save size={13} /> Save</>}
              </button>
            </div>
          </div>
          <nav aria-label="Settings sections" className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4 pb-3 sm:px-6">
            {TABS.map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-pressed={activeTab === tab.id}
                className={'flex shrink-0 items-center gap-2 rounded px-3 py-2 text-sm font-semibold transition-colors ' +
                  (activeTab === tab.id ? 'bg-signal-soft text-accent-signal' : 'text-ink-muted hover:bg-paper-dim hover:text-ink')}
              >
                {tab.icon}
                {tab.label}
              </button>
            ))}
          </nav>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
          <div className="mx-auto flex min-h-full max-w-5xl flex-col overflow-hidden rounded-lg border border-outline bg-paper-bright shadow-sm">
            <div className="border-b border-outline px-4 py-4 sm:px-6">
              <h2 className="font-heading text-xl font-bold tracking-tight">{TABS.find(t => t.id === activeTab)?.label}</h2>
            </div>
            {activeTab === 'general' && <GeneralTab {...tabProps} projectName={project?.name} onProjectNameChange={renameProject} />}
            {activeTab === 'ai' && <AIModelsTab {...tabProps} />}
            {activeTab === 'local-llms' && <LocalLLMsTab {...tabProps} />}
            {activeTab === 'editor' && <EditorTab {...tabProps} />}
            {activeTab === 'keybindings' && <KeybindingsTab />}
          </div>
        </div>
      </div>
    </AppShell>
  )
}
