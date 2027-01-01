import { NextResponse } from 'next/server'
import { toNextJsHandler } from 'better-auth/next-js'
import { auth } from '@/lib/auth'
import { isDatabaseConfigured } from '@/lib/db'

const handler = toNextJsHandler(auth)

function unconfiguredResponse() {
  return NextResponse.json(
    { error: 'Database is not configured. Set DATABASE_URL to enable authentication.' },
    { status: 503 },
  )
}

export async function GET(request: Request) {
  if (!isDatabaseConfigured) return unconfiguredResponse()
  return handler.GET(request)
}

export async function POST(request: Request) {
  if (!isDatabaseConfigured) return unconfiguredResponse()
  return handler.POST(request)
}
