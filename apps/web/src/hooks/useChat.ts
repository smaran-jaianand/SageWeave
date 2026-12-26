import { useState, useCallback, useEffect, useRef } from 'react'
import type { ChatMessage, CodeSelection, Citation } from '@/types/chat'
import { useSession } from '@/context/SessionContext'
import { useProject } from '@/context/ProjectContext'
import { useJobQueue } from '@/context/JobQueueContext'
import { retrieveRAGContext } from '@/services/rag/ragRetriever'
import { chatWithBackend, createBackendAnalysis, recordBackendHistory } from '@/services/rag/backendClient'
import { getChatSettings, resolveChatProvider } from '@/services/chat/providerSettings'

let msgCounter = 0
const mkId = () => `msg-${++msgCounter}-${Date.now()}`

function requestsOnboardingGuide(question: string) {
  const request = question.replace(/^(?:please[ ,]+|(?:can|could|would|will) you\s+)+/i, '')
  const asksForDocument = /^(?:create|add|write|draft|generate|prepare|make|produce|save|build)\b|^i (?:need|want)\b/i.test(request)
  return asksForDocument && /\bon[- ]?boarding\b/i.test(request) && /\b(?:docs?|documentation|documents?|guides?|reports?|analys(?:is|es)|walkthroughs?)\b/i.test(request)
}

function recordRecentQuery(projectName: string, query: string) {
  if (!query.trim()) return
  const storageKey = `sageweave_recent_queries_${projectName || 'default'}`
  try {
    const existing = localStorage.getItem(storageKey)
    const list: string[] = existing ? JSON.parse(existing) : []
    const updated = [query, ...list.filter((q) => q !== query)].slice(0, 10)
    localStorage.setItem(storageKey, JSON.stringify(updated))
  } catch {
    /* local history is optional */
  }
}

function localRetrievalAnswer(text: string, citations: Citation[], symbols: string[], backendUnavailable: boolean) {
  const sourceLines = citations.length
    ? citations.slice(0, 5).map((source) => `- **[${source.file}:${source.startLine}-${source.endLine}]**`).join('\n')
    : '- No matching indexed source was found.'
  const symbolLines = symbols.length
    ? `\n\nMatched symbols: ${symbols.slice(0, 8).map((symbol) => `\`${symbol}\``).join(', ')}`
    : ''
  const availability = backendUnavailable
    ? 'The local RAG server is unavailable, so this result uses the in-browser index.'
    : 'This is a retrieval-only result. Connect an AI provider for a synthesized explanation.'

  return `I searched the project index for **${text.trim()}**.

${sourceLines}${symbolLines}

${availability}`
}

export function useChat() {
  const { project, chunks } = useProject()
  const { enqueue } = useJobQueue()
  const { activeSession, createSession, updateSessionMessages } = useSession()
  const [isStreaming, setIsStreaming] = useState(false)
  const activeRequestRef = useRef<{
    controller: AbortController
    sessionId: string
    assistantId: string
    question: string
    startedAt: number
  } | null>(null)

  useEffect(() => () => {
    activeRequestRef.current?.controller.abort()
  }, [])

  const messages = activeSession?.messages || []

  const sendMessage = useCallback(async (text: string, selection?: CodeSelection) => {
    const question = text.trim()
    if (!question || isStreaming) return

    const projectName = project?.name || 'default'
    const settings = getChatSettings()
    const persist = settings.saveHistory !== false
    if (persist) recordRecentQuery(projectName, question)

    let targetSessionId = activeSession?.id
    if (!targetSessionId) {
      targetSessionId = createSession(question.length > 32 ? `${question.substring(0, 30)}…` : question).id
    }

    const provider = resolveChatProvider(settings)
    const history = (activeSession?.messages ?? [])
      .filter((message): message is ChatMessage & { role: 'user' | 'assistant' } =>
        (message.role === 'user' || message.role === 'assistant')
        && message.status === 'complete'
        && Boolean(message.content.trim()))
      .slice(-8)
      .map(({ role, content }) => ({ role, content }))

    const userMsg: ChatMessage = {
      id: mkId(),
      role: 'user',
      content: question,
      status: 'complete',
      intent: selection ? 'code_highlight_qa' : 'free_question',
      selection,
      timestamp: new Date(),
    }
    const assistantId = mkId()
    if (requestsOnboardingGuide(question)) {
      const rootPath = project?.type === 'folder' ? project.path : undefined
      const projectIsLocal = rootPath && /^(?:[A-Za-z]:[\\/]|\/)/.test(rootPath)
      const updateGuideMessage = (patch: Partial<ChatMessage>) => {
        updateSessionMessages(targetSessionId, previous => previous.map(message => message.id === assistantId ? { ...message, ...patch } : message))
      }
      updateSessionMessages(targetSessionId, previous => [...previous, userMsg, {
        id: assistantId,
        role: 'assistant',
        content: projectIsLocal
          ? 'I queued an onboarding guide under Analyses. Track it using the clock in the top bar.'
          : 'Open a local project folder to build and save an onboarding guide from its indexed files.',
        status: 'complete',
        timestamp: new Date(),
      }])
      if (projectIsLocal) {
        const targetPath = /\b(?:selection|selected (?:file|code|component)|this (?:file|folder|component))\b/i.test(question) ? selection?.file : undefined
        enqueue('Onboarding Guide', rootPath, async () => {
          try {
            const { analysis } = await createBackendAnalysis({ rootPath, type: 'onboarding', prompt: question, targetPath, verbosity: 'guided', provider, audienceLevel: settings.audienceLevel ?? 'mid' })
            updateGuideMessage({ content: 'Your onboarding guide is ready in Analyses.', analysisId: analysis.id })
            return { resultId: analysis.id }
          } catch (error) {
            const detail = error instanceof Error ? error.message : 'Unknown error'
            updateGuideMessage({ content: `The onboarding guide could not be generated. ${detail}`, status: 'error' })
            throw error
          }
        })
      }
      return
    }
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      status: 'streaming',
      model: provider?.model || 'local retriever',
      citations: [],
      timestamp: new Date(),
    }

    updateSessionMessages(targetSessionId, (previous) => [...previous, userMsg, assistantMsg])
    setIsStreaming(true)
    const controller = new AbortController()
    activeRequestRef.current = { controller, sessionId: targetSessionId, assistantId, question, startedAt: Date.now() }

    try {
      const projectPath = project?.path
      const hasBackendRoot = project?.type === 'folder'
        && typeof projectPath === 'string'
        && /^(?:[A-Za-z]:[\\/]|\/)/.test(projectPath)

      if (!hasBackendRoot || !projectPath) {
        const local = retrieveRAGContext(question, chunks)
        const content = localRetrievalAnswer(question, local.citations, local.matchedSymbols, false)
        updateSessionMessages(targetSessionId, (previous) => previous.map((message) =>
          message.id === assistantId
            ? {
                ...message,
                content,
                status: 'complete',
                model: 'browser retriever',
                citations: local.citations,
                tokens: { input: local.topChunks.reduce((sum, chunk) => sum + Math.ceil(chunk.text.length / 4), 0), output: Math.ceil(content.length / 4) },
              }
            : message))
        return
      }

      let response
      try {
        response = await chatWithBackend({
          rootPath: projectPath,
          question,
          targetPath: selection?.file,
          history,
          provider,
          audienceLevel: settings.audienceLevel ?? 'mid',
          selection,
          intent: selection ? 'explain' : 'chat',
          persist,
        }, controller.signal)
      } catch (error) {
        if (controller.signal.aborted) throw error
        if (!(error instanceof TypeError)) throw error

        const local = retrieveRAGContext(question, chunks)
        const content = localRetrievalAnswer(question, local.citations, local.matchedSymbols, true)
        updateSessionMessages(targetSessionId, (previous) => previous.map((message) =>
          message.id === assistantId
            ? {
                ...message,
                content,
                status: 'complete',
                model: 'browser retriever',
                citations: local.citations,
                tokens: { input: 0, output: Math.ceil(content.length / 4) },
              }
            : message))
        return
      }

      updateSessionMessages(targetSessionId, (previous) => previous.map((message) =>
        message.id === assistantId
          ? {
              ...message,
              content: response.answer,
              status: 'complete',
              model: `${response.provider} · ${response.model}${response.cache.hit ? ' · cached' : ''}`,
              citations: response.citations,
              tokens: response.tokens,
              durationMs: response.durationMs,
            }
          : message))
    } catch (error) {
      if (controller.signal.aborted) {
        updateSessionMessages(targetSessionId, (previous) => previous.map((message) =>
          message.id === assistantId
            ? { ...message, content: message.content || 'Response stopped.', status: 'complete' }
            : message))
      } else {
        const detail = error instanceof Error ? error.message : 'Unknown chat error'
        const help = provider?.id === 'ollama'
          ? 'Check the selected model in Providers and confirm Ollama is running locally.'
          : 'Check your provider settings and confirm the SageWeave API is running.'
        updateSessionMessages(targetSessionId, (previous) => previous.map((message) =>
          message.id === assistantId
            ? {
                ...message,
                content: `> **Chat request failed**\n> ${detail}\n\n${help}`,
                status: 'error',
              }
            : message))
      }
    } finally {
      const activeRequest = activeRequestRef.current
      if (!activeRequest || activeRequest.assistantId === assistantId) {
        if (activeRequest?.assistantId === assistantId) activeRequestRef.current = null
        setIsStreaming(false)
      }
    }
  }, [activeSession, chunks, createSession, enqueue, isStreaming, project, updateSessionMessages])

  const stopStreaming = useCallback(() => {
    const activeRequest = activeRequestRef.current
    if (!activeRequest) return
    activeRequest.controller.abort()
    if (getChatSettings().saveHistory !== false && project?.type === 'folder' && project.path) {
      void recordBackendHistory({
        rootPath: project.path,
        assetType: 'chat',
        action: 'stop',
        query: activeRequest.question,
        resultPreview: 'Response stopped by the user.',
        model: 'client request',
        provider: 'frontend',
        status: 'stopped',
        durationMs: Date.now() - activeRequest.startedAt,
      }).catch(() => undefined)
    }
    updateSessionMessages(activeRequest.sessionId, (previous) => previous.map((message) =>
      message.id === activeRequest.assistantId
        ? { ...message, content: message.content || 'Response stopped.', status: 'complete' }
        : message))
    activeRequestRef.current = null
    setIsStreaming(false)
  }, [project, updateSessionMessages])

  const clearMessages = useCallback(() => {
    if (activeSession?.id) updateSessionMessages(activeSession.id, () => [])
  }, [activeSession, updateSessionMessages])

  return { messages, isStreaming, sendMessage, stopStreaming, clearMessages }
}
