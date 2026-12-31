import { isValidVoiceWav } from './voice-utils'

export type VoiceLanguage = 'auto' | 'ne' | 'en'
export type SpeechVoice = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Aoede' | 'Leda'

export const GEMINI_SPEECH_VOICES: SpeechVoice[] = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Aoede', 'Leda']

export class VoiceServiceError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = 'VoiceServiceError'
  }
}

function getGeminiKey() {
  return process.env.GEMINI_API_KEY
}

function getTarkaKey() {
  return process.env.TARKA_API_KEY
}

function getGeminiModel() {
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash'
  return /^[a-zA-Z0-9._-]+$/.test(model) ? model : 'gemini-2.5-flash'
}

function isProviderResponseError(status: number) {
  return new VoiceServiceError(
    status === 401 || status === 403
      ? 'Voice provider access is not enabled for this account.'
      : status === 429
        ? 'Voice requests are temporarily rate-limited. Please try again shortly.'
        : status >= 500
          ? 'The voice provider is temporarily unavailable.'
          : 'The voice request could not be completed.',
    status === 401 || status === 403 ? 503 : status === 429 ? 429 : 502,
  )
}

async function transcribeWithTarka(audio: Buffer, language: VoiceLanguage) {
  const form = new FormData()
  form.set('file', new File([audio], 'boli-voice.wav', { type: 'audio/wav' }))
  form.set('model', process.env.TARKA_STT_MODEL || 'whisper-large-v3')
  form.set('response_format', 'json')
  if (language !== 'auto') form.set('language', language)

  const response = await fetch('https://tarka.rest/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${getTarkaKey()}` },
    body: form,
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok) throw isProviderResponseError(response.status)
  const result = await response.json() as { text?: unknown }
  if (typeof result.text !== 'string' || !result.text.trim()) {
    throw new VoiceServiceError('No speech was recognized. Try again in a quieter place.', 422)
  }
  return result.text.trim()
}

async function transcribeWithGemini(audio: Buffer, language: VoiceLanguage) {
  const languageInstruction = language === 'ne'
    ? 'The speaker is speaking Nepali. Transcribe it in Devanagari.'
    : language === 'en'
      ? 'The speaker is speaking English. Transcribe it in English.'
      : 'Detect whether the speaker is using Nepali, English, or both. Preserve code-switching and use Devanagari for Nepali.'
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(getGeminiModel())}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': getGeminiKey() || '' },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: `${languageInstruction} Transcribe only the spoken words. Do not answer, translate, summarize, or add labels.` },
            { inline_data: { mime_type: 'audio/wav', data: audio.toString('base64') } },
          ],
        }],
        generationConfig: { temperature: 0, maxOutputTokens: 2048 },
      }),
      signal: AbortSignal.timeout(60_000),
    },
  )
  if (!response.ok) throw isProviderResponseError(response.status)
  const result = await response.json() as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
  }
  const transcript = result.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('')
    .trim()
  if (!transcript) throw new VoiceServiceError('No speech was recognized. Try again in a quieter place.', 422)
  return transcript
}

export async function transcribeVoice(audio: Buffer, language: VoiceLanguage) {
  if (!isValidVoiceWav(audio)) {
    throw new VoiceServiceError('Audio must be a valid mono 16 kHz PCM WAV recording.', 400)
  }

  const providers = [
    ...(getTarkaKey() ? ['tarka' as const] : []),
    ...(getGeminiKey() ? ['gemini' as const] : []),
  ]
  if (providers.length === 0) {
    throw new VoiceServiceError('Voice transcription is not configured. Add TARKA_API_KEY or GEMINI_API_KEY on the server.', 503)
  }

  let lastError: unknown
  for (const provider of providers) {
    try {
      const text = provider === 'tarka'
        ? await transcribeWithTarka(audio, language)
        : await transcribeWithGemini(audio, language)
      return { text, provider }
    } catch (error) {
      lastError = error
      if (error instanceof VoiceServiceError && error.status === 422) throw error
    }
  }
  throw lastError instanceof VoiceServiceError
    ? lastError
    : new VoiceServiceError('Voice transcription could not reach a configured provider. Check your connection and try again.', 502)
}

async function speechWithTarka(text: string) {
  const response = await fetch('https://tarka.rest/v1/audio/speech', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${getTarkaKey()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: process.env.TARKA_TTS_MODEL || 'sakhiya-laya-bi',
      input: text,
      voice: 'default',
      response_format: 'wav',
    }),
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok) throw isProviderResponseError(response.status)
  const audio = Buffer.from(await response.arrayBuffer())
  if (audio.length < 44 || audio.toString('ascii', 0, 4) !== 'RIFF' || audio.toString('ascii', 8, 12) !== 'WAVE') {
    throw new VoiceServiceError('The speech provider returned an unsupported audio format.', 502)
  }
  return audio
}

async function speechWithGemini(text: string, voice: SpeechVoice) {
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': getGeminiKey() || '' },
    body: JSON.stringify({
      model: 'gemini-3.8-flash-lite-tts',
      input: [{
        type: 'user_input',
        content: [{
          type: 'text',
          text,
          annotations: [{
            type: 'speech_metadata',
            style: 'Speak naturally and clearly in a warm, calm conversational tone.',
          }],
        }],
      }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice }] },
    }),
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok) throw isProviderResponseError(response.status)

  const result = await response.json() as {
    output_audio?: { data?: unknown; mime_type?: unknown }
    steps?: Array<{ content?: Array<{ type?: string; data?: unknown; mime_type?: unknown }> }>
  }
  let audioData: string | undefined
  let audioMimeType: string | undefined
  if (typeof result.output_audio?.data === 'string') {
    audioData = result.output_audio.data
    audioMimeType = typeof result.output_audio.mime_type === 'string' ? result.output_audio.mime_type : undefined
  } else {
    for (const step of [...(result.steps ?? [])].reverse()) {
      const output = step.content?.find((part) => part.type === 'audio' && typeof part.data === 'string')
      if (output && typeof output.data === 'string') {
        audioData = output.data
        audioMimeType = typeof output.mime_type === 'string' ? output.mime_type : undefined
        break
      }
    }
  }
  if (!audioData) {
    throw new VoiceServiceError('The speech provider did not return audio. Try again.', 502)
  }
  const audio = Buffer.from(audioData, 'base64')
  const mimeType = audioMimeType || ''
  if (
    audio.length < 44 ||
    audio.toString('ascii', 0, 4) !== 'RIFF' ||
    audio.toString('ascii', 8, 12) !== 'WAVE' ||
    (mimeType && !mimeType.startsWith('audio/wav'))
  ) {
    throw new VoiceServiceError('The speech provider returned an unsupported audio format.', 502)
  }
  return audio
}

export async function synthesizeSpeech(text: string, voice: SpeechVoice) {
  const providers = [
    ...(getTarkaKey() ? ['tarka' as const] : []),
    ...(getGeminiKey() ? ['gemini' as const] : []),
  ]
  if (providers.length === 0) {
    throw new VoiceServiceError('Speech playback is not configured. Add TARKA_API_KEY or GEMINI_API_KEY on the server.', 503)
  }

  let lastError: unknown
  for (const provider of providers) {
    try {
      const audio = provider === 'tarka'
        ? await speechWithTarka(text)
        : await speechWithGemini(text, voice)
      return { audio, provider }
    } catch (error) {
      lastError = error
    }
  }
  throw lastError instanceof VoiceServiceError
    ? lastError
    : new VoiceServiceError('Speech playback could not reach a configured provider. Check your connection and try again.', 502)
}
