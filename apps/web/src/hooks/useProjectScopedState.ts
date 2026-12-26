import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { useProject } from '@/context/ProjectContext'

type InitialValue<T> = T | (() => T)

function resolveInitial<T>(initialValue: InitialValue<T>): T {
  return typeof initialValue === 'function'
    ? (initialValue as () => T)()
    : initialValue
}

function readState<T>(key: string, initialValue: InitialValue<T>): T {
  try {
    const stored = localStorage.getItem(key)
    return stored === null ? resolveInitial(initialValue) : JSON.parse(stored) as T
  } catch {
    return resolveInitial(initialValue)
  }
}

/**
 * Persists UI state by active project and feature namespace. State from one
 * project cannot be restored into another project after navigation or reload.
 */
export function useProjectScopedState<T>(
  namespace: string,
  initialValue: InitialValue<T>,
): [T, Dispatch<SetStateAction<T>>] {
  const { project } = useProject()
  const identity = project?.path ?? `${project?.type ?? 'none'}:${project?.name ?? 'none'}`
  const storageKey = `sageweave.workspace.${namespace}.${encodeURIComponent(identity)}`
  const [value, setValue] = useState<T>(() => readState(storageKey, initialValue))
  const [loadedKey, setLoadedKey] = useState(storageKey)

  useEffect(() => {
    setValue(readState(storageKey, initialValue))
    setLoadedKey(storageKey)
  }, [storageKey])

  useEffect(() => {
    if (loadedKey !== storageKey) return
    try {
      localStorage.setItem(storageKey, JSON.stringify(value))
    } catch {
      /* Workspace persistence is optional when browser storage is unavailable. */
    }
  }, [loadedKey, storageKey, value])

  return [value, setValue]
}
