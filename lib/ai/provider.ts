import type { UIMessage } from 'ai'

/** Capabilities advertised by an AI provider. */
export interface ModelCapabilities {
  streaming: boolean
  systemPrompt?: boolean
  maxOutputTokens?: number
  timeoutMs?: number
}

/** A single chat message in provider-neutral form. */
export interface ChatMessage {
  role: 'user' | 'assistant' | 'system'
  content: string
  id?: string
}

/** Result of a streaming generation. */
export interface StreamResult {
  /** Async iterator of text chunks as they arrive. */
  textStream: AsyncIterableIterator<string>
  /** Final token usage, when the provider reports it. */
  usage?: { inputTokens?: number; outputTokens?: number }
  /** Whether the provider actually streamed (false = complete response buffered). */
  streamed: boolean
}

/** Result of a health check against a provider. */
export interface ProviderHealth {
  ok: boolean
  provider: string
  model?: string
  latencyMs?: number
  error?: string
}

/** Error produced by a provider, normalized for safe surfacing to users. */
export interface ProviderError {
  category: 'authorization' | 'rate_limit' | 'account_limit' | 'provider_unavailable' | 'timeout' | 'provider_error'
  message: string
  retryAfterSeconds?: number
}

/** Stable interface every AI provider must implement. */
export interface AIProvider {
  readonly provider: string
  readonly defaultModel: string
  readonly capabilities: ModelCapabilities

  /** Check whether the provider and a specific model are reachable. */
  health(model?: string): Promise<ProviderHealth>

  /** Stream (or buffer) a chat completion. */
  streamChat(params: {
    model: string
    messages: ChatMessage[]
    systemPrompt?: string
    maxOutputTokens?: number
    timeoutMs?: number
    signal?: AbortSignal
  }): Promise<StreamResult>

  /** Normalize a raw provider error into a safe, category-tagged error. */
  normalizeError(error: unknown): ProviderError
}

/** Configuration used to select and wire up a provider. */
export interface ProviderConfig {
  kind: 'ollama' | 'llama-cpp' | 'openai' | 'self-hosted' | 'gemini' | 'tarka'
  baseUrl?: string
  apiKey?: string
  model?: string
  timeoutMs?: number
  maxOutputTokens?: number
  fallback?: ProviderConfig
}

/** Context passed through provider calls for auditing and error boundaries. */
export interface ProviderCallContext {
  userId: string
  conversationId: string
  requestId: string
  preferredLanguage?: string
}
