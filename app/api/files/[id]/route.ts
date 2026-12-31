import { GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { files } from '@/lib/db/schema'
import { getS3Client } from '@/lib/storage-server'
import { eq, and, isNull } from 'drizzle-orm'

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id } = await params
  if (!id) {
    return NextResponse.json({ error: 'File ID is required' }, { status: 400 })
  }

  try {
    const [fileRecord] = await db
      .select()
      .from(files)
      .where(and(eq(files.id, id), isNull(files.deletedAt)))
      .limit(1)

    if (!fileRecord) {
      return NextResponse.json({ error: 'File not found' }, { status: 404 })
    }

    if (fileRecord.userId !== session.user.id) {
      return NextResponse.json({ error: 'Forbidden: You do not own this file' }, { status: 403 })
    }

    const s3 = getS3Client()
    const bucketName = process.env.NEON_STORAGE_BUCKET_NAME || 'boli-ai-files'

    if (!s3) {
      return NextResponse.json({ error: 'Storage credentials are not configured on the server' }, { status: 503 })
    }

    const response = await s3.send(
      new GetObjectCommand({
        Bucket: bucketName,
        Key: fileRecord.objectKey,
      })
    )

    if (!response.Body) {
      return NextResponse.json({ error: 'File body is empty' }, { status: 404 })
    }

    const byteArray = await response.Body.transformToByteArray()

    return new NextResponse(byteArray, {
      status: 200,
      headers: {
        'Content-Type': fileRecord.mimeType,
        'Content-Disposition': `attachment; filename="${encodeURIComponent(fileRecord.originalName)}"`,
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    console.error('[boli-ai] File retrieval error:', error)
    return NextResponse.json({ error: 'Failed to retrieve file' }, { status: 500 })
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { id } = await params
  if (!id) {
    return NextResponse.json({ error: 'File ID is required' }, { status: 400 })
  }

  try {
    const [fileRecord] = await db
      .select()
      .from(files)
      .where(and(eq(files.id, id), isNull(files.deletedAt)))
      .limit(1)

    if (!fileRecord) {
      return NextResponse.json({ error: 'File not found' }, { status: 404 })
    }

    if (fileRecord.userId !== session.user.id) {
      return NextResponse.json({ error: 'Forbidden: You do not own this file' }, { status: 403 })
    }

    const s3 = getS3Client()
    const bucketName = process.env.NEON_STORAGE_BUCKET_NAME || 'boli-ai-files'

    if (!s3) {
      return NextResponse.json({ error: 'Storage credentials are not configured on the server' }, { status: 503 })
    }

    // 1. Delete from S3 first
    try {
      await s3.send(
        new DeleteObjectCommand({
          Bucket: bucketName,
          Key: fileRecord.objectKey,
        })
      )
    } catch (s3Error) {
      console.error('[boli-ai] S3 deletion error:', s3Error)
      return NextResponse.json({ error: 'Failed to delete object from storage' }, { status: 500 })
    }

    // 2. Mark as deleted or remove from DB
    await db
      .update(files)
      .set({ deletedAt: new Date() })
      .where(eq(files.id, id))

    return NextResponse.json({ success: true, message: 'File deleted successfully' })
  } catch (error) {
    console.error('[boli-ai] File deletion error:', error)
    return NextResponse.json({ error: 'Failed to delete file' }, { status: 500 })
  }
}
