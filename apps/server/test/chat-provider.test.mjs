import assert from 'node:assert/strict'
import test from 'node:test'
import { generateChat, listOllamaModels, normalizeProviderConfig } from '../src/core/chat-provider.mjs'
import { buildGroundedChat, retrievalOnlyAnswer } from '../src/core/rag-chat.mjs'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

test('calls an OpenAI-compatible custom endpoint and normalizes usage', async () => {
  let request
  const result = await generateChat({
    config: { id: 'custom', endpoint: 'http://127.0.0.1:9999/v1', model: 'local-code-model' },
    system: 'Use retrieved context.',
    messages: [{ role: 'user', content: 'Where is run defined?' }],
    fetchImpl: async (url, init) => {
      request = { url, init, body: JSON.parse(init.body) }
      return jsonResponse({
        model: 'local-code-model',
        choices: [{ message: { content: 'It is in [src/main.ts:2-2].' } }],
        usage: { prompt_tokens: 42, completion_tokens: 11 },
      })
    },
  })

  assert.equal(request.url, 'http://127.0.0.1:9999/v1/chat/completions')
  assert.equal(request.body.messages[0].role, 'system')
  assert.equal(result.content, 'It is in [src/main.ts:2-2].')
  assert.deepEqual(result.tokens, { input: 42, output: 11 })
  assert.equal(result.provider, 'custom')
})

test('uses Anthropic message headers and parses text blocks', async () => {
  let request
  const result = await generateChat({
    config: { id: 'anthropic', apiKey: 'test-key', model: 'claude-test' },
    system: 'Ground the answer.',
    messages: [{ role: 'user', content: 'Explain greet.' }],
    fetchImpl: async (url, init) => {
      request = { url, init, body: JSON.parse(init.body) }
      return jsonResponse({
        model: 'claude-test',
        content: [{ type: 'text', text: 'Grounded answer.' }],
        usage: { input_tokens: 30, output_tokens: 4 },
      })
    },
  })

  assert.equal(request.url, 'https://api.anthropic.com/v1/messages')
  assert.equal(request.init.headers['x-api-key'], 'test-key')
  assert.equal(request.body.system, 'Ground the answer.')
  assert.equal(result.content, 'Grounded answer.')
})

test('lists Ollama models through its local API', async () => {
  const models = await listOllamaModels({
    fetchImpl: async (url) => {
      assert.equal(url, 'http://127.0.0.1:11434/api/tags')
      return jsonResponse({ models: [{ name: 'qwen3:8b' }, { name: 'codellama:latest' }] })
    },
  })
  assert.deepEqual(models, ['qwen3:8b', 'codellama:latest'])
})

test('Ollama requests reserve generation for the visible answer', async () => {
  const response = await generateChat({
    config: { id: 'ollama', model: 'qwen3.5:2b' },
    system: 'Use project evidence.',
    messages: [{ role: 'user', content: 'Where does the code start?' }],
    fetchImpl: async (_url, init) => {
      const request = JSON.parse(init.body)
      return request.think === false
        ? jsonResponse({ message: { content: 'Start at the entry point.' }, done_reason: 'stop' })
        : jsonResponse({ message: { content: '', thinking: 'reasoning exhausted the context' }, done_reason: 'length' })
    },
  })
  assert.equal(response.content, 'Start at the entry point.')
})

test('rejects cloud providers without credentials', () => {
  assert.throws(() => normalizeProviderConfig({ id: 'openai', model: 'gpt-4o-mini' }), /API key is required/)
})

test('passes cancellation through to the upstream model request', async () => {
  const controller = new AbortController()
  let upstream
  const completion = generateChat({
    config: { id: 'custom', endpoint: 'http://127.0.0.1:9999', model: 'fixture-model' },
    system: 'Answer briefly.',
    messages: [{ role: 'user', content: 'A test question' }],
    signal: controller.signal,
    fetchImpl: async (_url, { signal }) => {
      upstream = signal
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    },
  })
  assert.ok(upstream)
  controller.abort()
  await assert.rejects(completion)
  assert.equal(upstream.aborted, true)
})

test('builds grounded prompts without exposing the absolute project path', () => {
  const bundle = {
    sections: [{
      title: 'Retrieved code',
      reason: 'Exact symbol match: greet',
      content: 'export function greet() {}',
      sources: [{ file: 'src/utils.ts', startLine: 1, endLine: 1 }],
    }],
  }
  for (const rootPath of ['C:\\work\\sample-project', '/work/sample-project']) {
    const grounded = buildGroundedChat({
      rootPath,
      question: 'What does greet do?',
      audienceLevel: 'senior',
      history: [],
      bundle,
    })

    assert.match(grounded.system, /project "sample-project"/)
    assert.match(grounded.system, /SOURCE src\/utils\.ts:1-1/)
    assert.ok(!grounded.system.includes(rootPath))
    assert.deepEqual(grounded.messages.at(-1), { role: 'user', content: 'What does greet do?' })
  }
  assert.match(retrievalOnlyAnswer('greet', bundle), /src\/utils\.ts:1-1/)
})
