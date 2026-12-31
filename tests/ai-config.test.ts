import assert from 'node:assert/strict'
import test from 'node:test'
import { AVAILABLE_MODELS, DEFAULT_MODEL, getOpenAIModelId, isAvailableModel, normalizeModelPreference, getGeminiModelId } from '../lib/ai-models'
import { extractUserPrompt, getGenerationErrorCategory, getSafeGenerationError, messageIdPattern } from '../lib/chat-utils'
import { resolveProviderConfig } from '../lib/ai/provider-factory'
import { isValidVoiceWav, splitSpeechText } from '../lib/voice-utils'

test('only exposes current, server-supported models (Gemini primary, OpenAI fallback)', () => {
  assert.deepEqual(AVAILABLE_MODELS.map(({ id }) => id), [
    'google/gemini-2.5-flash',
    'google/gemini-2.5-flash-lite',
    'google/gemini-2.5-pro',
    'openai/gpt-4o',
    'openai/gpt-4o-mini',
    'openai/o3-mini',
  ])
  assert.equal(DEFAULT_MODEL, 'google/gemini-2.5-flash')
  assert.equal(isAvailableModel('google/gemini-2.5-flash'), true)
  assert.equal(isAvailableModel('openai/gpt-4o'), true)
  assert.equal(isAvailableModel('anthropic/claude-sonnet-5.5'), false)
  assert.equal(normalizeModelPreference('anthropic/claude-sonnet-5.5'), DEFAULT_MODEL)
  assert.equal(getGeminiModelId('google/gemini-2.5-flash'), 'gemini-2.5-flash')
  assert.equal(getOpenAIModelId('openai/gpt-4o'), 'gpt-4o')
})

test('validates IDs and safely extracts Unicode text prompts', () => {
  assert.equal(messageIdPattern.test('bolo_12345678'), true)
  assert.equal(messageIdPattern.test('short'), false)
  assert.equal(extractUserPrompt({ role: 'user', parts: [{ type: 'text', text: '  नमस्ते! Hello 👋  ' }] }), 'नमस्ते! Hello 👋')
  assert.equal(extractUserPrompt({ role: 'assistant', parts: [{ type: 'text', text: 'ignore' }] }), null)
  assert.equal(extractUserPrompt({ role: 'user', parts: [{ type: 'text', text: 17 }] }), null)
  assert.equal(extractUserPrompt({ role: 'user', parts: [] }), null)
})

test('classifies provider failures without exposing upstream details', () => {
  assert.equal(getGenerationErrorCategory({ statusCode: 429 }), 'rate_limit')
  assert.match(getSafeGenerationError({ statusCode: 429, message: 'secret upstream body' }), /rate-limiting/)
  assert.doesNotMatch(getSafeGenerationError({ statusCode: 429, message: 'secret upstream body' }), /secret upstream body/)
  const creditError = { statusCode: 429, data: { error: { code: 'credit_balance_exhausted', message: 'private provider detail' } } }
  assert.equal(getGenerationErrorCategory(creditError), 'account_limit')
  assert.match(getSafeGenerationError(creditError), /credit or usage limit/)
  assert.doesNotMatch(getSafeGenerationError(creditError), /private provider detail/)
  assert.equal(getGenerationErrorCategory({ statusCode: 401 }), 'authorization')
  assert.match(getSafeGenerationError({ name: 'TimeoutError' }), /too long/)
  assert.equal(getGenerationErrorCategory({ statusCode: 503 }), 'provider_unavailable')
})

test('selects Tarka explicitly and retains a configured Gemini fallback', () => {
  const config = resolveProviderConfig({
    AI_PROVIDER: 'tarka',
    TARKA_API_KEY: 'server-only-key',
    TARKA_MODEL: 'himalaya-q8',
    GEMINI_API_KEY: 'gemini-key',
    OPENAI_API_KEY: 'openai-key',
  })

  assert.equal(config.kind, 'tarka')
  assert.equal(config.apiKey, 'server-only-key')
  assert.equal(config.model, 'himalaya-q8')
  assert.equal(config.fallback?.kind, 'gemini')
})

test('respects explicit OpenAI selection and keeps Gemini as fallback', () => {
  const config = resolveProviderConfig({
    AI_PROVIDER: 'openai',
    OPENAI_API_KEY: 'openai-key',
    GEMINI_API_KEY: 'gemini-key',
  })
  assert.equal(config.kind, 'openai')
  assert.equal(config.fallback?.kind, 'gemini')
})

test('accepts only mono 16 kHz PCM WAV recordings for transcription', () => {
  const wav = Buffer.alloc(46)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(38, 4)
  wav.write('WAVE', 8)
  wav.write('fmt ', 12)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(16_000, 24)
  wav.writeUInt32LE(32_000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(2, 40)
  wav.writeInt16LE(128, 44)

  assert.equal(isValidVoiceWav(wav), true)
  wav.writeUInt32LE(44_100, 24)
  assert.equal(isValidVoiceWav(wav), false)
})

test('speech preparation excludes code and keeps Nepali UTF-8 chunks within byte limits', () => {
  const chunks = splitSpeechText(`उत्तर यहाँ छ।\n\n\`\`\`ts\nconst hidden = true\n\`\`\`\n${'नमस्ते '.repeat(30)}`, 120)
  assert.equal(chunks.some((chunk) => chunk.includes('hidden')), false)
  assert.ok(chunks.every((chunk) => new TextEncoder().encode(chunk).length <= 120))
  assert.ok(chunks.every((chunk) => chunk.length > 0))
})
