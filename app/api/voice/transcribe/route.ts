import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { getRateLimitRetryAfter } from '@/lib/api-rate-limit'
import { parseFormDataWithinLimit, RequestBodyTooLargeError } from '@/lib/bounded-form-data'
import { transcribeVoice, VoiceServiceError, type VoiceLanguage } from '@/lib/voice-provider'
import { isValidVoiceWav } from '@/lib/voice-utils'

export const maxDuration = 65
const MAX_AUDIO_BYTES = 10 * 1024 * 1024
const MAX_MULTIPART_BYTES = MAX_AUDIO_BYTES + 32 * 1024

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const retryAfter = await getRateLimitRetryAfter(`voice-transcribe:${session.user.id}`, 10)
  if (retryAfter) {
    return NextResponse.json(
      { error: 'Voice requests are temporarily rate-limited. Please try again shortly.' },
      { status: 429, headers: { 'Retry-After': String(retryAfter) } },
    )
  }
  let form: FormData
  try {
    form = await parseFormDataWithinLimit(request, MAX_MULTIPART_BYTES)
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) {
      return NextResponse.json({ error: 'Voice recording exceeds the 10 MB limit.' }, { status: 413 })
    }
    return NextResponse.json({ error: 'Invalid audio upload.' }, { status: 400 })
  }

  const audioFile = form.get('audio')
  const languageValue = form.get('language')
  const language: VoiceLanguage = languageValue === 'ne' || languageValue === 'en' ? languageValue : 'auto'
  if (!(audioFile instanceof File)) {
    return NextResponse.json({ error: 'Choose a recorded audio file first.' }, { status: 400 })
  }
  if (audioFile.size > MAX_AUDIO_BYTES) {
    return NextResponse.json({ error: 'Voice recording exceeds the 10 MB limit.' }, { status: 413 })
  }
  if (audioFile.type !== 'audio/wav') {
    return NextResponse.json({ error: 'Voice recording must be submitted as WAV audio.' }, { status: 415 })
  }

  const audio = Buffer.from(await audioFile.arrayBuffer())
  if (!isValidVoiceWav(audio)) {
    return NextResponse.json({ error: 'Recording must be valid mono 16 kHz PCM WAV audio.' }, { status: 400 })
  }

  try {
    const result = await transcribeVoice(audio, language)
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    const status = error instanceof VoiceServiceError ? error.status : 502
    const message = error instanceof VoiceServiceError
      ? error.message
      : 'Voice transcription could not reach a configured provider. Check your connection and try again.'
    return NextResponse.json({ error: message }, { status })
  }
}
