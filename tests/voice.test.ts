import assert from 'node:assert/strict'
import test from 'node:test'
import { synthesizeSpeech, transcribeVoice } from '../lib/voice-provider'

function wavBuffer() {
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
  return wav
}

async function withEnvironment(
  values: Record<string, string | undefined>,
  run: () => Promise<void>,
) {
  const original = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]))
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  try {
    await run()
  } finally {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

test('Tarka transcription sends audio using the documented multipart fields and Nepali hint', async () => {
  const originalFetch = global.fetch
  try {
    await withEnvironment({
      TARKA_API_KEY: 'test-tarka-key',
      TARKA_STT_MODEL: 'whisper-large-v3',
      GEMINI_API_KEY: undefined,
    }, async () => {
      global.fetch = async (input, init) => {
        assert.equal(String(input), 'https://tarka.rest/v1/audio/transcriptions')
        assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer test-tarka-key')
        const form = init?.body as FormData
        assert.equal(form.get('model'), 'whisper-large-v3')
        assert.equal(form.get('language'), 'ne')
        assert.equal(form.get('response_format'), 'json')
        assert.ok(form.get('file') instanceof File)
        return Response.json({ text: 'नमस्ते, तपाईंलाई कस्तो छ?' })
      }

      const result = await transcribeVoice(wavBuffer(), 'ne')
      assert.deepEqual(result, { text: 'नमस्ते, तपाईंलाई कस्तो छ?', provider: 'tarka' })
    })
  } finally {
    global.fetch = originalFetch
  }
})

test('Tarka utility failure falls back to Gemini audio understanding without exposing the key', async () => {
  const originalFetch = global.fetch
  const requests: Array<{ url: string; headers: Headers; body?: Record<string, unknown> }> = []
  try {
    await withEnvironment({
      TARKA_API_KEY: 'test-tarka-key',
      GEMINI_API_KEY: 'test-gemini-key',
    }, async () => {
      global.fetch = async (input, init) => {
        const url = String(input)
        const headers = new Headers(init?.headers)
        requests.push({
          url,
          headers,
          body: typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : undefined,
        })
        if (url.startsWith('https://tarka.rest/')) return new Response('not enabled', { status: 403 })
        return Response.json({
          candidates: [{ content: { parts: [{ text: 'Hello, BOLI.' }] } }],
        })
      }

      const result = await transcribeVoice(wavBuffer(), 'en')
      assert.deepEqual(result, { text: 'Hello, BOLI.', provider: 'gemini' })
    })
  } finally {
    global.fetch = originalFetch
  }

  assert.equal(requests.length, 2)
  assert.equal(requests[1].headers.get('x-goog-api-key'), 'test-gemini-key')
  const parts = requests[1].body?.contents as Array<{ parts: Array<Record<string, unknown>> }>
  assert.equal((parts[0].parts[1].inline_data as { mime_type: string }).mime_type, 'audio/wav')
  assert.match(String(parts[0].parts[0].text), /English/)
})

test('Tarka speech returns its WAV and uses the configured bilingual model', async () => {
  const originalFetch = global.fetch
  try {
    await withEnvironment({
      TARKA_API_KEY: 'test-tarka-key',
      TARKA_TTS_MODEL: 'sakhiya-laya-bi',
      GEMINI_API_KEY: 'test-gemini-key',
    }, async () => {
      global.fetch = async (input, init) => {
        assert.equal(String(input), 'https://tarka.rest/v1/audio/speech')
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>
        assert.equal(body.model, 'sakhiya-laya-bi')
        assert.equal(body.voice, 'default')
        assert.equal(body.response_format, 'wav')
        return new Response(wavBuffer(), { headers: { 'Content-Type': 'audio/wav' } })
      }
      const result = await synthesizeSpeech('नमस्ते, hello.', 'Kore')
      assert.equal(result.provider, 'tarka')
      assert.deepEqual(result.audio, wavBuffer())
    })
  } finally {
    global.fetch = originalFetch
  }
})

test('Gemini speech requests a supported voice and returns WAV audio', async () => {
  const originalFetch = global.fetch
  let captured: Record<string, unknown> | undefined
  try {
    await withEnvironment({
      TARKA_API_KEY: undefined,
      GEMINI_API_KEY: 'test-gemini-key',
    }, async () => {
      global.fetch = async (input, init) => {
        assert.equal(String(input), 'https://generativelanguage.googleapis.com/v1beta/interactions')
        captured = JSON.parse(String(init?.body)) as Record<string, unknown>
        return Response.json({
          steps: [{
            type: 'model_output',
            content: [{ type: 'audio', mime_type: 'audio/wav', data: wavBuffer().toString('base64') }],
          }],
        })
      }
      const result = await synthesizeSpeech('नमस्ते, hello.', 'Zephyr')
      assert.equal(result.provider, 'gemini')
      assert.deepEqual(result.audio, wavBuffer())
    })
  } finally {
    global.fetch = originalFetch
  }

  assert.equal(captured?.model, 'gemini-3.8-flash-lite-tts')
  const config = captured?.generation_config as { speech_config: Array<{ voice: string }> }
  assert.equal(config.speech_config[0].voice, 'Zephyr')
})
