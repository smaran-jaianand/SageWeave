import { LOCAL_API_URL } from '@/services/localEndpoints'

const API = LOCAL_API_URL + '/api/electronics'

export interface ElectronicsSummary { path: string; name: string; hasDiagram: boolean; hasConfig: boolean }
export interface ComponentSuggestion { file: string; line: number; evidence: string; confirmed: false }
export interface ElectronicsComponent { id: string; type: string; attrs: Record<string, unknown>; protocol: string | null; suggestions: ComponentSuggestion[] }
export interface ElectronicsConnection { from: string; to: string; color: string | null }
export interface ElectronicsProject extends ElectronicsSummary { firmware: string | null; components: ElectronicsComponent[]; connections: ElectronicsConnection[]; vcdFile: string; sourceFiles: string[] }
export interface SimulationStatus { state: 'running' | 'stopping' | 'stopped' | 'failed'; startedAt: number | null; serial: string; error: string | null; exitCode: number | null; mode: 'simulation' }
export interface ElectronicsReading { sourceId: string; signal: string; value: string | number | boolean; unit: string | null; timestamp: number; mode: 'ingested' | 'simulation'; quality: string }

async function request<T>(route: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API}${route}`, init)
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null
    throw new Error(body?.error ?? `Electronics API failed (${response.status})`)
  }
  return response.json() as Promise<T>
}

const query = (rootPath: string, projectPath?: string) => `?rootPath=${encodeURIComponent(rootPath)}${projectPath === undefined ? '' : `&projectPath=${encodeURIComponent(projectPath)}`}`
const post = (value: unknown) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) })

export async function discoverElectronicsProjects(rootPath: string) {
  return (await request<{ projects: ElectronicsSummary[] }>(`/projects${query(rootPath)}`)).projects
}
export const getElectronicsProject = (rootPath: string, projectPath: string) => request<ElectronicsProject>(`/project${query(rootPath, projectPath)}`)
export const getSimulationStatus = (rootPath: string, projectPath: string) => request<SimulationStatus>(`/simulation${query(rootPath, projectPath)}`)
export const startElectronicsSimulation = (rootPath: string, projectPath: string) => request<SimulationStatus>('/simulation/start', post({ rootPath, projectPath }))
export const stopElectronicsSimulation = (rootPath: string, projectPath: string) => request<SimulationStatus>('/simulation/stop', post({ rootPath, projectPath }))
export const getElectronicsTelemetry = async (rootPath: string, projectPath: string) => (await request<{ readings: ElectronicsReading[] }>(`/telemetry${query(rootPath, projectPath)}`)).readings
export async function downloadElectronicsVcd(rootPath: string, projectPath: string) {
  const response = await fetch(`${API}/simulation/vcd${query(rootPath, projectPath)}`)
  if (!response.ok) throw new Error('No logic analyzer capture is available yet.')
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'sageweave-capture.vcd'
  anchor.click()
  URL.revokeObjectURL(url)
}
