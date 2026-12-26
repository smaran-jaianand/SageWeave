import { useEffect, useState } from 'react'
import {
  getEditorPreferences,
  SETTINGS_CHANGED_EVENT,
  type EditorPreferences,
} from '@/services/settings/appPreferences'

/** Keeps editor surfaces in sync with changes saved from Settings. */
export function useEditorPreferences(): EditorPreferences {
  const [preferences, setPreferences] = useState<EditorPreferences>(getEditorPreferences)

  useEffect(() => {
    const refresh = () => setPreferences(getEditorPreferences())
    window.addEventListener(SETTINGS_CHANGED_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(SETTINGS_CHANGED_EVENT, refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])

  return preferences
}
