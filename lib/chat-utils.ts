export const messageIdPattern = /^[A-Za-z0-9_-]{8,128}$/

export function extractUserPrompt(message: unknown): string | null {
  if (typeof message !== 'object' || message === null) return null

  const candidate = message as { role?: unknown; parts?: unknown }
  if (candidate.role !== 'user' || !Array.isArray(candidate.parts)) return null

  const text = candidate.parts
    .filter((part): part is { type: 'text'; text: string } => (
      typeof part === 'object' && part !== null &&
      'type' in part && part.type === 'text' &&
      'text' in part && typeof part.text === 'string'
    ))
    .map((part) => part.text)
    .join('')
    .trim()

  return text || null
}

function getProviderErrorDetails(error: unknown) {
  const value = typeof error === 'object' && error !== null
    ? error as { name?: unknown; status?: unknown; statusCode?: unknown; code?: unknown; message?: unknown; data?: unknown }
    : {}
  const data = typeof value.data === 'object' && value.data !== null ? value.data as Record<string, unknown> : {}
  const nested = typeof data.error === 'object' && data.error !== null ? data.error as Record<string, unknown> : data
  const code = String(nested.code ?? value.code ?? '')
  const diagnosticText = `${code} ${String(nested.message ?? value.message ?? '')}`.toLowerCase()

  return {
    name: value.name,
    status: Number(value.statusCode ?? value.status),
    isAccountLimit: /quota|billing|credit_balance|insufficient_funds/.test(diagnosticText),
  }
}

export function getSafeGenerationError(error: unknown, providerName = 'The AI provider'): string {
  const details = getProviderErrorDetails(error)

  if (details.name === 'TimeoutError' || details.name === 'AbortError') {
    return 'That response took too long. Please try again.'
  }
  if (details.status === 429 && details.isAccountLimit) {
    return `${providerName} has reached its current credit or usage limit. Check billing or quota settings and try again.`
  }
  if (details.status === 429) {
    return `${providerName} is rate-limiting requests right now. Please wait a moment and try again.`
  }
  if (details.status === 401 || details.status === 403) {
    return `${providerName} could not authorize this request. Check the server-side API key configuration.`
  }
  if (details.status >= 500) {
    return `${providerName} is temporarily unavailable. Please try again shortly.`
  }
  return 'The response could not be completed. Please try again.'
}

export function getGenerationErrorCategory(error: unknown): string {
  const details = getProviderErrorDetails(error)

  if (details.name === 'TimeoutError' || details.name === 'AbortError') return 'timeout'
  if (details.status === 429 && details.isAccountLimit) return 'account_limit'
  if (details.status === 429) return 'rate_limit'
  if (details.status === 401 || details.status === 403) return 'authorization'
  if (details.status >= 500) return 'provider_unavailable'
  return 'provider_error'
}
