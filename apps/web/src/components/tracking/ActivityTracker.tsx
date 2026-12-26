import { useEffect, useRef } from 'react'
import { useProject } from '@/context/ProjectContext'
import { recordBackendHistory } from '@/services/rag/backendClient'

const AFK_THRESHOLD_MS = 5 * 60 * 1000

function formatDuration(durationMs: number) {
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return minutes ? `${minutes}m ${seconds}s` : `${seconds}s`
}

/** Records completed AFK intervals as tracking-log wall time. */
export function ActivityTracker() {
  const { project } = useProject()
  const lastActivityRef = useRef(Date.now())
  const idleStartedRef = useRef<number | null>(null)
  const timerRef = useRef<number | null>(null)
  const rootPath = project?.type === 'folder' ? project.path : undefined

  useEffect(() => {
    if (!rootPath) return
    lastActivityRef.current = Date.now()
    idleStartedRef.current = null

    const clearTimer = () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = null
    }

    const scheduleAfkBoundary = () => {
      clearTimer()
      const remaining = Math.max(1, lastActivityRef.current + AFK_THRESHOLD_MS - Date.now())
      timerRef.current = window.setTimeout(() => {
        idleStartedRef.current = lastActivityRef.current + AFK_THRESHOLD_MS
        timerRef.current = null
      }, remaining)
    }

    const recordWallTime = (endedAt: number) => {
      const thresholdStart = lastActivityRef.current + AFK_THRESHOLD_MS
      const startedAt = idleStartedRef.current ?? (endedAt > thresholdStart ? thresholdStart : null)
      if (startedAt === null || endedAt <= startedAt) return
      const durationMs = endedAt - startedAt
      idleStartedRef.current = null
      void recordBackendHistory({
        rootPath,
        assetType: 'tracking',
        action: 'wall_time',
        query: 'AFK wall time',
        resultPreview: `Inactive for ${formatDuration(durationMs)} after the five-minute activity window.`,
        model: 'activity-tracker',
        provider: 'local',
        status: 'success',
        durationMs,
        metadata: {
          afkThresholdMs: AFK_THRESHOLD_MS,
          wallTimeStartedAt: new Date(startedAt).toISOString(),
          wallTimeEndedAt: new Date(endedAt).toISOString(),
        },
      }).catch(() => undefined)
    }

    const markActive = () => {
      if (document.visibilityState === 'hidden') return
      const timestamp = Date.now()
      recordWallTime(timestamp)
      lastActivityRef.current = timestamp
      scheduleAfkBoundary()
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') markActive()
    }

    const activityEvents: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'focus']
    activityEvents.forEach(event => window.addEventListener(event, markActive, { passive: true, capture: true }))
    document.addEventListener('visibilitychange', onVisibilityChange)
    scheduleAfkBoundary()

    return () => {
      clearTimer()
      activityEvents.forEach(event => window.removeEventListener(event, markActive, { capture: true }))
      document.removeEventListener('visibilitychange', onVisibilityChange)
      recordWallTime(Date.now())
    }
  }, [rootPath])

  return null
}
