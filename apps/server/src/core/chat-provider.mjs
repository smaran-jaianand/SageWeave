const DEFAULT_MODELS = {
  anthropic: 'claude-sonnet-4-5',
  openai: 'gpt-4o-mini',
  google: 'gemini-2.5-flash',
  mistral: 'mistral-small-latest',
  groq: 'llama-3.3-70b-versatile',
  cohere: 'command-r',
  azure: 'gpt-4o',
  ollama: 'llama3.2',
  custom: 'default-model',
}

const PROVIDERS = new Set(Object.keys(DEFAULT_MODELS))

function providerError(provider, status, payload) {
  const detail = payload?.error?.message
    ?? payload?.error
    ?? payload?.message
    ?? payload?.detail
    ?? `HTTP ${status}`
  const safeDetail = String(detail).slice(0, 500)
  return new Error(`${provider} request failed: ${safeDetail}`)
}

async function postJson(url, { headers = {}, body, fetchImpl = fetch, timeoutMs = 90_000 }) {
  let response
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    if (error?.name === 'TimeoutError') throw new Error(`Model request timed out after ${Math.round(timeoutMs / 1_000)} seconds`)
    throw new Error(`Could not reach model provider: ${error?.message ?? 'network error'}`)
  }

  const payload = await response.json().catch(() => null)
  if (!response.ok) throw providerError('Model provider', response.status, payload)
  return payload
}

function asMessages(messages) {
  return messages
    .filter((message) => message && (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string')
    .map((message) => ({ role: message.role, content: message.content.slice(0, 20_000) }))
}

function openAIEndpoint(baseUrl) {
  const clean = String(baseUrl).trim().replace(/\/+$/, '')
  return /\/chat\/completions(?:\?|$)/.test(clean) ? clean : `${clean}/chat/completions`
}

function textFromOpenAIContent(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((part) => typeof part === 'string' ? part : part?.text ?? '').join('')
}

async function openAICompatible({ provider, model, apiKey, endpoint, system, messages, fetchImpl }) {
  const baseUrls = {
    openai: 'https://api.openai.com/v1',
    mistral: 'https://api.mistral.ai/v1',
    groq: 'https://api.groq.com/openai/v1',
  }
  const url = openAIEndpoint(endpoint || baseUrls[provider])
  const payload = await postJson(url, {
    fetchImpl,
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    body: {
      model,
      messages: [{ role: 'system', content: system }, ...asMessages(messages)],
      temperature: 0.15,
    },
  })
  const content = textFromOpenAIContent(payload?.choices?.[0]?.message?.content)
  if (!content.trim()) throw new Error(`${provider} returned an empty response`)
  return {
    content,
    model: payload.model ?? model,
    tokens: {
      input: payload.usage?.prompt_tokens ?? 0,
      output: payload.usage?.completion_tokens ?? 0,
    },
  }
}

async function anthropic({ model, apiKey, system, messages, fetchImpl }) {
  const payload = await postJson('https://api.anthropic.com/v1/messages', {
    fetchImpl,
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: { model, max_tokens: 2_048, system, messages: asMessages(messages) },
  })
  const content = (payload.content ?? [])
    .filter((part) => part?.type === 'text')
    .map((part) => part.text)
    .join('')
  if (!content.trim()) throw new Error('Anthropic returned an empty response')
  return {
    content,
    model: payload.model ?? model,
    tokens: {
      input: payload.usage?.input_tokens ?? 0,
      output: payload.usage?.output_tokens ?? 0,
    },
  }
}

async function google({ model, apiKey, system, messages, fetchImpl }) {
  const encodedModel = encodeURIComponent(model.replace(/^models\//, ''))
  const payload = await postJson(`https://generativelanguage.googleapis.com/v1beta/models/${encodedModel}:generateContent`, {
    fetchImpl,
    headers: { 'x-goog-api-key': apiKey },
    body: {
      systemInstruction: { parts: [{ text: system }] },
      contents: asMessages(messages).map((message) => ({
        role: message.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: message.content }],
      })),
      generationConfig: { temperature: 0.15 },
    },
  })
  const content = (payload.candidates?.[0]?.content?.parts ?? []).map((part) => part?.text ?? '').join('')
  if (!content.trim()) throw new Error('Google Gemini returned an empty response')
  return {
    content,
    model,
    tokens: {
      input: payload.usageMetadata?.promptTokenCount ?? 0,
      output: payload.usageMetadata?.candidatesTokenCount ?? 0,
    },
  }
}

async function cohere({ model, apiKey, system, messages, fetchImpl }) {
  const payload = await postJson('https://api.cohere.com/v2/chat', {
    fetchImpl,
    headers: { Authorization: `Bearer ${apiKey}` },
    body: {
      model,
      messages: [{ role: 'system', content: system }, ...asMessages(messages)],
      stream: false,
      temperature: 0.15,
    },
  })
  const content = (payload.message?.content ?? []).map((part) => part?.text ?? '').join('')
  if (!content.trim()) throw new Error('Cohere returned an empty response')
  return {
    content,
    model,
    tokens: {
      input: payload.usage?.tokens?.input_tokens ?? payload.usage?.billed_units?.input_tokens ?? 0,
      output: payload.usage?.tokens?.output_tokens ?? payload.usage?.billed_units?.output_tokens ?? 0,
    },
  }
}

async function ollama({ model, endpoint, system, messages, fetchImpl }) {
  const base = (endpoint || 'http://127.0.0.1:11434').replace(/\/+$/, '')
  const url = /\/api\/chat$/.test(base) ? base : `${base}/api/chat`
  const payload = await postJson(url, {
    fetchImpl,
    body: {
      model,
      stream: false,
      think: false,
      messages: [{ role: 'system', content: system }, ...asMessages(messages)],
      options: { temperature: 0.15 },
    },
  })
  const content = payload?.message?.content
  if (typeof content !== 'string' || !content.trim()) {
    if (payload?.done_reason === 'length') {
      throw new Error('Ollama ran out of context before writing an answer. Try a shorter question or start a new chat.')
    }
    throw new Error('Ollama did not return an answer. Try again or choose another installed chat model.')
  }
  return {
    content,
    model: payload.model ?? model,
    tokens: {
      input: payload.prompt_eval_count ?? 0,
      output: payload.eval_count ?? 0,
    },
  }
}

function azureEndpoint(endpoint, model) {
  const clean = String(endpoint).trim().replace(/\/+$/, '')
  if (/\/chat\/completions(?:\?|$)/.test(clean)) return clean
  if (/\/openai\/deployments\//.test(clean)) return `${clean}/chat/completions?api-version=2024-10-21`
  return `${clean}/openai/deployments/${encodeURIComponent(model)}/chat/completions?api-version=2024-10-21`
}

async function azure({ model, apiKey, endpoint, system, messages, fetchImpl }) {
  const payload = await postJson(azureEndpoint(endpoint, model), {
    fetchImpl,
    headers: { 'api-key': apiKey },
    body: {
      messages: [{ role: 'system', content: system }, ...asMessages(messages)],
      temperature: 0.15,
    },
  })
  const content = textFromOpenAIContent(payload?.choices?.[0]?.message?.content)
  if (!content.trim()) throw new Error('Azure OpenAI returned an empty response')
  return {
    content,
    model: payload.model ?? model,
    tokens: {
      input: payload.usage?.prompt_tokens ?? 0,
      output: payload.usage?.completion_tokens ?? 0,
    },
  }
}

export function normalizeProviderConfig(config) {
  if (!config || typeof config !== 'object') return null
  const provider = String(config.id ?? '').toLowerCase()
  if (!PROVIDERS.has(provider)) throw new Error(`Unsupported model provider: ${provider || 'missing'}`)
  const model = String(config.model || DEFAULT_MODELS[provider]).trim()
  const apiKey = typeof config.apiKey === 'string' ? config.apiKey.trim() : ''
  const endpoint = typeof config.endpoint === 'string' ? config.endpoint.trim() : ''

  if (!model) throw new Error('A model name is required')
  if (!['ollama', 'custom'].includes(provider) && !apiKey) throw new Error(`${provider} API key is required`)
  if (['azure', 'custom'].includes(provider) && !endpoint) throw new Error(`${provider} endpoint is required`)
  if (endpoint && !/^https?:\/\//i.test(endpoint)) throw new Error('Provider endpoint must start with http:// or https://')
  return { provider, model, apiKey, endpoint }
}

export async function generateChat({ config, system, messages, signal, fetchImpl = fetch }) {
  const normalized = normalizeProviderConfig(config)
  if (!normalized) throw new Error('No model provider is configured')
  const request = signal ? (url, options) => fetchImpl(url, {
    ...options,
    signal: options?.signal ? AbortSignal.any([signal, options.signal]) : signal,
  }) : fetchImpl
  const args = { ...normalized, system, messages, fetchImpl: request }
  let result
  switch (normalized.provider) {
    case 'anthropic': result = await anthropic(args); break
    case 'google': result = await google(args); break
    case 'cohere': result = await cohere(args); break
    case 'ollama': result = await ollama(args); break
    case 'azure': result = await azure(args); break
    case 'custom': result = await openAICompatible(args); break
    default: result = await openAICompatible(args)
  }
  return { ...result, provider: normalized.provider }
}

export async function listOllamaModels({ endpoint = 'http://127.0.0.1:11434', fetchImpl = fetch } = {}) {
  const base = String(endpoint).trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(base)) throw new Error('Ollama endpoint must start with http:// or https://')
  const url = /\/api\/tags$/.test(base) ? base : `${base}/api/tags`
  let response
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(4_000) })
  } catch (error) {
    throw new Error(`Could not reach Ollama: ${error?.message ?? 'network error'}`)
  }
  const payload = await response.json().catch(() => null)
  if (!response.ok) throw providerError('Ollama', response.status, payload)
  return (payload?.models ?? [])
    .map((model) => model?.name)
    .filter((name) => typeof name === 'string' && name.trim())
}

export { DEFAULT_MODELS }
