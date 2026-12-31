import { PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { getRateLimitRetryAfter } from '@/lib/api-rate-limit'
import { auth } from '@/lib/auth'
import { parseFormDataWithinLimit, RequestBodyTooLargeError } from '@/lib/bounded-form-data'
import { db } from '@/lib/db'
import { files } from '@/lib/db/schema'
import { MAX_FILE_SIZE, validateFileSignature, getS3Client } from '@/lib/storage-server'
import { eq } from 'drizzle-orm'
import { randomUUID } from 'crypto'

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain']

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const retryAfter = await getRateLimitRetryAfter(`upload:${session.user.id}`, 20)
  if (retryAfter) {
    return NextResponse.json(
      { error: 'Uploads are temporarily rate-limited. Please try again shortly.' },
      { status: 429, headers: { 'Retry-After': String(retryAfter) } },
    )
  }

  try {
    let formData: FormData
    try {
      formData = await parseFormDataWithinLimit(request, MAX_FILE_SIZE + 32 * 1024)
    } catch (error) {
      const tooLarge = error instanceof RequestBodyTooLargeError
      return NextResponse.json(
        { error: tooLarge ? 'File size exceeds 10MB limit' : 'Invalid file upload' },
        { status: tooLarge ? 413 : 400 },
      )
    }
    const file = formData.get('file') as File | null

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: 'File size exceeds 10MB limit' }, { status: 400 })
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json({ error: 'File type not allowed' }, { status: 400 })
    }

    const arrayBuffer = await file.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)

    if (!validateFileSignature(buffer, file.type)) {
      return NextResponse.json({ error: 'Invalid file signature or corrupted file content' }, { status: 400 })
    }

    const s3 = getS3Client()
    const bucketName = process.env.NEON_STORAGE_BUCKET_NAME || 'boli-ai-files'

    if (!s3) {
      return NextResponse.json({ error: 'Storage credentials are not configured on the server' }, { status: 503 })
    }

    const fileId = randomUUID()
    const safeName = file.name.replace(/[^a-zA-Z0-9.-]/g, '_')
    const objectKey = `${session.user.id}/${fileId}-${safeName}`

    // 1. Upload to S3
    try {
      await s3.send(
        new PutObjectCommand({
          Bucket: bucketName,
          Key: objectKey,
          Body: buffer,
          ContentType: file.type,
        })
      )
    } catch (s3Error) {
      console.error('[boli-ai] S3 upload error:', s3Error)
      return NextResponse.json({ error: 'Failed to upload object to storage' }, { status: 500 })
    }

    // 2. Insert into Database
    try {
      await db.insert(files).values({
        id: fileId,
        userId: session.user.id,
        objectKey,
        originalName: file.name,
        mimeType: file.type,
        size: file.size,
      })
    } catch (dbError) {
      console.error('[boli-ai] Database record insertion error:', dbError)
      // Attempt cleanup of S3 object since DB write failed
      try {
        await s3.send(
          new DeleteObjectCommand({
            Bucket: bucketName,
            Key: objectKey,
          })
        )
      } catch (cleanupError) {
        console.error('[boli-ai] Failed to clean up orphaned S3 object:', cleanupError)
      }
      return NextResponse.json({ error: 'Failed to record file metadata' }, { status: 500 })
    }

    return NextResponse.json({
      success: true,
      fileId,
      originalName: file.name,
      size: file.size,
      mimeType: file.type,
    })
  } catch (error) {
    console.error('[boli-ai] Storage upload handler error:', error)
    return NextResponse.json({ error: 'Failed to process file upload' }, { status: 500 })
  }
}
