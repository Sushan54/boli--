import { and, asc, eq } from 'drizzle-orm'
import {
  createUIMessageStreamResponse,
  generateId,
  toUIMessageStream,
  TextStreamPart,
  type ToolSet,
  type UIMessage,
} from 'ai'
import { headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { getSafeGenerationError, extractUserPrompt, messageIdPattern } from '@/lib/chat-utils'
import { getGeminiModelId, getOpenAIModelId, normalizeModelPreference } from '@/lib/ai-models'
import { db } from '@/lib/db'
import { conversations, messages, usageRecords, userSettings } from '@/lib/db/schema'
import { getRateLimitRetryAfter } from '@/lib/api-rate-limit'
import { getLanguageInstruction, detectLanguage } from '@/lib/ai/language-detection'
import { getProviderFactory } from '@/lib/ai/provider-factory'
import type { ChatMessage } from '@/lib/ai/provider'

export const maxDuration = 65

const DEFAULT_SYSTEM_PROMPT = 'You are BOLI AI, a thoughtful and capable assistant. Be clear, warm, and useful. Use readable Markdown when it improves the answer. Never claim to have performed actions or accessed information you do not have.'

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const retryAfter = await getRateLimitRetryAfter(`chat:${session.user.id}`, 10)
  if (retryAfter) return NextResponse.json({ error: 'Too many requests. Please wait before sending another message.' }, { status: 429, headers: { 'Retry-After': String(retryAfter) } })

  let payload: { id?: unknown; messages?: unknown }
  try { payload = await request.json() } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }) }
  const { id, messages: clientMessages } = payload
  if (typeof id !== 'string' || !messageIdPattern.test(id) || !Array.isArray(clientMessages) || clientMessages.length === 0 || clientMessages.length > 60) {
    return NextResponse.json({ error: 'Invalid conversation.' }, { status: 400 })
  }

  const lastMessage = clientMessages[clientMessages.length - 1]
  const prompt = extractUserPrompt(lastMessage)
  if (!prompt || prompt.length > 8000) {
    return NextResponse.json({ error: 'Message must contain between 1 and 8,000 characters.' }, { status: 400 })
  }

  const userId = session.user.id
  let [conversation] = await db.select({ id: conversations.id }).from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId))).limit(1)
  if (!conversation) {
    const [idTaken] = await db.select({ id: conversations.id }).from(conversations).where(eq(conversations.id, id)).limit(1)
    if (idTaken) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 })
    await db.insert(conversations).values({ id, userId, title: prompt.slice(0, 72) })
    conversation = { id }
  }

  const [preference] = await db.select({ modelPreference: userSettings.modelPreference }).from(userSettings)
    .where(eq(userSettings.userId, userId)).limit(1)
  const modelId = normalizeModelPreference(preference?.modelPreference)
  const factory = getProviderFactory()
  const primaryConfig = factory.getConfig()
  const primaryKind = primaryConfig.kind
  const providerModelId = primaryKind === 'tarka'
    ? primaryConfig.model || factory.getPrimary().defaultModel
    : primaryKind === 'gemini'
      ? getGeminiModelId(modelId)
      : primaryKind === 'openai'
        ? getOpenAIModelId(modelId)
        : primaryConfig.model || factory.getPrimary().defaultModel
  const fallback = factory.getFallback()
  const primaryCannotServe = !providerModelId
  if (primaryCannotServe && !fallback) {
    return NextResponse.json({ error: 'Selected model is not available for any configured provider.' }, { status: 500 })
  }

  const priorMessages = await db.select({ id: messages.id, role: messages.role, content: messages.content }).from(messages)
    .where(and(eq(messages.conversationId, id), eq(messages.userId, userId))).orderBy(asc(messages.createdAt))
  const lastMessageId = typeof lastMessage === 'object' && lastMessage !== null && 'id' in lastMessage
    ? lastMessage.id
    : undefined
  const userMessageId = typeof lastMessageId === 'string' && messageIdPattern.test(lastMessageId) ? lastMessageId : generateId()
  const [insertedUserMessage] = await db.insert(messages).values({ id: userMessageId, conversationId: id, userId, role: 'user', content: prompt })
    .onConflictDoNothing().returning({ id: messages.id })
  if (!insertedUserMessage) {
    return NextResponse.json({ error: 'This message was already submitted. Start a new message to continue.' }, { status: 409 })
  }
  await db.update(conversations).set({ updatedAt: new Date() }).where(and(eq(conversations.id, id), eq(conversations.userId, userId)))

  const detected = detectLanguage(prompt)
  const systemPrompt = `${DEFAULT_SYSTEM_PROMPT} ${getLanguageInstruction(detected)}`

  const provider = factory.getPrimary()
  let usedModelId = providerModelId ?? modelId

  const priorChatMessages: ChatMessage[] = priorMessages.map((message) => ({
    id: message.id,
    role: message.role as 'user' | 'assistant',
    content: message.content,
  }))
  const allMessages: ChatMessage[] = [
    ...priorChatMessages,
    { id: userMessageId, role: 'user', content: prompt },
  ]

  async function openProviderStream(
    targetProvider: typeof provider,
    targetModelId: string,
  ): Promise<{
    result: Awaited<ReturnType<typeof provider.streamChat>>
    iterator: AsyncIterator<string>
    firstChunk: string | null
  }> {
    const streamResult = await targetProvider.streamChat({
      model: targetModelId,
      messages: allMessages,
      systemPrompt,
      maxOutputTokens: 3000,
      timeoutMs: 60_000,
    })
    const iterator = (streamResult.textStream as AsyncIterable<string>)[Symbol.asyncIterator]()
    const first = await iterator.next()
    if (first.done) {
      throw new Error('The AI provider returned no output.')
    }
    return {
      result: streamResult,
      iterator,
      firstChunk: first.value,
    }
  }

  let opened:
    | {
        result: Awaited<ReturnType<typeof provider.streamChat>>
        iterator: AsyncIterator<string>
        firstChunk: string | null
      }
    | undefined
  let activeProvider = provider
  const canTryPrimary = providerModelId !== null
  if (canTryPrimary) {
    try {
      opened = await openProviderStream(provider, providerModelId)
    } catch (error) {
      if (fallback) {
        try {
          const fallbackKind = primaryConfig.fallback?.kind
          const fallbackModelId = fallbackKind === 'gemini'
            ? getGeminiModelId(modelId) ?? fallback.defaultModel
            : fallbackKind === 'openai'
              ? getOpenAIModelId(modelId) ?? fallback.defaultModel
              : fallback.defaultModel
          usedModelId = fallbackModelId
          activeProvider = fallback
          opened = await openProviderStream(fallback, fallbackModelId)
        } catch (fallbackError) {
          const providerError = fallback.normalizeError(fallbackError)
          return NextResponse.json({ error: getSafeGenerationError(fallbackError, fallback.provider), category: providerError.category }, { status: 502 })
        }
      } else {
        const providerError = provider.normalizeError(error)
        return NextResponse.json({ error: getSafeGenerationError(error, provider.provider), category: providerError.category }, { status: 502 })
      }
    }
  } else if (fallback) {
    try {
      const fallbackKind = primaryConfig.fallback?.kind
      const fallbackModelId = fallbackKind === 'gemini'
        ? getGeminiModelId(modelId) ?? fallback.defaultModel
        : fallbackKind === 'openai'
          ? getOpenAIModelId(modelId) ?? fallback.defaultModel
          : fallback.defaultModel
      usedModelId = fallbackModelId
      activeProvider = fallback
      opened = await openProviderStream(fallback, fallbackModelId)
    } catch (fallbackError) {
      const providerError = fallback.normalizeError(fallbackError)
      return NextResponse.json({ error: getSafeGenerationError(fallbackError, fallback.provider), category: providerError.category }, { status: 502 })
    }
  } else {
    return NextResponse.json({ error: 'Selected model is not available for any configured provider.' }, { status: 500 })
  }

  const { result, iterator, firstChunk } = opened
  if (firstChunk === null) {
    return NextResponse.json({ error: 'The AI provider returned an empty response. Please try again.' }, { status: 502 })
  }

  const originalMessages: UIMessage[] = [
    ...priorMessages.map((message) => ({
      id: message.id, role: message.role as 'user' | 'assistant', parts: [{ type: 'text' as const, text: message.content }],
    })),
    { id: userMessageId, role: 'user', parts: [{ type: 'text', text: prompt }] },
  ]

  let fullText = ''
  const textPartId = generateId()
  // Frame chunks with text-start / text-delta / text-end using one ID, and emit safe error parts instead of dropping the response.
  const textPartsStream = new ReadableStream<TextStreamPart<ToolSet>>({
    async start(controller) {
      controller.enqueue({ type: 'text-start', id: textPartId })
      try {
        fullText += firstChunk
        controller.enqueue({ type: 'text-delta', id: textPartId, text: firstChunk })
        while (true) {
          const next = await iterator.next()
          if (next.done) break
          fullText += next.value
          controller.enqueue({ type: 'text-delta', id: textPartId, text: next.value })
        }
        controller.enqueue({ type: 'text-end', id: textPartId })
      } catch (err) {
        controller.enqueue({ type: 'text-end', id: textPartId })
        controller.enqueue({ type: 'error', error: err })
        controller.close()
        return
      }

      if (fullText.trim()) {
        try {
          await db.transaction(async (tx) => {
            await tx.insert(messages).values({
              id: generateId(),
              conversationId: id,
              userId,
              role: 'assistant',
              content: fullText
            })
            if (result.usage) {
              await tx.insert(usageRecords).values({
                id: generateId(),
                userId,
                conversationId: id,
                model: usedModelId,
                inputTokens: Number(result.usage.inputTokens ?? 0),
                outputTokens: Number(result.usage.outputTokens ?? 0),
              })
            }
            await tx.update(conversations).set({
              updatedAt: new Date()
            }).where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
          })
        } catch (dbError) {
          console.error('[boli-ai] Failed to save assistant message or usage to DB:', dbError)
        }
      }

      controller.close()
    },
  })

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: textPartsStream,
      originalMessages,
      onError: (error) => getSafeGenerationError(error, activeProvider.provider),
    }),
  })
}