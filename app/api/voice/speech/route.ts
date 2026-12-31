import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { getRateLimitRetryAfter } from '@/lib/api-rate-limit'
import { GEMINI_SPEECH_VOICES, synthesizeSpeech, VoiceServiceError, type SpeechVoice } from '@/lib/voice-provider'
import { splitSpeechText } from '@/lib/voice-utils'

export const maxDuration = 65
const MAX_TEXT_BYTES = 4096

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const retryAfter = await getRateLimitRetryAfter(`voice-speech:${session.user.id}`, 20)
  if (retryAfter) {
    return NextResponse.json(
      { error: 'Speech requests are temporarily rate-limited. Please try again shortly.' },
      { status: 429, headers: { 'Retry-After': String(retryAfter) } },
    )
  }
  if (Number(request.headers.get('content-length') || 0) > 16 * 1024) {
    return NextResponse.json({ error: 'Speech request is too large.' }, { status: 413 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid speech request.' }, { status: 400 })
  }
  const text = typeof body === 'object' && body !== null && 'text' in body && typeof body.text === 'string'
    ? body.text.trim()
    : ''
  const voice = typeof body === 'object' && body !== null && 'voice' in body && typeof body.voice === 'string'
    ? body.voice
    : 'Kore'
  if (!text) return NextResponse.json({ error: 'There is no response text to play.' }, { status: 400 })
  if (new TextEncoder().encode(text).length > MAX_TEXT_BYTES) {
    return NextResponse.json({ error: 'Speech chunks must be 4,096 bytes or shorter.' }, { status: 413 })
  }
  const speakableText = splitSpeechText(text, MAX_TEXT_BYTES).join(' ')
  if (!speakableText) {
    return NextResponse.json({ error: 'This response contains no speakable text.' }, { status: 400 })
  }
  if (!GEMINI_SPEECH_VOICES.includes(voice as SpeechVoice)) {
    return NextResponse.json({ error: 'Choose a supported speech voice.' }, { status: 400 })
  }

  try {
    const result = await synthesizeSpeech(speakableText, voice as SpeechVoice)
    return new Response(new Uint8Array(result.audio), {
      headers: {
        'Cache-Control': 'no-store',
        'Content-Type': 'audio/wav',
        'Content-Length': String(result.audio.length),
        'X-Boli-Voice-Provider': result.provider,
      },
    })
  } catch (error) {
    const status = error instanceof VoiceServiceError ? error.status : 502
    const message = error instanceof VoiceServiceError
      ? error.message
      : 'Speech playback could not reach a configured provider. Check your connection and try again.'
    return NextResponse.json({ error: message }, { status })
  }
}
