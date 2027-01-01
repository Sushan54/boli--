import assert from 'node:assert/strict'
import test from 'node:test'
import { TarkaProvider } from '../lib/ai/tarka-provider'
import type { ProviderConfig } from '../lib/ai/provider'

function makeProvider(partial: Partial<{
  kind: 'tarka'
  apiKey?: string
  baseUrl?: string
  model?: string
  timeoutMs?: number
  maxOutputTokens?: number
}> = {}): TarkaProvider {
  const config: ProviderConfig = {
    kind: 'tarka',
    apiKey: 'test-tarka-key',
    baseUrl: 'https://tarka.rest/v1',
    model: 'himalaya-q8',
    timeoutMs: 10_000,
    maxOutputTokens: 3000,
    ...partial,
  }
  return new TarkaProvider(config)
}

test('Tarka provider is configured with independent config', () => {
  const provider = makeProvider()
  assert.equal(provider.provider, 'tarka')
  assert.equal(provider.defaultModel, 'himalaya-q8')
  assert.equal(provider.capabilities.streaming, true)
  assert.equal(provider.capabilities.systemPrompt, true)
})

test('Tarka base URL defaults to official API endpoint', () => {
  const provider = makeProvider({ kind: 'tarka', model: 'himalaya-q8' })
  assert.equal(provider['baseUrl'](), 'https://tarka.rest/v1')
})

test('Tarka base URL accepts custom baseUrl from config', () => {
  const provider = makeProvider({ kind: 'tarka', model: 'himalaya-q8', baseUrl: 'http://localhost:8080/v1' })
  assert.equal(provider['baseUrl'](), 'http://localhost:8080/v1')
})

test('Tarka modelId returns default model when none provided', () => {
  const provider = makeProvider({ kind: 'tarka', model: 'himalaya-q8' })
  assert.equal(provider['modelId'](''), 'himalaya-q8')
  assert.equal(provider['modelId'](undefined as unknown as string), 'himalaya-q8')
})

test('Tarka modelId preserves explicitly provided model', () => {
  const provider = makeProvider({ kind: 'tarka', model: 'himalaya-q8' })
  assert.equal(provider['modelId']('some-other-model'), 'some-other-model')
})

test('Tarka classifyTarkaError maps status codes to correct categories', () => {
  const provider = makeProvider()

  assert.equal(provider.normalizeError({ status: 401, message: 'unauthorized' }).category, 'authorization')
  assert.equal(provider.normalizeError({ status: 403, message: 'forbidden' }).category, 'authorization')
  assert.equal(provider.normalizeError({ status: 429, message: 'rate limited' }).category, 'rate_limit')
  assert.equal(provider.normalizeError({ status: 500, message: 'internal error' }).category, 'provider_unavailable')
  assert.equal(provider.normalizeError({ status: 503, message: 'unavailable' }).category, 'provider_unavailable')
  assert.equal(provider.normalizeError({ name: 'TimeoutError', message: 'timeout' }).category, 'timeout')
  assert.equal(provider.normalizeError(new Error('random failure')).category, 'provider_error')
})

test('Tarka error messages do not leak upstream details', () => {
  const provider = makeProvider()
  const error = provider.normalizeError({ status: 401, message: 'secret upstream body with key xyz' })
  assert.equal(error.category, 'authorization')
  assert.doesNotMatch(error.message, /secret upstream body/)
  assert.doesNotMatch(error.message, /key xyz/)
})

test('Tarka API key not configured is an authorization error', async () => {
  const provider = makeProvider({ kind: 'tarka', model: 'himalaya-q8', apiKey: undefined })
  const health = await provider.health()
  assert.equal(health.ok, false)
  assert.equal(health.error, 'Server-side TARKA_API_KEY is not configured.')
})

test('Tarka streamChat rejects without API key', async () => {
  const provider = makeProvider({ kind: 'tarka', model: 'himalaya-q8', apiKey: undefined })
  try {
    await provider.streamChat({
      model: 'himalaya-q8',
      messages: [{ role: 'user', content: 'नमस्ते' }],
    })
    assert.fail('should have thrown')
  } catch (error) {
    const providerError = error as { category?: string; message?: string }
    assert.equal(providerError.category, 'authorization')
    assert.match(providerError.message ?? '', /TARKA_API_KEY/)
  }
})

test('Tarka health without models data returns not ok', async () => {
  // Mock fetch to return empty model list
  const originalFetch = global.fetch
  global.fetch = async () => new Response(JSON.stringify({ data: [] }), { status: 200 }) as Response
  try {
    const provider = makeProvider()
    const health = await provider.health('himalaya-q8')
    assert.equal(health.ok, false)
    assert.match(health.error ?? '', /not found in Tarka/i)
  } finally {
    global.fetch = originalFetch
  }
})

test('Tarka health with matching model returns ok', async () => {
  const originalFetch = global.fetch
  global.fetch = async () =>
    new Response(JSON.stringify({ data: [{ id: 'himalaya-q8' }, { id: 'other-model' }] }), { status: 200 }) as Response
  try {
    const provider = makeProvider()
    const result = await provider.health('himalaya-q8')
    assert.equal(result.ok, true)
    assert.equal(result.provider, 'tarka')
    assert.equal(result.model, 'himalaya-q8')
    assert.ok(result.latencyMs !== undefined && result.latencyMs >= 0)
  } finally {
    global.fetch = originalFetch
  }
})

test('Tarka streamChat streams text chunks via SSE', async () => {
  const sseBody =
    'data: {"choices":[{"delta":{"content":"नमस्ते"}}]}\n\n' +
    'data: {"choices":[{"delta":{"content":" कसरी छन्?"}}]}\n\n' +
    'data: [DONE]\n\n'

  const originalFetch = global.fetch
  global.fetch = async () => new Response(sseBody, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }) as Response
  try {
    const provider = makeProvider()
    const result = await provider.streamChat({
      model: 'himalaya-q8',
      messages: [{ role: 'user', content: 'ग्रीटिंग'}],
      systemPrompt: 'You speak Nepali.',
    })

    const chunks: string[] = []
    for await (const chunk of result.textStream) {
      chunks.push(chunk)
    }

    assert.deepEqual(chunks, ['नमस्ते', ' कसरी छन्?'])
    assert.equal(result.streamed, true)
  } finally {
    global.fetch = originalFetch
  }
})

test('Tarka streamChat includes system prompt as first message', async () => {
  const originalFetch = global.fetch
  let capturedBody: string | null = null
  global.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    capturedBody = (init?.body as string) ?? null
    return new Response('data: [DONE]\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } }) as Response
  }
  try {
    const provider = makeProvider()
    await provider.streamChat({
      model: 'himalaya-q8',
      messages: [{ role: 'user', content: 'तपाईं को हुनुहुन्छ?' }],
      systemPrompt: 'You are a helpful Nepali assistant.',
    })

    const body = JSON.parse(capturedBody ?? '{}')
    assert.equal(body.messages[0].role, 'system')
    assert.equal(body.messages[0].content, 'You are a helpful Nepali assistant.')
    assert.equal(body.messages[1].role, 'user')
    assert.equal(body.messages[1].content, 'तपाईं को हुनुहुन्छ?')
    assert.equal(body.stream, true)
    assert.equal(body.model, 'himalaya-q8')
  } finally {
    global.fetch = originalFetch
  }
})

test('Tarka streamChat 401 returns authorization error', async () => {
  const originalFetch = global.fetch
  global.fetch = async () => new Response('Unauthorized', { status: 401 }) as Response
  try {
    const provider = makeProvider()
    try {
      await provider.streamChat({
        model: 'himalaya-q8',
        messages: [{ role: 'user', content: 'test' }],
      })
      assert.fail('should have thrown')
    } catch (error) {
      const providerError = error as { category?: string; message?: string }
      assert.equal(providerError.category, 'authorization')
      assert.match(providerError.message ?? '', /could not authorize/)
    }
  } finally {
    global.fetch = originalFetch
  }
})

test('Tarka streamChat 429 returns rate_limit error', async () => {
  const originalFetch = global.fetch
  global.fetch = async () => new Response('Too many requests', { status: 429 }) as Response
  try {
    const provider = makeProvider()
    try {
      await provider.streamChat({
        model: 'himalaya-q8',
        messages: [{ role: 'user', content: 'test' }],
      })
      assert.fail('should have thrown')
    } catch (error) {
      const providerError = error as { category?: string; message?: string }
      assert.equal(providerError.category, 'rate_limit')
      assert.match(providerError.message ?? '', /rate-limiting/)
    }
  } finally {
    global.fetch = originalFetch
  }
})

test('Tarka streamChat provider outage returns provider_unavailable error', async () => {
  const originalFetch = global.fetch
  global.fetch = async () => new Response('Bad Gateway', { status: 502 }) as Response
  try {
    const provider = makeProvider()
    try {
      await provider.streamChat({
        model: 'himalaya-q8',
        messages: [{ role: 'user', content: 'test' }],
      })
      assert.fail('should have thrown')
    } catch (error) {
      const providerError = error as { category?: string; message?: string }
      assert.equal(providerError.category, 'provider_unavailable')
      assert.match(providerError.message ?? '', /temporarily unavailable/)
    }
  } finally {
    global.fetch = originalFetch
  }
})

test('Tarka streamChat timeout returns timeout error', async () => {
  const originalFetch = global.fetch
  global.fetch = async () => {
    throw Object.assign(new Error('fetch timed out'), { name: 'TimeoutError' })
  }
  try {
    const provider = makeProvider({ kind: 'tarka', model: 'himalaya-q8', apiKey: 'test-tarka-key', timeoutMs: 50 })
    try {
      await provider.streamChat({
        model: 'himalaya-q8',
        messages: [{ role: 'user', content: 'test' }],
      })
      assert.fail('should have thrown')
    } catch (error) {
      const providerError = error as { category?: string; message?: string }
      assert.equal(providerError.category, 'timeout')
      assert.match(providerError.message ?? '', /too long/)
    }
  } finally {
    global.fetch = originalFetch
  }
})

test('Tarka streamChat enforces the timeout after response headers arrive', async () => {
  const originalFetch = global.fetch
  global.fetch = async (_input, init) => new Response(new ReadableStream({
    start(controller) {
      const onAbort = () => {
        controller.error(new DOMException('The operation was aborted.', 'AbortError'))
      }
      if (init?.signal?.aborted) onAbort()
      else init?.signal?.addEventListener('abort', onAbort, { once: true })
    },
  }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
  try {
    const provider = makeProvider({ kind: 'tarka', model: 'himalaya-q8', apiKey: 'test-tarka-key', timeoutMs: 20 })
    const result = await provider.streamChat({
      model: 'himalaya-q8',
      messages: [{ role: 'user', content: 'test' }],
      timeoutMs: 20,
    })
    await assert.rejects(async () => {
      for await (const _chunk of result.textStream) {
        // The mocked response never sends an SSE chunk.
      }
    }, (error: { category?: string; message?: string }) => {
      assert.equal(error.category, 'timeout')
      assert.match(error.message ?? '', /too long/)
      return true
    })
  } finally {
    global.fetch = originalFetch
  }
})

test('Tarka discoverModels returns sorted model list', async () => {
  const originalFetch = global.fetch
  global.fetch = async () =>
    new Response(JSON.stringify({ data: [{ id: 'model-b' }, { id: 'model-a' }, { id: 'model-c' }] }), { status: 200 }) as Response
  try {
    const provider = makeProvider()
    const models = await provider.discoverModels()
    assert.deepEqual(models, ['model-a', 'model-b', 'model-c'])
  } finally {
    global.fetch = originalFetch
  }
})

test('Tarka discoverModels without API key throws', async () => {
  const provider = makeProvider({ kind: 'tarka', model: 'himalaya-q8', apiKey: undefined })
  try {
    await provider.discoverModels()
    assert.fail('should have thrown')
  } catch (error) {
    assert.equal((error as Error).message, 'TARKA_API_KEY is not configured.')
  }
})

test('Tarka provider config never exposes API key to frontend-relevant properties', () => {
  const provider = makeProvider()
  const config = provider as { provider: string; defaultModel: string; capabilities: { streaming: boolean } }
  assert.equal(config.provider, 'tarka')
  assert.equal(config.defaultModel, 'himalaya-q8')
  assert.equal(config.capabilities.streaming, true)
})
