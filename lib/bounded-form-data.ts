export class RequestBodyTooLargeError extends Error {
  constructor() {
    super('Request body exceeds the allowed size.')
    this.name = 'RequestBodyTooLargeError'
  }
}

export async function parseFormDataWithinLimit(request: Request, maxBytes: number): Promise<FormData> {
  const contentLength = Number(request.headers.get('content-length') || 0)
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new RequestBodyTooLargeError()
  }

  const reader = request.body?.getReader()
  if (!reader) throw new TypeError('Request has no body.')

  const chunks: Uint8Array[] = []
  let totalBytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      totalBytes += value.byteLength
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel()
        } finally {
          throw new RequestBodyTooLargeError()
        }
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }

  const body = Buffer.alloc(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }

  const contentType = request.headers.get('content-type')
  if (!contentType) throw new TypeError('Request has no content type.')
  return new Response(body, { headers: { 'Content-Type': contentType } }).formData()
}
