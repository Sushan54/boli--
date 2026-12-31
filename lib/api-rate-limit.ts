import { sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { apiRateLimits } from '@/lib/db/schema'

const windowMilliseconds = 60_000

export async function getRateLimitRetryAfter(key: string, limit: number) {
  const now = new Date()
  const nextReset = new Date(now.getTime() + windowMilliseconds)
  const [record] = await db.insert(apiRateLimits).values({ key, count: 1, resetAt: nextReset })
    .onConflictDoUpdate({
      target: apiRateLimits.key,
      set: {
        count: sql`case when ${apiRateLimits.resetAt} <= ${now} then 1 else ${apiRateLimits.count} + 1 end`,
        resetAt: sql`case when ${apiRateLimits.resetAt} <= ${now} then ${nextReset} else ${apiRateLimits.resetAt} end`,
      },
    })
    .returning({ count: apiRateLimits.count, resetAt: apiRateLimits.resetAt })

  if (!record) {
    throw new Error('Rate limit state could not be updated in the database.')
  }
  if (record.count <= limit) return null
  return Math.max(1, Math.ceil((record.resetAt.getTime() - now.getTime()) / 1000))
}
