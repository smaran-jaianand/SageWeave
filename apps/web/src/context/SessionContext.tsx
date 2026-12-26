import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  type ReactNode,
} from 'react'
import type { ChatMessage } from '@/types/chat'
import { useProject } from './ProjectContext'
import { getChatSettings } from '@/services/chat/providerSettings'
import { SETTINGS_CHANGED_EVENT } from '@/services/settings/appPreferences'

export interface ChatSession {
  id: string
  projectName: string
  title: string
  createdAt: string
  updatedAt: string
  messages: ChatMessage[]
}

interface SessionContextValue {
  sessions: ChatSession[]
  activeSession: ChatSession | null
  activeSessionId: string | null
  createSession: (initialTitle?: string) => ChatSession
  selectSession: (sessionId: string) => void
  deleteSession: (sessionId: string) => void
  renameSession: (sessionId: string, newTitle: string) => void
  updateSessionMessages: (sessionId: string, updater: (prev: ChatMessage[]) => ChatMessage[]) => void
  clearAllSessions: () => void
}

const SessionContext = createContext<SessionContextValue | null>(null)

const mkSessionId = () => `sess-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`

function loadSessions(storageKey: string): ChatSession[] {
  try {
    const stored = localStorage.getItem(storageKey)
    const parsed = stored ? JSON.parse(stored) as ChatSession[] : []
    return parsed.map(session => ({
      ...session,
      messages: (session.messages ?? []).map(message => ({ ...message, timestamp: new Date(message.timestamp) })),
    }))
  } catch {
    return []
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const { project } = useProject()
  const projectName = project?.name || 'default'
  const storageKey = `sageweave_sessions_${projectName}`

  const [saveHistory, setSaveHistory] = useState(() => getChatSettings().saveHistory !== false)
  const modeKey = storageKey + (saveHistory ? ':saved' : ':temporary')
  const [loadedKey, setLoadedKey] = useState(modeKey)
  const [sessions, setSessions] = useState<ChatSession[]>(() => saveHistory ? loadSessions(storageKey) : [])
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() => sessions[0]?.id ?? null)

  useEffect(() => {
    const refresh = () => setSaveHistory(getChatSettings().saveHistory !== false)
    window.addEventListener(SETTINGS_CHANGED_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener(SETTINGS_CHANGED_EVENT, refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])

  useEffect(() => {
    if (loadedKey === modeKey) return
    const next = saveHistory ? loadSessions(storageKey) : []
    setSessions(next)
    setActiveSessionId(next[0]?.id ?? null)
    setLoadedKey(modeKey)
  }, [loadedKey, modeKey, saveHistory, storageKey])

  useEffect(() => {
    if (!saveHistory || loadedKey !== modeKey) return
    try {
      localStorage.setItem(storageKey, JSON.stringify(sessions))
    } catch {
      /* local history is optional */
    }
  }, [sessions, modeKey, loadedKey, storageKey, saveHistory])

  const createSession = useCallback(
    (initialTitle = 'New Conversation') => {
      const now = new Date().toISOString()
      const newSession: ChatSession = {
        id: mkSessionId(),
        projectName,
        title: initialTitle,
        createdAt: now,
        updatedAt: now,
        messages: [],
      }

      setSessions((prev) => [newSession, ...prev])
      setActiveSessionId(newSession.id)
      return newSession
    },
    [projectName]
  )

  const selectSession = useCallback((sessionId: string) => {
    setActiveSessionId(sessionId)
  }, [])

  const deleteSession = useCallback(
    (sessionId: string) => {
      setSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== sessionId)
        if (activeSessionId === sessionId) {
          setActiveSessionId(remaining[0]?.id || null)
        }
        return remaining
      })
    },
    [activeSessionId]
  )

  const renameSession = useCallback((sessionId: string, newTitle: string) => {
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? { ...s, title: newTitle.trim() || 'Untitled Chat', updatedAt: new Date().toISOString() }
          : s
      )
    )
  }, [])

  const updateSessionMessages = useCallback(
    (sessionId: string, updater: (prev: ChatMessage[]) => ChatMessage[]) => {
      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== sessionId) return s
          const updatedMessages = updater(s.messages)
          // Auto-update title if it's the first message and currently default
          let title = s.title
          if (
            (s.title === 'New Conversation' || s.title === 'Untitled Chat') &&
            updatedMessages.length > 0 &&
            updatedMessages[0].role === 'user'
          ) {
            const firstText = updatedMessages[0].content
            title = firstText.length > 32 ? firstText.substring(0, 30) + '…' : firstText
          }

          return {
            ...s,
            title,
            messages: updatedMessages,
            updatedAt: new Date().toISOString(),
          }
        })
      )
    },
    []
  )

  const clearAllSessions = useCallback(() => {
    setSessions([])
    setActiveSessionId(null)
    try {
      localStorage.removeItem(storageKey)
    } catch {
      /* ignore */
    }
  }, [storageKey])

  const activeSession = sessions.find((s) => s.id === activeSessionId) || null

  return (
    <SessionContext.Provider
      value={{
        sessions,
        activeSession,
        activeSessionId,
        createSession,
        selectSession,
        deleteSession,
        renameSession,
        updateSessionMessages,
        clearAllSessions,
      }}
    >
      {children}
    </SessionContext.Provider>
  )
}

export function useSession() {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession must be used inside <SessionProvider>')
  return ctx
}
