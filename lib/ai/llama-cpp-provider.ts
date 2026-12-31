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

const DEFAULT_MODEL = 'sathi-1.7b-ne:q4_0'
const DEFAULT_TIMEOUT_MS = 60_000
const DEFAULT_MAX_OUTPUT_TOKENS = 3000

/** Classify a raw llama.cpp/HTTP error into a safe provider error without leaking secrets. */
function classifyHttpError(error: unknown): ProviderError {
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
    return { category: 'timeout', message: 'The local model took too long to respond. Please try again.', retryAfterSeconds: retryAfter || undefined }
  }
  if (statusCode === 429 || /rate.limit|too many requests/.test(diagnosticText)) {
    return { category: 'rate_limit', message: 'The local inference service is rate-limiting requests. Please wait and try again.', retryAfterSeconds: retryAfter || undefined }
  }
  if (statusCode === 401 || statusCode === 403) {
    return { category: 'authorization', message: 'The local inference service could not authorize this request.' }
  }
  if (statusCode >= 500 || /connection refused|connect econnrefused|fetch failed|network error/.test(diagnosticText)) {
    return { category: 'provider_unavailable', message: 'The local model service is not reachable. Make sure llama.cpp server is running.' }
  }
  return { category: 'provider_error', message: 'The local model response could not be completed. Please try again.', retryAfterSeconds: retryAfter || undefined }
}

/** Parse llama.cpp server-sent events streaming chunks into text chunks. */
async function* parseLlamaCppStream(response: Response): AsyncGenerator<string> {
  const reader = response.body?.getReader()
  if (!reader) return
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let newlineIndex: number
      while ((newlineIndex = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, newlineIndex)
        buffer = buffer.slice(newlineIndex + 2)
        const dataLine = block.split('\n').find((line) => line.startsWith('data: '))
        if (!dataLine) continue
        const payload = dataLine.slice(6).trim()
        if (payload === '[DONE]') return
        try {
          const parsed = JSON.parse(payload)
          const content = parsed.content ?? parsed.choices?.[0]?.text
          if (typeof content === 'string') yield content
        } catch {
          // Ignore malformed SSE data lines.
        }
      }
    }
  } finally {
    reader.releaseLock()
  }
}

export class LlamaCppProvider implements AIProvider {
  readonly provider = 'llama-cpp'
  readonly defaultModel = DEFAULT_MODEL
  readonly capabilities: ModelCapabilities = {
    streaming: true,
    systemPrompt: true,
    maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  }

  constructor(
    private config: ProviderConfig,
    private context?: ProviderCallContext,
  ) {}

  private baseUrl(): string {
    return (this.config.baseUrl || 'http://localhost:8080').replace(/\/+$/, '')
  }

  private modelId(model: string): string {
    return model || this.defaultModel
  }

  async health(model?: string): Promise<ProviderHealth> {
    const start = Date.now()
    try {
      const target = model ?? this.defaultModel
      const res = await fetch(`${this.baseUrl()}/health`, { signal: undefined })
      if (!res.ok) {
        return { ok: false, provider: this.provider, model: target, latencyMs: Date.now() - start, error: `llama.cpp health endpoint returned ${res.status}` }
      }
      return { ok: true, provider: this.provider, model: target, latencyMs: Date.now() - start }
    } catch (error) {
      return { ok: false, provider: this.provider, model: model ?? this.defaultModel, latencyMs: Date.now() - start, error: String(error) }
    }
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

    const messages = [...params.messages]
    if (params.systemPrompt && messages[0]?.role !== 'system') {
      messages.unshift({ role: 'system', content: params.systemPrompt })
    }

    const prompt = messages.map((m) => `${m.role === 'system' ? 'System' : m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n') + '\nAssistant:'

    const controller = new AbortController()
    const timeoutId = params.signal ? undefined : setTimeout(() => controller.abort(), timeoutMs)
    if (params.signal) {
      params.signal.addEventListener('abort', () => controller.abort(), { once: true })
    }

    try {
      const res = await fetch(`${this.baseUrl()}/completion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          stream: true,
          ...(params.maxOutputTokens ? { n_predict: params.maxOutputTokens } : {}),
        }),
        signal: controller.signal,
      })

      if (!res.ok) {
        const body = await res.text().catch(() => '')
        throw classifyHttpError({ status: res.status, message: body })
      }

      const textStream = (async function* (): AsyncGenerator<string> {
        for await (const chunk of parseLlamaCppStream(res)) {
          yield chunk
        }
      })()

      return { textStream, streamed: true }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw classifyHttpError({ name: 'TimeoutError', message: 'Request timed out' })
      }
      throw classifyHttpError(error)
    } finally {
      if (timeoutId) clearTimeout(timeoutId)
    }
  }

  normalizeError(error: unknown): ProviderError {
    return classifyHttpError(error)
  }
}
