import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

export type JobStatus = 'queued' | 'running' | 'complete' | 'failed'
export interface QueueJob {
  id: string
  title: string
  projectPath: string
  status: JobStatus
  createdAt: number
  finishedAt?: number
  error?: string
  resultId?: string
}
type JobWork = () => Promise<{ resultId?: string }>
interface QueueItem { job: QueueJob; work: JobWork }
interface JobQueueValue {
  jobs: QueueJob[]
  enqueue: (title: string, projectPath: string, work: JobWork) => string
  remove: (id: string) => void
  clearFinished: () => void
}

const JobQueueContext = createContext<JobQueueValue | null>(null)

export function JobQueueProvider({ children }: { children: ReactNode }) {
  const [jobs, setJobs] = useState<QueueJob[]>([])
  const pending = useRef<QueueItem[]>([])
  const running = useRef(false)
  const runningJobId = useRef<string | null>(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  const processNext = useCallback(async () => {
    if (running.current || !pending.current.length) return
    running.current = true
    while (pending.current.length && alive.current) {
      const next = pending.current.shift()!
      runningJobId.current = next.job.id
      setJobs((current) => current.map((job) => job.id === next.job.id ? { ...job, status: 'running' } : job))
      try {
        const result = await next.work()
        if (!alive.current) break
        setJobs((current) => current.map((job) => job.id === next.job.id ? { ...job, status: 'complete', finishedAt: Date.now(), resultId: result.resultId } : job))
        window.dispatchEvent(new CustomEvent('sageweave:job-complete', { detail: { id: next.job.id, projectPath: next.job.projectPath, resultId: result.resultId } }))
      } catch (error) {
        if (!alive.current) break
        setJobs((current) => current.map((job) => job.id === next.job.id ? { ...job, status: 'failed', finishedAt: Date.now(), error: error instanceof Error ? error.message : 'Job failed' } : job))
      } finally {
        runningJobId.current = null
      }
    }
    running.current = false
  }, [])

  const enqueue = useCallback((title: string, projectPath: string, work: JobWork) => {
    const id = crypto.randomUUID()
    const job: QueueJob = { id, title, projectPath, status: 'queued', createdAt: Date.now() }
    pending.current.push({ job, work })
    setJobs((current) => [...current, job])
    queueMicrotask(() => void processNext())
    return id
  }, [processNext])

  const remove = useCallback((id: string) => {
    if (runningJobId.current === id) return
    pending.current = pending.current.filter(({ job }) => job.id !== id)
    setJobs((current) => current.filter((job) => job.id !== id))
  }, [])
  const clearFinished = useCallback(() => setJobs((current) => current.filter((job) => job.status === 'queued' || job.status === 'running')), [])

  return <JobQueueContext.Provider value={{ jobs, enqueue, remove, clearFinished }}>{children}</JobQueueContext.Provider>
}

export function useJobQueue() {
  const value = useContext(JobQueueContext)
  if (!value) throw new Error('useJobQueue must be used inside JobQueueProvider')
  return value
}
