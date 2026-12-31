CREATE TABLE IF NOT EXISTS public.file (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES public."user"("id") ON DELETE CASCADE,
  "objectKey" text NOT NULL UNIQUE,
  "originalName" text NOT NULL,
  "mimeType" text NOT NULL,
  "size" integer NOT NULL,
  "deletedAt" timestamp without time zone,
  "createdAt" timestamp without time zone NOT NULL DEFAULT now(),
  CONSTRAINT "size_check" CHECK ("size" > 0 AND "size" <= 10485760)
);

CREATE INDEX IF NOT EXISTS file_user_id_idx ON public.file ("userId");
CREATE INDEX IF NOT EXISTS file_deleted_at_idx ON public.file ("deletedAt");
