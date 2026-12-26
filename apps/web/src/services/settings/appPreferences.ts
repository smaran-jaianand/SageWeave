export const SETTINGS_STORAGE_KEY = 'app-settings'
export const SETTINGS_CHANGED_EVENT = 'sageweave:settings-changed'

export type ThemePreference = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'paper' | 'ink'

export interface EditorPreferences {
  fontSize: number
  tabWidth: 2 | 4
  wordWrap: boolean
  syntaxTheme: 'workspace' | 'vscode-dark' | 'monokai' | 'github-light' | 'dracula'
  showLineNums: boolean
  showMinimap: boolean
}

export const DEFAULT_EDITOR_PREFERENCES: EditorPreferences = {
  fontSize: 13,
  tabWidth: 2,
  wordWrap: false,
  syntaxTheme: 'workspace',
  showLineNums: true,
  showMinimap: false,
}

type StoredSettings = Partial<EditorPreferences> & { theme?: ThemePreference }

function readSettings(): StoredSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed as StoredSettings : {}
  } catch {
    return {}
  }
}

export function getThemePreference(): ThemePreference {
  const theme = readSettings().theme
  return theme === 'dark' || theme === 'system' ? theme : 'light'
}

export function getEditorPreferences(): EditorPreferences {
  const stored = readSettings()
  return {
    fontSize: typeof stored.fontSize === 'number'
      ? Math.min(22, Math.max(10, stored.fontSize))
      : DEFAULT_EDITOR_PREFERENCES.fontSize,
    tabWidth: stored.tabWidth === 4 ? 4 : 2,
    wordWrap: Boolean(stored.wordWrap),
    syntaxTheme: ['workspace', 'vscode-dark', 'monokai', 'github-light', 'dracula'].includes(stored.syntaxTheme ?? '')
      ? stored.syntaxTheme as EditorPreferences['syntaxTheme']
      : DEFAULT_EDITOR_PREFERENCES.syntaxTheme,
    showLineNums: stored.showLineNums ?? DEFAULT_EDITOR_PREFERENCES.showLineNums,
    showMinimap: stored.showMinimap ?? DEFAULT_EDITOR_PREFERENCES.showMinimap,
  }
}

export function notifySettingsChanged(): void {
  window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT))
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference === 'system') {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'ink' : 'paper'
  }
  return preference === 'dark' ? 'ink' : 'paper'
}

let transitionTimer: number | undefined

/** Apply the warm paper / low-glare ink theme to the whole application. */
export function applyApplicationTheme(preference: ThemePreference, animate = false): void {
  const root = document.documentElement
  const nextTheme = resolveTheme(preference)
  const changed = root.dataset.theme !== nextTheme

  root.dataset.theme = nextTheme
  root.style.colorScheme = nextTheme === 'ink' ? 'dark' : 'light'

  if (!animate || !changed || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return

  root.classList.remove('theme-turn')
  void root.offsetWidth
  root.classList.add('theme-turn')
  window.clearTimeout(transitionTimer)
  transitionTimer = window.setTimeout(() => root.classList.remove('theme-turn'), 520)
}
