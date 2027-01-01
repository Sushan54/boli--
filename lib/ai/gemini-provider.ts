import { google } from '@ai-sdk/google'
import { streamText, type LanguageModel } from 'ai'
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

/**
 * Currently supported Google Gemini models for BOLI AI.
 *
 * Verified against the official Gemini API model documentation on 2026-12-21.
 * The Gemini 2.5 Flash family is the primary "Flash" tier currently announced
 * by Google; older 1.5-flash IDs are intentionally NOT listed here because
 * Google announced end-of-support for them.
 *
 * To change the default, set GEMINI_MODEL in the server environment.
 */
export const AVAILABLE_GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
] as const

export type GeminiModelId = (typeof AVAILABLE_GEMINI_MODELS)[number]

const DEFAULT_MODEL: GeminiModelId = 'gemini-2.5-flash'
const DEFAULT_TIMEOUT_MS = 60_000
const DEFAULT_MAX_OUTPUT_TOKENS = 3000

/** Map a raw Google AI SDK / HTTP error into a safe, category-tagged error. */
function classifyGeminiError(error: unknown): ProviderError {
  const value = typeof error === 'object' && error !== null ? error : {}
  const statusCode = Number(
    (value as { statusCode?: unknown; status?: unknown }).statusCode ??
      (value as { statusCode?: unknown; status?: unknown }).status ??
      0,
  )
  const name = String((value as { name?: unknown }).name ?? '')
  const valueData = typeof (value as { data?: unknown }).data === 'object' && (value as { data?: unknown }).data !== null
    ? (value as { data?: unknown }).data as Record<string, unknown>
    : {}
  const nested = typeof valueData.error === 'object' && valueData.error !== null ? valueData.error : valueData
  const code = String((nested as { code?: unknown }).code ?? '')
  const message = String((nested as { message?: unknown }).message ?? (value as { message?: unknown }).message ?? '')
  const diagnosticText = `${code} ${message}`.toLowerCase()
  const isAccountLimit = /quota|billing|credit_balance|insufficient_funds|resource_exhausted/.test(diagnosticText)
  const retryAfter = Number((value as { retryAfter?: unknown }).retryAfter ?? 0)

  if (name === 'TimeoutError' || name === 'AbortError') {
    return { category: 'timeout', message: 'That response took too long. Please try again.', retryAfterSeconds: retryAfter || undefined }
  }
  if (statusCode === 429 && isAccountLimit) {
    return { category: 'account_limit', message: 'The AI provider has reached its current credit or usage limit. Check billing or quota settings and try again.', retryAfterSeconds: retryAfter || undefined }
  }
  if (statusCode === 429) {
    return { category: 'rate_limit', message: 'The AI provider is rate-limiting requests right now. Please wait a moment and try again.', retryAfterSeconds: retryAfter || undefined }
  }
  if (statusCode === 401 || statusCode === 403) {
    return { category: 'authorization', message: 'The AI provider could not authorize this request. Check the server-side GEMINI_API_KEY configuration.' }
  }
  if (statusCode >= 500) {
    return { category: 'provider_unavailable', message: 'The AI provider is temporarily unavailable. Please try again shortly.' }
  }
  return { category: 'provider_error', message: 'The response could not be completed. Please try again.', retryAfterSeconds: retryAfter || undefined }
}

export class GeminiProvider implements AIProvider {
  readonly provider = 'gemini'
  readonly defaultModel = DEFAULT_MODEL
  readonly capabilities: ModelCapabilities = {
    streaming: true,
    systemPrompt: true,
    maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  }

  private model: LanguageModel | null = null
  private resolvedModelId: string | null = null

  constructor(private config: ProviderConfig, private context?: ProviderCallContext) {}

  /** Resolve the Google AI SDK model handle, caching it for the default model. */
  private ensureModel(modelId: string): LanguageModel {
    if (this.model && this.resolvedModelId === modelId) return this.model
    const apiKey = this.config.apiKey ?? process.env.GEMINI_API_KEY
    if (apiKey && !process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
      process.env.GOOGLE_GENERATIVE_AI_API_KEY = apiKey
    }
    this.model = google(modelId)
    this.resolvedModelId = modelId
    return this.model
  }

  async health(model?: string): Promise<ProviderHealth> {
    const start = Date.now()
    try {
      const target = model ?? this.defaultModel
      if (!(this.config.apiKey ?? process.env.GEMINI_API_KEY)) {
        return { ok: false, provider: this.provider, model: target, error: 'Server-side Gemini API key is not configured.' }
      }
      // A lightweight check: attempt to construct the model handle. The real
      // authorization surface is exercised on first generation.
      this.ensureModel(target)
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
    const modelId = params.model ?? this.defaultModel
    const model = this.ensureModel(modelId)

    const aiMessages = params.messages.map((message) => ({
      role: message.role as 'user' | 'assistant' | 'system',
      content: message.content,
    }))

    const result = streamText({
      model,
      messages: aiMessages,
      ...(params.systemPrompt ? { system: params.systemPrompt } : {}),
      ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
      ...(params.timeoutMs ? { timeout: params.timeoutMs } : {}),
      ...(params.signal ? { abortSignal: params.signal } : {}),
    })

    const usageContainer: { usage?: { inputTokens?: number; outputTokens?: number } } = {}

    const textStream = (async function* () {
      for await (const chunk of result.textStream) {
        yield chunk
      }
      const usage = await result.usage
      if (usage) {
        usageContainer.usage = { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens }
      }
    })()

    return {
      textStream,
      get usage() {
        return usageContainer.usage
      },
      streamed: true,
    }
  }

  normalizeError(error: unknown): ProviderError {
    return classifyGeminiError(error)
  }
}