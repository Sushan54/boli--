-- BOLI AI initial PostgreSQL schema.
-- Apply only to a fresh database. CREATE TABLE IF NOT EXISTS leaves an existing
-- table unchanged; it does not repair partial or incompatible schemas.

CREATE TABLE IF NOT EXISTS public."user" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL,
  "email" text NOT NULL,
  "emailVerified" boolean NOT NULL DEFAULT false,
  "image" text,
  "createdAt" timestamp without time zone NOT NULL DEFAULT now(),
  "updatedAt" timestamp without time zone NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS user_email_unique ON public."user" ("email");

CREATE TABLE IF NOT EXISTS public."session" (
  "id" text PRIMARY KEY,
  "expiresAt" timestamp without time zone NOT NULL,
  "token" text NOT NULL,
  "createdAt" timestamp without time zone NOT NULL DEFAULT now(),
  "updatedAt" timestamp without time zone NOT NULL DEFAULT now(),
  "ipAddress" text,
  "userAgent" text,
  "userId" text NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS session_token_unique ON public."session" ("token");
CREATE INDEX IF NOT EXISTS session_user_id_idx ON public."session" ("userId");

CREATE TABLE IF NOT EXISTS public."account" (
  "id" text PRIMARY KEY,
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "userId" text NOT NULL,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamp without time zone,
  "refreshTokenExpiresAt" timestamp without time zone,
  "scope" text,
  "password" text,
  "createdAt" timestamp without time zone NOT NULL DEFAULT now(),
  "updatedAt" timestamp without time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS account_user_id_idx ON public."account" ("userId");

CREATE TABLE IF NOT EXISTS public."verification" (
  "id" text PRIMARY KEY,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expiresAt" timestamp without time zone NOT NULL,
  "createdAt" timestamp without time zone DEFAULT now(),
  "updatedAt" timestamp without time zone DEFAULT now()
);
CREATE INDEX IF NOT EXISTS verification_identifier_idx ON public."verification" ("identifier");

CREATE TABLE IF NOT EXISTS public.conversation (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL,
  "title" text NOT NULL,
  "createdAt" timestamp without time zone NOT NULL DEFAULT now(),
  "updatedAt" timestamp without time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS conversation_user_updated_idx ON public.conversation ("userId", "updatedAt" DESC);

CREATE TABLE IF NOT EXISTS public.message (
  "id" text PRIMARY KEY,
  "conversationId" text NOT NULL,
  "userId" text NOT NULL,
  "role" text NOT NULL,
  "content" text NOT NULL,
  "createdAt" timestamp without time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS message_conversation_created_idx ON public.message ("conversationId", "createdAt");
CREATE INDEX IF NOT EXISTS message_user_created_idx ON public.message ("userId", "createdAt");

CREATE TABLE IF NOT EXISTS public.user_settings (
  "userId" text PRIMARY KEY,
  "modelPreference" text NOT NULL DEFAULT 'openai/gpt-6.3-astra',
  "createdAt" timestamp without time zone NOT NULL DEFAULT now(),
  "updatedAt" timestamp without time zone NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.usage_record (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL,
  "conversationId" text NOT NULL,
  "model" text NOT NULL,
  "inputTokens" integer NOT NULL DEFAULT 0,
  "outputTokens" integer NOT NULL DEFAULT 0,
  "createdAt" timestamp without time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS usage_record_user_created_idx ON public.usage_record ("userId", "createdAt");

CREATE TABLE IF NOT EXISTS public.api_rate_limit (
  "key" text PRIMARY KEY,
  "count" integer NOT NULL DEFAULT 0,
  "resetAt" timestamp without time zone NOT NULL
);
CREATE INDEX IF NOT EXISTS api_rate_limit_reset_at_idx ON public.api_rate_limit ("resetAt");
