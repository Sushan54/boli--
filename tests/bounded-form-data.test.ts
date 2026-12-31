import assert from 'node:assert/strict'
import test from 'node:test'
import { parseFormDataWithinLimit, RequestBodyTooLargeError } from '../lib/bounded-form-data'

test('parses multipart form data within the configured request-body limit', async () => {
  const form = new FormData()
  form.set('language', 'ne')
  form.set('audio', new Blob(['small-audio']), 'recording.wav')
  const request = new Request('http://localhost/api/voice/transcribe', {
    method: 'POST',
    body: form,
  })

  const parsed = await parseFormDataWithinLimit(request, 1024)
  assert.equal(parsed.get('language'), 'ne')
  assert.equal((parsed.get('audio') as File).name, 'recording.wav')
})

test('rejects chunked multipart request bodies over the limit before parsing', async () => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(8))
      controller.close()
    },
  })
  const requestOptions: RequestInit & { duplex: 'half' } = {
    method: 'POST',
    headers: { 'Content-Type': 'multipart/form-data; boundary=unused' },
    body,
    duplex: 'half',
  }
  const request = new Request('http://localhost/api/upload', requestOptions)

  await assert.rejects(
    parseFormDataWithinLimit(request, 4),
    RequestBodyTooLargeError,
  )
})
