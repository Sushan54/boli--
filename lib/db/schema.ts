import { boolean, integer, pgTable, text, timestamp, check } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'

export const users = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('emailVerified').notNull().default(false),
  image: text('image'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

export const conversations = pgTable('conversation', {
  id: text('id').primaryKey(),
  userId: text('userId').notNull(),
  title: text('title').notNull(),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

export const messages = pgTable('message', {
  id: text('id').primaryKey(),
  conversationId: text('conversationId').notNull(),
  userId: text('userId').notNull(),
  role: text('role').notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
})

export const userSettings = pgTable('user_settings', {
  userId: text('userId').primaryKey(),
  modelPreference: text('modelPreference').notNull().default('google/gemini-2.5-flash'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
  updatedAt: timestamp('updatedAt').notNull().defaultNow(),
})

export const usageRecords = pgTable('usage_record', {
  id: text('id').primaryKey(),
  userId: text('userId').notNull(),
  conversationId: text('conversationId').notNull(),
  model: text('model').notNull(),
  inputTokens: integer('inputTokens').notNull().default(0),
  outputTokens: integer('outputTokens').notNull().default(0),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
})

export const apiRateLimits = pgTable('api_rate_limit', {
  key: text('key').primaryKey(),
  count: integer('count').notNull().default(0),
  resetAt: timestamp('resetAt').notNull(),
})

export const files = pgTable('file', {
  id: text('id').primaryKey(),
  userId: text('userId').notNull().references(() => users.id, { onDelete: 'cascade' }),
  objectKey: text('objectKey').notNull().unique(),
  originalName: text('originalName').notNull(),
  mimeType: text('mimeType').notNull(),
  size: integer('size').notNull(),
  deletedAt: timestamp('deletedAt'),
  createdAt: timestamp('createdAt').notNull().defaultNow(),
}, (table) => [
  check('size_check', sql`${table.size} > 0 AND ${table.size} <= 10485760`)
])
