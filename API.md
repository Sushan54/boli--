# BOLI AI API

All application endpoints use same-origin requests. Except Better Auth's session endpoints, routes below require a valid Better Auth session. User identity is taken from the server-verified session; clients cannot choose a user ID.

## Authentication

Better Auth serves its email/password sign-up, sign-in, sign-out, and session operations under `/api/auth/*`. Use the bundled client methods in `lib/auth-client.ts`; do not store session tokens in browser storage. Session cookies are managed by Better Auth.

## `GET /api/settings`

Returns the signed-in user's saved model choice, supported models, and aggregated token usage.

```json
{
  "model": "google/gemini-2.5-flash",
  "models": [
    { "id": "google/gemini-2.5-flash", "label": "Gemini 2.5 Flash" },
    { "id": "google/gemini-2.5-flash-lite", "label": "Gemini 2.5 Flash Lite" },
    { "id": "google/gemini-2.5-pro", "label": "Gemini 2.5 Pro" },
    { "id": "openai/gpt-4o", "label": "GPT-4o" },
    { "id": "openai/gpt-4o-mini", "label": "GPT-4o Mini" },
    { "id": "openai/o3-mini", "label": "O3 Mini" }
  ],
  "usage": { "inputTokens": 0, "outputTokens": 0 }
}
```

- `401` — no valid session.
- `429` — read limit reached (60 requests per user per minute); includes `Retry-After` seconds.

## `PATCH /api/settings`

Saves one allowlisted model preference. Unknown or unsupported values are rejected.

```json
{ "model": "openai/gpt-5.5" }
```

Returns `{ "model": "openai/gpt-5.5" }` on success. Responses: `400` for invalid JSON or unsupported values, `401` without a session, and `429` after 30 writes per user per minute (with `Retry-After`).

## `POST /api/chat`

Accepts the Vercel AI SDK UI-message request shape and streams an assistant response through the configured server-side provider. Provider selection uses `AI_PROVIDER` (`gemini`, `openai`, or `tarka`); otherwise Gemini is selected when configured, with the local Ollama provider as the default. Gemini/OpenAI model preferences are applied where supported; Tarka and local providers use their server-configured model. The final user message must contain 1–8,000 text characters. The request may include up to 60 messages; prior turns are reloaded from the authenticated user's database history rather than trusted from the client. Conversation IDs must be 8–128 ASCII letters, digits, `_`, or `-`.

The service stores the user's message before generation and stores the assistant response and token usage after successful generation. The authenticated owner is applied to every database read/write. Rate limit: 10 requests per user per minute; `429` includes `Retry-After`.

Responses: `400` for invalid request shapes or prompt length, `401` without a session, `404` when a conversation ID belongs to another account, `409` when a message ID has already been submitted, `429` when limited, and `502` for provider failures. Provider credentials are accessed only on the server and are never sent to the browser. Provider errors are reduced to safe account-credit/quota, rate-limit, authorization, timeout, or availability messages in the stream. The route enforces a 60-second generation timeout and a 65-second maximum duration. Successful assistant text and returned token usage are persisted with the provider model actually used; failed requests do not create a fabricated answer.

## `GET /api/conversations/{id}`

Returns `{ "messages": [...] }` for a conversation owned by the current account. Each message contains `id`, `role`, and `content`. Missing and non-owned conversation IDs both return `404`. Limit: 120 reads per user per minute; `429` includes `Retry-After`.

## `POST /api/upload`

Stores one account-owned file in Neon Object Storage. Supported media types are JPEG, PNG, WebP, PDF, and plain text; the maximum file size is 10 MiB. The multipart request is bounded before parsing, and the declared type is checked against the file signature. Limit: 20 uploads per user per minute.

The response contains the stored `fileId`, original name, size, and media type. Files are stored for later retrieval; the current chat-generation route does **not** read uploaded file contents or include them in the model prompt.

## `GET` and `DELETE /api/files/{id}`

Retrieve or delete a stored file owned by the signed-in user. Missing and non-owned file IDs return `404` and `403`, respectively. Delete removes the object and marks its database record deleted. These routes require a valid session.

## Voice

### `GET /api/voice/config`

Returns whether voice is configured and the available provider/voice choices. Requires a valid session; the response never contains provider credentials.

### `POST /api/voice/transcribe`

Accepts multipart fields `audio` (mono, 16 kHz, 16-bit PCM WAV, up to 10 MiB) and optional `language` (`auto`, `ne`, or `en`). The bounded upload is sent to Tarka when configured, then Gemini if available. Limit: 10 requests per user per minute. Returns `{ "text": "...", "provider": "tarka" | "gemini" }`. Invalid/oversized audio returns `400`/`413`; unsupported media type returns `415`; missing provider configuration returns `503`.

### `POST /api/voice/speech`

Accepts JSON `{ "text": "...", "voice": "Kore" }`, with text limited to 4,096 UTF-8 bytes per request. Returns WAV audio, using Tarka first when configured and Gemini as fallback. Limit: 20 requests per user per minute. Gemini voice options are `Kore`, `Zephyr`, `Puck`, `Charon`, `Aoede`, and `Leda`; Tarka uses its configured bilingual voice.

## Data and safety

- Conversation, message, settings, and usage queries are scoped to the authenticated session user on the server.
- Writes validate the specific fields accepted by each route; model values are selected from the server allowlist.
- SQL operations use Drizzle's parameterized query builders.
- API rate-limit counters are stored in `api_rate_limit` and updated atomically.
- AI providers are called only from server-side routes. Provider keys are never exposed to client code.
- Voice recordings are processed in memory and are not persisted by BOLI; provider data policies apply.
