import type { AIProvider, ProviderConfig, ProviderHealth } from './provider'
import { OpenAIProvider } from './openai-provider'
import { GeminiProvider } from './gemini-provider'
import { OllamaProvider } from './ollama-provider'
import { LlamaCppProvider } from './llama-cpp-provider'
import { TarkaProvider } from './tarka-provider'

/** Resolve the active provider from server-side environment, never exposing keys to the client. */
export function resolveProviderConfig(env: Record<string, string | undefined> = process.env): ProviderConfig {
  const geminiConfig: ProviderConfig = {
    kind: 'gemini',
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL || 'gemini-2.5-flash',
    timeoutMs: Number(env.GEMINI_TIMEOUT_MS) || 60_000,
    maxOutputTokens: Number(env.GEMINI_MAX_OUTPUT_TOKENS) || 3000,
  }
  const openAIConfig: ProviderConfig = {
    kind: 'openai',
    apiKey: env.OPENAI_API_KEY,
    model: env.OPENAI_MODEL || 'gpt-4o',
    timeoutMs: 60_000,
    maxOutputTokens: 3000,
  }
  const localConfig: ProviderConfig = {
    kind: 'ollama',
    baseUrl: env.OLLAMA_BASE_URL || env.OLLAMA_URL || 'http://localhost:11434',
    model: env.OLLAMA_MODEL || 'sathi-1.7b-ne:q4_0',
    timeoutMs: 60_000,
    maxOutputTokens: 3000,
    fallback: {
      kind: 'llama-cpp',
      baseUrl: env.LLAMA_CPP_BASE_URL || env.LLAMA_CPP_URL || 'http://localhost:8080',
      model: env.LLAMA_CPP_MODEL || 'sathi-1.7b-ne:q4_0',
      timeoutMs: 60_000,
      maxOutputTokens: 3000,
    },
  }

  if (env.AI_PROVIDER === 'tarka') {
    return {
      kind: 'tarka',
      apiKey: env.TARKA_API_KEY,
      baseUrl: env.TARKA_BASE_URL,
      model: env.TARKA_MODEL || 'himalaya-q8',
      timeoutMs: Number(env.TARKA_TIMEOUT_MS) || 60_000,
      maxOutputTokens: Number(env.TARKA_MAX_OUTPUT_TOKENS) || 3000,
      fallback: env.GEMINI_API_KEY
        ? geminiConfig
        : env.OPENAI_API_KEY ? openAIConfig : undefined,
    }
  }

  if (env.AI_PROVIDER === 'openai') {
    return { ...openAIConfig, fallback: env.GEMINI_API_KEY ? geminiConfig : undefined }
  }

  if (env.AI_PROVIDER === 'gemini' || env.GEMINI_API_KEY) {
    return {
      ...geminiConfig,
      fallback: env.OPENAI_API_KEY ? openAIConfig : undefined,
    }
  }

  return localConfig
}

function buildProvider(kind: ProviderConfig['kind'], config: ProviderConfig): AIProvider {
  switch (kind) {
    case 'ollama':
      return new OllamaProvider(config)
    case 'llama-cpp':
      return new LlamaCppProvider(config)
    case 'openai':
      return new OpenAIProvider(config)
    case 'gemini':
      return new GeminiProvider(config)
    case 'self-hosted':
      return new LlamaCppProvider(config)
    case 'tarka':
      return new TarkaProvider(config)
    default:
      return new OllamaProvider(config)
  }
}

export class ProviderFactory {
  private config: ProviderConfig
  private primary: AIProvider
  private fallback: AIProvider | null = null

  constructor(config?: ProviderConfig) {
    this.config = config ?? resolveProviderConfig()
    this.primary = buildProvider(this.config.kind, this.config)
    if (this.config.fallback) {
      this.fallback = buildProvider(this.config.fallback.kind, this.config.fallback)
    }
  }

  getPrimary(): AIProvider {
    return this.primary
  }

  getFallback(): AIProvider | null {
    return this.fallback
  }

  getConfig(): ProviderConfig {
    return this.config
  }

  async health(model?: string): Promise<{ primary: ProviderHealth; fallback?: ProviderHealth }> {
    const primary = await this.primary.health(model)
    const fallback = this.fallback ? await this.fallback.health(model) : undefined
    return { primary, fallback }
  }
}

let singleton: ProviderFactory | null = null

export function getProviderFactory(config?: ProviderConfig): ProviderFactory {
  if (!singleton || config) {
    singleton = new ProviderFactory(config)
  }
  return singleton
}
