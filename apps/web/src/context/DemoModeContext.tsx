import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

const STORAGE_KEY = 'sageweave.demo-mode'

interface DemoModeContextValue {
  enabled: boolean
  setEnabled: (enabled: boolean) => void
  toggle: () => void
}

const DemoModeContext = createContext<DemoModeContextValue | null>(null)

export function DemoModeProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabledState] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'true'
    } catch {
      return false
    }
  })

  const setEnabled = useCallback((next: boolean) => setEnabledState(next), [])
  const toggle = useCallback(() => setEnabledState((current) => !current), [])

  useEffect(() => {
    document.documentElement.dataset.demoMode = enabled ? 'true' : 'false'
    try {
      localStorage.setItem(STORAGE_KEY, String(enabled))
    } catch {
      /* Demo mode remains available for this session when storage is blocked. */
    }
  }, [enabled])

  return <DemoModeContext.Provider value={{ enabled, setEnabled, toggle }}>{children}</DemoModeContext.Provider>
}

export function useDemoMode() {
  const context = useContext(DemoModeContext)
  if (!context) throw new Error('useDemoMode must be used inside DemoModeProvider')
  return context
}
