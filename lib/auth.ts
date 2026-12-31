import { betterAuth } from 'better-auth'
import { pool } from '@/lib/db'

function normalizeOrigin(value: string | undefined): string | undefined {
  const trimmed = value?.trim().replace(/\/+$/, '')
  return trimmed || undefined
}

const appOrigin = normalizeOrigin(process.env.APP_URL)
const betterAuthOrigin = normalizeOrigin(process.env.BETTER_AUTH_URL)

const baseURL = betterAuthOrigin ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : appOrigin ??
        normalizeOrigin(process.env.V0_RUNTIME_URL) ??
        (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : undefined))

const trustedOrigins = Array.from(
  new Set(
    [
      betterAuthOrigin,
      appOrigin,
      ...(process.env.NODE_ENV === 'development'
        ? [
            'http://localhost:3000',
            'http://127.0.0.1:3000',
            normalizeOrigin(process.env.V0_RUNTIME_URL),
            normalizeOrigin(process.env.V0_DEV_APP_URL),
            normalizeOrigin(process.env.V0_BUILD_URL),
            normalizeOrigin(process.env.V0_SANDBOX_URL),
          ]
        : []),
      ...(process.env.NODE_ENV === 'production'
        ? [
            process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
            process.env.VERCEL_PROJECT_PRODUCTION_URL
              ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
              : undefined,
          ]
        : []),
    ].filter((origin): origin is string => Boolean(origin)),
  ),
)

export const auth = betterAuth({
  database: pool,
  baseURL,
  emailAndPassword: { enabled: true, autoSignIn: true },
  trustedOrigins,
  session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
  ...(process.env.NODE_ENV === 'development'
    ? { advanced: { defaultCookieAttributes: { sameSite: 'none' as const, secure: true } } }
    : {}),
})
