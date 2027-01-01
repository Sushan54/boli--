import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { BoloWorkspace } from '@/components/bolo-workspace'
import { auth } from '@/lib/auth'
import { db, isDatabaseConfigured } from '@/lib/db'
import { conversations, messages, userSettings, usageRecords } from '@/lib/db/schema'
import { normalizeModelPreference } from '@/lib/ai-models'
import { and, desc, eq, sql } from 'drizzle-orm'

export default async function Page() {
  if (!isDatabaseConfigured) redirect('/sign-in')
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) redirect('/sign-in')

  const [history, settingsList, usageList] = await Promise.all([
    db.select({ id: conversations.id, title: conversations.title, updatedAt: conversations.updatedAt })
      .from(conversations).where(eq(conversations.userId, session.user.id)).orderBy(desc(conversations.updatedAt)).limit(40),
    db.select({ modelPreference: userSettings.modelPreference }).from(userSettings).where(eq(userSettings.userId, session.user.id)).limit(1),
    db.select({ inputTokens: sql<number>`coalesce(sum(${usageRecords.inputTokens}), 0)`, outputTokens: sql<number>`coalesce(sum(${usageRecords.outputTokens}), 0)` })
      .from(usageRecords).where(eq(usageRecords.userId, session.user.id)),
  ])
  const settings = settingsList?.[0]
  const usage = usageList?.[0]
  const firstConversationMessages = history[0]
    ? await db.select({ id: messages.id, role: messages.role, content: messages.content })
        .from(messages).where(and(eq(messages.conversationId, history[0].id), eq(messages.userId, session.user.id)))
        .orderBy(messages.createdAt)
    : []

  return <BoloWorkspace user={{ name: session.user.name, email: session.user.email }} initialConversations={history} initialMessages={firstConversationMessages} initialModel={normalizeModelPreference(settings?.modelPreference)} usage={{ inputTokens: Number(usage?.inputTokens ?? 0), outputTokens: Number(usage?.outputTokens ?? 0) }} />
}
