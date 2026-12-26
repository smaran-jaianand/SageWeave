import type { ChatProviderConfig } from '@/services/rag/backendClient'

import { LOCAL_API_URL as API_BASE } from '@/services/localEndpoints'

export type LearningStatus = 'active' | 'paused' | 'completed'
export type CardDifficulty = 'beginner' | 'intermediate' | 'advanced'
export type CardLearningStyle = 'recall' | 'understanding' | 'application'

export interface LearningSource {
  id: string
  kind: 'document' | 'transcript' | 'video'
  name: string
  mimeType: string | null
  externalUrl: string | null
  youtubeId: string | null
  pageCount: number
  wordCount: number
  durationSeconds: number
  progressPercent: number
  indexedAt: number | null
  indexStatus: 'ready' | 'indexing' | 'error'
  error: string | null
  createdAt: number
}

export interface LearningTopicSummary {
  id: string
  title: string
  status: LearningStatus
  progress: number
  source_count: number
  last_activity: number
  updated_at: number
}

export interface LearningNote { id: string; title: string; content: string; parent_id: string | null; is_folder: number | boolean; created_at: number; updated_at: number }
export interface LearningBookmark { id: string; source_id: string | null; title: string; comment: string; locator: string | null; created_at: number }
export interface LearningAnnotation { id: string; source_id: string | null; kind: string; locator: string | null; quote_text: string | null; comment: string; color: string | null; data: unknown; created_at: number }
export interface LearningStroke { id: string; source_id: string | null; surface: string; locator: string | null; color: string; width: number; points: { x: number; y: number }[]; created_at: number }
export interface KanbanCard { id: string; title: string; description: string; column_name: string; position: number; source_ref: string | null; sourceRef?: string | null; created_at: number; updated_at: number }
export interface Flashcard { id: string; front: string; back: string; tags: string; difficulty: CardDifficulty; learning_style: CardLearningStyle; learningStyle?: CardLearningStyle; source_ref: string | null; sourceRef?: string | null; generated: number | boolean; review_count: number; correct_count: number; created_at: number; updated_at: number }
export interface LearningMessage { id: string; role: 'user' | 'assistant'; content: string; citations: string | null; provider: string | null; model: string | null; created_at: number }
export interface LearningActivity { id: string; action: string; detail: string; metadata: string | null; created_at: number }
export interface LearningHeatmapDay { date: string; count: number }
export interface LearningTopic extends Omit<LearningTopicSummary, 'source_count' | 'last_activity'> {
  sources: LearningSource[]
  notes: LearningNote[]
  bookmarks: LearningBookmark[]
  annotations: LearningAnnotation[]
  strokes: LearningStroke[]
  kanbanCards: KanbanCard[]
  flashcards: Flashcard[]
  messages: LearningMessage[]
  activity: LearningActivity[]
  dailyActivity: LearningHeatmapDay[]
  layout: Record<string, IslandLayout> | null
}

export interface IslandLayout {
  order: number
  span: number
  collapsed: boolean
  /** Optional workbench placement for auxiliary self-learning panels. */
  dock?: 'closed' | 'float' | 'left' | 'right' | 'top' | 'bottom'
  /** Locked islands stay in the responsive grid; unlocked islands can be dragged freely. */
  locked?: boolean
  x?: number
  y?: number
  width?: number
  height?: number
}
export interface LearningCitation { sourceId: string | null; label: string; locator: string | null; kind: string }

async function request<T>(pathname: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${pathname}`, init)
  const payload = await response.json().catch(() => null)
  if (!response.ok) throw new Error(payload?.error || `Local learning service returned ${response.status}`)
  return payload as T
}

const json = (method: string, body?: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

export const listLearningTopics = async () => (await request<{ topics: LearningTopicSummary[] }>('/api/self-learning/topics')).topics
export const getLearningTopic = async (topicId: string) => (await request<{ topic: LearningTopic }>(`/api/self-learning/topics/${topicId}`)).topic
export const createLearningTopic = async (input: { title: string; youtubeUrl?: string | null }) => (await request<{ topic: LearningTopic }>('/api/self-learning/topics', json('POST', input))).topic
export const updateLearningTopic = async (topicId: string, input: { title?: string; status?: LearningStatus }) => (await request<{ topic: LearningTopic }>(`/api/self-learning/topics/${topicId}`, json('PATCH', input))).topic
export const deleteLearningTopic = async (topicId: string) => request<void>(`/api/self-learning/topics/${topicId}`, { method: 'DELETE' })

export const addLearningVideo = async (topicId: string, url: string) => request(`/api/self-learning/topics/${topicId}/sources/video`, json('POST', { url }))
export const addLearningTranscript = async (topicId: string, input: { name?: string; content: string }) => request(`/api/self-learning/topics/${topicId}/sources/transcript`, json('POST', input))
export async function uploadLearningSource(topicId: string, file: File, kind: 'document' | 'transcript' = 'document') {
  const data = new FormData(); data.set('file', file); data.set('kind', kind)
  return request(`/api/self-learning/topics/${topicId}/sources/upload`, { method: 'POST', body: data })
}
export const deleteLearningSource = async (topicId: string, sourceId: string) => request(`/api/self-learning/topics/${topicId}/sources/${sourceId}`, { method: 'DELETE' })
export const reindexLearningSource = async (topicId: string, sourceId: string) => request(`/api/self-learning/topics/${topicId}/sources/${sourceId}/reindex`, { method: 'POST' })
export const updateLearningProgress = async (topicId: string, sourceId: string, percent: number) => request(`/api/self-learning/topics/${topicId}/sources/${sourceId}/progress`, json('PATCH', { percent }))
export const learningSourceAssetUrl = (topicId: string, sourceId: string) => `${API_BASE}/api/self-learning/topics/${topicId}/sources/${sourceId}/asset`
export const getLearningSourceContent = async (topicId: string, sourceId: string) => request<{ source: { id: string; name: string; kind: string; content: string } }>(`/api/self-learning/topics/${topicId}/sources/${sourceId}/content`)

export const saveLearningNote = async (topicId: string, input: Partial<LearningNote>) => (await request<{ note: LearningNote }>(`/api/self-learning/topics/${topicId}/notes`, json('POST', input))).note
export const deleteLearningNote = async (topicId: string, id: string) => request<void>(`/api/self-learning/topics/${topicId}/notes/${id}`, { method: 'DELETE' })
export const saveLearningBookmark = async (topicId: string, input: Record<string, unknown>) => request(`/api/self-learning/topics/${topicId}/bookmarks`, json('POST', input))
export const deleteLearningBookmark = async (topicId: string, id: string) => request<void>(`/api/self-learning/topics/${topicId}/bookmarks/${id}`, { method: 'DELETE' })
export const saveLearningAnnotation = async (topicId: string, input: Record<string, unknown>) => request(`/api/self-learning/topics/${topicId}/annotations`, json('POST', input))
export const deleteLearningAnnotation = async (topicId: string, id: string) => request<void>(`/api/self-learning/topics/${topicId}/annotations/${id}`, { method: 'DELETE' })
export const saveLearningStroke = async (topicId: string, input: Record<string, unknown>) => {
  const points = input.points as (Array<{ x: number; y: number }> & { sageWeaveColor?: string; sageWeaveWidth?: number }) | undefined
  const color = points?.sageWeaveColor || input.color
  const width = points?.sageWeaveWidth || input.width
  return request(`/api/self-learning/topics/${topicId}/strokes`, json('POST', { ...input, color, width }))
}
export const deleteLearningStroke = async (topicId: string, id: string) => request<void>(`/api/self-learning/topics/${topicId}/strokes/${id}`, { method: 'DELETE' })
export const saveLearningLayout = async (topicId: string, layout: Record<string, IslandLayout>) => request(`/api/self-learning/topics/${topicId}/layout`, json('PUT', { layout }))

export const saveKanbanCard = async (topicId: string, input: Partial<KanbanCard> & { columnName?: string }) => request<{ card: KanbanCard }>(`/api/self-learning/topics/${topicId}/kanban`, json('POST', input))
export const deleteKanbanCard = async (topicId: string, id: string) => request<void>(`/api/self-learning/topics/${topicId}/kanban/${id}`, { method: 'DELETE' })
export const suggestKanbanCards = async (topicId: string, input: { sourceIds?: string[]; provider?: ChatProviderConfig | null }) => request<{ suggestions: Omit<KanbanCard, 'id' | 'created_at' | 'updated_at' | 'position'>[] }>(`/api/self-learning/topics/${topicId}/kanban/suggest`, json('POST', input))

export const saveFlashcard = async (topicId: string, input: Omit<Partial<Flashcard>, 'generated' | 'source_ref'> & { front: string; back: string; sourceRef?: string | null; generated?: boolean | number }) => request<{ flashcard: Flashcard }>(`/api/self-learning/topics/${topicId}/flashcards`, json('POST', input))
export const deleteFlashcard = async (topicId: string, id: string) => request<void>(`/api/self-learning/topics/${topicId}/flashcards/${id}`, { method: 'DELETE' })
export const reviewFlashcard = async (topicId: string, id: string, correct: boolean) => request<{ flashcard: Flashcard }>(`/api/self-learning/topics/${topicId}/flashcards/${id}/review`, json('POST', { correct }))
export const generateFlashcards = async (topicId: string, input: { sourceIds?: string[]; difficulty: CardDifficulty; learningStyle: CardLearningStyle; count: 5 | 10 | 20; provider?: ChatProviderConfig | null }) => request<{ drafts: (Partial<Flashcard> & { front: string; back: string })[] }>(`/api/self-learning/topics/${topicId}/flashcards/generate`, json('POST', input))
export const flashcardExportUrl = (topicId: string) => `${API_BASE}/api/self-learning/topics/${topicId}/flashcards/export.csv`

export const chatLearningTopic = async (topicId: string, input: { question: string; provider?: ChatProviderConfig | null; audienceLevel?: string }) => request<{ answer: string; citations: LearningCitation[]; provider: string; model: string; durationMs: number }>(`/api/self-learning/topics/${topicId}/chat`, json('POST', input))
