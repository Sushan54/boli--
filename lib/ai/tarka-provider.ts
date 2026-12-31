import type {
  AIProvider,
  ChatMessage,
  ModelCapabilities,
  ProviderCallContext,
  ProviderConfig,
  ProviderError,
  ProviderHealth,
  StreamResult,
} from './provider'

const DEFAULT_BASE_URL = 'https://tarka.rest/v1'
const DEFAULT_MODEL = 'himalaya-q8'
const DEFAULT_TIMEOUT_MS = 60_000
const DEFAULT_MAX_OUTPUT_TOKENS = 3000

/** Classify a raw Tarka HTTP error into a safe provider error without leaking secrets. */
function classifyTarkaError(error: unknown): ProviderError {
  const value = typeof error === 'object' && error !== null ? error : {}
  const statusCode = Number(
    (value as { status?: unknown; statusCode?: unknown }).status ??
      (value as { status?: unknown; statusCode?: unknown }).statusCode ??
      0,
  )
  const name = String((value as { name?: unknown }).name ?? '')
  const message = String((value as { message?: unknown }).message ?? '')
  const diagnosticText = `${name} ${message}`.toLowerCase()
  const retryAfter = Number((value as { retryAfter?: unknown }).retryAfter ?? 0)

  if (name === 'TimeoutError' || name === 'AbortError' || /timeout|timed out/.test(diagnosticText)) {
    return { category: 'timeout', message: 'The Tarka AI provider took too long to respond. Please try again.', retryAfterSeconds: retryAfter || undefined }
  }
  if (statusCode === 429 || /rate.limit|too many requests/.test(diagnosticText)) {
    return { category: 'rate_limit', message: 'The Tarka AI provider is rate-limiting requests right now. Please wait a moment and try again.', retryAfterSeconds: retryAfter || undefined }
  }
  if (statusCode === 401 || statusCode === 403) {
    return { category: 'authorization', message: 'The Tarka AI provider could not authorize this request. Check the server-side TARKA_API_KEY configuration.' }
  }
  if (statusCode >= 500 || /connection refused|connect econnrefused|fetch failed|network error/.test(diagnosticText)) {
    return { category: 'provider_unavailable', message: 'The Tarka AI provider is temporarily unavailable. Please try again shortly.' }
  }
  return { category: 'provider_error', message: 'The Tarka AI response could not be completed. Please try again.', retryAfterSeconds: retryAfter || undefined }
}

/** Parse Tarka's OpenAI-compatible SSE response, including optional usage frames. */
async function* parseTarkaStream(
  response: Response,
  onUsage: (usage: { inputTokens?: number; outputTokens?: number }) => void,
): AsyncGenerator<string> {
  const reader = response.body?.getReader()
  if (!reader) return
  const decoder = new TextDecoder()
  let buffer = ''

  function* parseFrames(): Generator<string> {
    buffer = buffer.replace(/\r\n/g, '\n')
    let separatorIndex: number
    while ((separatorIndex = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, separatorIndex)
      buffer = buffer.slice(separatorIndex + 2)
      const data = frame.split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n')
      if (data) yield data
    }
  }

  try {
    while (true) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done })
      if (done && buffer && !buffer.endsWith('\n\n')) buffer += '\n\n'
      for (const payload of parseFrames()) {
        if (payload === '[DONE]') return
        try {
          const parsed = JSON.parse(payload)
          const content = parsed.choices?.[0]?.delta?.content
          if (typeof content === 'string') yield content
          const promptTokens = Number(parsed.usage?.prompt_tokens)
          const completionTokens = Number(parsed.usage?.completion_tokens)
          if (Number.isFinite(promptTokens) || Number.isFinite(completionTokens)) {
            onUsage({
              inputTokens: Number.isFinite(promptTokens) ? promptTokens : undefined,
              outputTokens: Number.isFinite(completionTokens) ? completionTokens : undefined,
            })
          }
        } catch {
          // Ignore malformed SSE data lines.
        }
      }
      if (done) break
    }
  } finally {
    reader.releaseLock()
  }
}

export class TarkaProvider implements AIProvider {
  readonly provider = 'tarka'
  readonly defaultModel = DEFAULT_MODEL
  readonly capabilities: ModelCapabilities = {
    streaming: true,
    systemPrompt: true,
    maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  }

  constructor(private config: ProviderConfig, private context?: ProviderCallContext) {}

  private baseUrl(): string {
    return (this.config.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '')
  }

  private modelId(model: string): string {
    return model || this.defaultModel
  }

  private apiKey(): string | undefined {
    return this.config.apiKey ?? process.env.TARKA_API_KEY
  }

  private async fetchTarka(path: string, init?: RequestInit): Promise<Response> {
    const headers: Record<string, string> = {}
    const apiKey = this.apiKey()
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`
    if (init?.headers) {
      const existing = init.headers as HeadersInit
      if (existing instanceof Headers) {
        existing.forEach((value, key) => { headers[key] = value })
      } else if (Array.isArray(existing)) {
        for (const [key, value] of existing) headers[key] = value
      } else {
        Object.assign(headers, existing)
      }
    }
    return fetch(`${this.baseUrl()}${path}`, { ...init, headers })
  }

  /** Real authenticated health check: query the Tarka model list and confirm the target model is available. */
  async health(model?: string): Promise<ProviderHealth> {
    const start = Date.now()
    try {
      const target = model ?? this.defaultModel
      const apiKey = this.apiKey()
      if (!apiKey) {
        return { ok: false, provider: this.provider, model: target, error: 'Server-side TARKA_API_KEY is not configured.' }
      }
      const res = await this.fetchTarka('/models', { method: 'GET' })
      if (!res.ok) {
        return { ok: false, provider: this.provider, model: target, latencyMs: Date.now() - start, error: `Tarka models endpoint returned ${res.status}` }
      }
      const data = await res.json() as { data?: Array<{ id?: string }> }
      const modelIds: string[] = []
      for (const m of data.data ?? []) {
        if (m.id) modelIds.push(m.id)
      }
      const hasModel = modelIds.includes(target)
      if (!hasModel) {
        const suggested = modelIds.find((modelId) => modelId.split('-')[0] === target.split('-')[0])
        const hint = suggested ? ` Did you mean '${suggested}'?` : ''
        return { ok: false, provider: this.provider, model: target, latencyMs: Date.now() - start, error: `Model '${target}' not found in Tarka.${hint}` }
      }
      return { ok: true, provider: this.provider, model: target, latencyMs: Date.now() - start }
    } catch (error) {
      return { ok: false, provider: this.provider, model: model ?? this.defaultModel, latencyMs: Date.now() - start, error: String(error) }
    }
  }

  /** Discover available models from the authenticated Tarka account. */
  async discoverModels(): Promise<string[]> {
    const apiKey = this.apiKey()
    if (!apiKey) throw new Error('TARKA_API_KEY is not configured.')
    const res = await this.fetchTarka('/models', { method: 'GET' })
    if (!res.ok) throw classifyTarkaError({ status: res.status, message: `Tarka models endpoint returned ${res.status}` })
    const data = await res.json() as { data?: Array<{ id?: string }> }
    const ids: string[] = []
    for (const m of data.data ?? []) {
      if (m.id) ids.push(m.id)
    }
    return ids.sort()
  }

  async streamChat(params: {
    model: string
    messages: ChatMessage[]
    systemPrompt?: string
    maxOutputTokens?: number
    timeoutMs?: number
    signal?: AbortSignal
  }): Promise<StreamResult> {
    const modelId = this.modelId(params.model)
    const timeoutMs = params.timeoutMs ?? this.capabilities.timeoutMs ?? DEFAULT_TIMEOUT_MS
    const apiKey = this.apiKey()
    if (!apiKey) {
      return Promise.reject(classifyTarkaError({ status: 401, message: 'TARKA_API_KEY is not configured.' }))
    }

    const messages = [...params.messages]
    if (params.systemPrompt && messages[0]?.role !== 'system') {
      messages.unshift({ role: 'system', content: params.systemPrompt })
    }

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
    if (params.signal) {
      params.signal.addEventListener('abort', () => controller.abort(), { once: true })
    }

    const usageContainer: { usage?: { inputTokens?: number; outputTokens?: number } } = {}
    let streaming = false
    try {
      const res = await this.fetchTarka('/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelId,
          messages: messages.map((m) => ({ role: m.role, content: m.content })),
          stream: true,
          ...(params.maxOutputTokens ? { max_tokens: params.maxOutputTokens } : {}),
        }),
        signal: controller.signal,
      })

      if (!res.ok) {
        const body = await res.text().catch(() => '')
        throw classifyTarkaError({ status: res.status, message: body })
      }

      const textStream = (async function* (): AsyncGenerator<string> {
        try {
          for await (const chunk of parseTarkaStream(res, (usage) => {
            usageContainer.usage = usage
          })) {
            yield chunk
          }
        } catch (error) {
          if (error instanceof Error && error.name === 'AbortError') {
            throw classifyTarkaError({ name: 'TimeoutError', message: 'Request timed out' })
          }
          if (typeof error === 'object' && error !== null && 'category' in error) throw error
          throw classifyTarkaError(error)
        } finally {
          clearTimeout(timeoutId)
        }
      })()

      streaming = true
      return {
        textStream,
        get usage() {
          return usageContainer.usage
        },
        streamed: true,
      }
    } catch (error) {
      clearTimeout(timeoutId)
      if (error instanceof Error && error.name === 'AbortError') {
        throw classifyTarkaError({ name: 'TimeoutError', message: 'Request timed out' })
      }
      // If already a ProviderError, re-throw directly (don't double-classify).
      if (typeof error === 'object' && error !== null && 'category' in error) {
        throw error
      }
      throw classifyTarkaError(error)
    } finally {
      if (!streaming) clearTimeout(timeoutId)
    }
  }

  normalizeError(error: unknown): ProviderError {
    return classifyTarkaError(error)
  }
}
