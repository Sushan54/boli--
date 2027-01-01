import { and, asc, eq } from 'drizzle-orm'
import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { conversations, messages } from '@/lib/db/schema'
import { getRateLimitRetryAfter } from '@/lib/api-rate-limit'
import { messageIdPattern } from '@/lib/chat-utils'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const retryAfter = await getRateLimitRetryAfter(`conversation-read:${session.user.id}`, 120)
  if (retryAfter) return NextResponse.json({ error: 'Too many requests. Please wait before trying again.' }, { status: 429, headers: { 'Retry-After': String(retryAfter) } })
  const { id } = await params
  if (!messageIdPattern.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const [conversation] = await db.select({ id: conversations.id }).from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, session.user.id))).limit(1)
  if (!conversation) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const history = await db.select({ id: messages.id, role: messages.role, content: messages.content })
    .from(messages).where(and(eq(messages.conversationId, id), eq(messages.userId, session.user.id)))
    .orderBy(asc(messages.createdAt))
  return NextResponse.json({ messages: history })
}
