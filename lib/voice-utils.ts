const SPEECH_CHUNK_BYTES = 3500

export function isValidVoiceWav(buffer: Buffer): boolean {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    return false
  }

  let offset = 12
  let format: number | undefined
  let channels: number | undefined
  let sampleRate: number | undefined
  let bitsPerSample: number | undefined
  let dataSize = 0

  while (offset + 8 <= buffer.length) {
    const chunkName = buffer.toString('ascii', offset, offset + 4)
    const chunkSize = buffer.readUInt32LE(offset + 4)
    const chunkStart = offset + 8
    if (chunkStart + chunkSize > buffer.length) return false

    if (chunkName === 'fmt ' && chunkSize >= 16) {
      format = buffer.readUInt16LE(chunkStart)
      channels = buffer.readUInt16LE(chunkStart + 2)
      sampleRate = buffer.readUInt32LE(chunkStart + 4)
      bitsPerSample = buffer.readUInt16LE(chunkStart + 14)
    } else if (chunkName === 'data') {
      dataSize = chunkSize
    }

    offset = chunkStart + chunkSize + (chunkSize % 2)
  }

  return format === 1 && channels === 1 && sampleRate === 16_000 && bitsPerSample === 16 && dataSize > 0
}

export function splitSpeechText(markdown: string, maxBytes = SPEECH_CHUNK_BYTES): string[] {
  const cleaned = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_~>#|]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim()

  if (!cleaned) return []

  const chunks: string[] = []
  let current = ''
  for (const word of cleaned.split(/(\s+)/)) {
    if (!word) continue
    if (new TextEncoder().encode(current + word).length <= maxBytes) {
      current += word
      continue
    }

    if (current.trim()) chunks.push(current.trim())
    current = ''
    for (const character of word) {
      if (new TextEncoder().encode(current + character).length > maxBytes && current) {
        chunks.push(current.trim())
        current = ''
      }
      current += character
    }
  }
  if (current.trim()) chunks.push(current.trim())
  return chunks
}
