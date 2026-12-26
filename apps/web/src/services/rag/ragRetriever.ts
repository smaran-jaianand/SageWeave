import type { RAGChunk } from './indexer'
import type { Citation } from '@/types/chat'

export interface RAGQueryResult {
  answer: string
  citations: Citation[]
  relevantChunks: RAGChunk[]
  matchedSymbols: string[]
}

/**
 * Searches indexed chunks for query keywords and symbols
 */
export function retrieveRAGContext(
  query: string,
  chunks: RAGChunk[],
): {
  citations: Citation[]
  topChunks: RAGChunk[]
  matchedSymbols: string[]
} {
  if (!query.trim() || chunks.length === 0) {
    return { citations: [], topChunks: [], matchedSymbols: [] }
  }

  const queryTerms = query
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1)

  const scored = chunks.map((chunk) => {
    let score = 0
    const lowerText = chunk.text.toLowerCase()
    const lowerPath = chunk.filePath.toLowerCase()

    queryTerms.forEach((term) => {
      // Direct symbol match (highest weight)
      if (chunk.symbols.some((s) => s.toLowerCase().includes(term))) {
        score += 8
      }
      // Path match (high weight)
      if (lowerPath.includes(term)) {
        score += 5
      }
      // Body occurrence count
      const occurrences = (lowerText.match(new RegExp(`\\b${term}`, 'g')) || []).length
      score += Math.min(occurrences * 1.5, 6)
    })

    return { chunk, score }
  })

  scored.sort((a, b) => b.score - a.score)

  const topHits = scored.filter((s) => s.score > 0).slice(0, 3)

  const citations: Citation[] = topHits.map(({ chunk }) => ({
    file: chunk.filePath,
    startLine: chunk.startLine,
    endLine: chunk.endLine,
    label: chunk.symbols[0] ? `symbol: ${chunk.symbols[0]}` : undefined,
  }))

  const matchedSymbols = Array.from(
    new Set(topHits.flatMap(({ chunk }) => chunk.symbols))
  )

  return {
    citations,
    topChunks: topHits.map((h) => h.chunk),
    matchedSymbols,
  }
}
