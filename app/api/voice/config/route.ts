import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { GEMINI_SPEECH_VOICES } from '@/lib/voice-provider'

export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const provider = process.env.TARKA_API_KEY ? 'tarka' : 'gemini'
  const enabled = Boolean(process.env.TARKA_API_KEY || process.env.GEMINI_API_KEY)
  return NextResponse.json({
    enabled,
    provider,
    voices: provider === 'gemini' ? GEMINI_SPEECH_VOICES : [],
    voiceLabel: !enabled
      ? 'Voice is not configured'
      : provider === 'tarka' ? 'Bilingual Nepali-English voice' : 'Gemini voice',
  }, { headers: { 'Cache-Control': 'no-store' } })
}
