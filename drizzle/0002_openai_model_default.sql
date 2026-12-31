-- Update only the default for newly created preferences; existing user choices are preserved.
ALTER TABLE public.user_settings
  ALTER COLUMN "modelPreference" SET DEFAULT 'google/gemini-2.5-flash';
