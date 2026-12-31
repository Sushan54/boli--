import { eq, sql } from 'drizzle-orm'
import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { userSettings, usageRecords } from '@/lib/db/schema'
import { getRateLimitRetryAfter } from '@/lib/api-rate-limit'
import { AVAILABLE_MODELS, isAvailableModel, normalizeModelPreference } from '@/lib/ai-models'

export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const retryAfter = await getRateLimitRetryAfter(`settings-read:${session.user.id}`, 60)
  if (retryAfter) return NextResponse.json({ error: 'Too many requests. Please wait before trying again.' }, { status: 429, headers: { 'Retry-After': String(retryAfter) } })

  const [settings, [usage]] = await Promise.all([
    db.select({ modelPreference: userSettings.modelPreference }).from(userSettings).where(eq(userSettings.userId, session.user.id)).limit(1),
    db.select({ inputTokens: sql<number>`coalesce(sum(${usageRecords.inputTokens}), 0)`, outputTokens: sql<number>`coalesce(sum(${usageRecords.outputTokens}), 0)` })
      .from(usageRecords).where(eq(usageRecords.userId, session.user.id)),
  ])
  return NextResponse.json({ model: normalizeModelPreference(settings[0]?.modelPreference), models: AVAILABLE_MODELS, usage: { inputTokens: Number(usage?.inputTokens ?? 0), outputTokens: Number(usage?.outputTokens ?? 0) } })
}

export async function PATCH(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const retryAfter = await getRateLimitRetryAfter(`settings-write:${session.user.id}`, 30)
  if (retryAfter) return NextResponse.json({ error: 'Too many requests. Please wait before trying again.' }, { status: 429, headers: { 'Retry-After': String(retryAfter) } })
  let body: unknown
  try { body = await request.json() } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }) }
  const model = typeof body === 'object' && body !== null && 'model' in body ? body.model : null
  if (!isAvailableModel(model)) {
    return NextResponse.json({ error: 'Choose a supported model.' }, { status: 400 })
  }

  await db.insert(userSettings).values({ userId: session.user.id, modelPreference: model }).onConflictDoUpdate({
    target: userSettings.userId,
    set: { modelPreference: model, updatedAt: new Date() },
  })
  return NextResponse.json({ model })
}
