export const AVAILABLE_MODELS = [
  { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
  { id: 'google/gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite' },
  { id: 'google/gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
  { id: 'openai/gpt-4o', label: 'GPT-4o' },
  { id: 'openai/gpt-4o-mini', label: 'GPT-4o Mini' },
  { id: 'openai/o3-mini', label: 'O3 Mini' },
] as const

export const DEFAULT_MODEL = AVAILABLE_MODELS[0].id

/** Google Gemini model IDs (Google AI SDK style, without the provider prefix). */
export const GEMINI_MODEL_IDS = AVAILABLE_MODELS
  .filter((model) => model.id.startsWith('google/'))
  .map((model) => model.id.slice('google/'.length)) as readonly string[]

export function isAvailableModel(value: unknown): value is (typeof AVAILABLE_MODELS)[number]['id'] {
  return typeof value === 'string' && AVAILABLE_MODELS.some((model) => model.id === value)
}

export function normalizeModelPreference(value: unknown): (typeof AVAILABLE_MODELS)[number]['id'] {
  return isAvailableModel(value) ? value : DEFAULT_MODEL
}

export function getGeminiModelId(value: unknown): string | null {
  const normalized = normalizeModelPreference(value)
  return normalized.startsWith('google/') ? normalized.slice('google/'.length) : null
}

export function getOpenAIModelId(value: unknown): string | null {
  const normalized = normalizeModelPreference(value)
  return normalized.startsWith('openai/') ? normalized.slice('openai/'.length) : null
}
