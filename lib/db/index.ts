import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as schema from './schema'

const globalForDb = globalThis as typeof globalThis & { boloPool?: Pool }

export const isDatabaseConfigured = Boolean(process.env.DATABASE_URL?.trim())

export const pool = globalForDb.boloPool ?? new Pool({ connectionString: process.env.DATABASE_URL })
if (process.env.NODE_ENV !== 'production') globalForDb.boloPool = pool

export const db = drizzle(pool, { schema })

