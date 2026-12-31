import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { files } from '@/lib/db/schema'
import { eq, and, isNull } from 'drizzle-orm'

export const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10MB limit

export function validateFileSignature(buffer: Buffer, declaredType: string): boolean {
  if (buffer.length < 4) return false

  // JPEG: FF D8 FF
  if (declaredType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  }
  // PNG: 89 50 4E 47
  if (declaredType === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
  }
  // WebP: RIFF ... WEBP (bytes 0-3 "RIFF", bytes 8-11 "WEBP")
  if (declaredType === 'image/webp') {
    const riff = buffer.toString('ascii', 0, 4) === 'RIFF'
    const webp = buffer.toString('ascii', 8, 12) === 'WEBP'
    return riff && webp
  }
  // PDF: %PDF (25 50 44 46)
  if (declaredType === 'application/pdf') {
    return buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46
  }
  // Plain text: heuristic check for printable UTF-8 characters, no binary null bytes
  if (declaredType === 'text/plain') {
    for (let i = 0; i < Math.min(buffer.length, 1024); i++) {
      if (buffer[i] === 0) return false // null bytes indicate binary/executable
    }
    return true
  }

  return false
}

export function getS3Client() {
  const endpoint = process.env.NEON_STORAGE_ENDPOINT
  const accessKeyId = process.env.NEON_STORAGE_ACCESS_KEY_ID
  const secretAccessKey = process.env.NEON_STORAGE_SECRET_ACCESS_KEY
  const region = process.env.NEON_STORAGE_REGION || 'us-east-1'

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    return null
  }

  return new S3Client({
    endpoint,
    region,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
    forcePathStyle: true,
  })
}
