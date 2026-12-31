# BOLI AI QA Verification Report

**Date:** 2026-12-20

**App:** Next.js 16, Better Auth, Neon PostgreSQL, direct OpenAI API

**Preview:** `http://localhost:3000` inside the workspace

## Summary

The project type-checks, the unit suite passes, and the production build completes. Authentication, per-user conversation isolation, model preferences, duplicate-message protection, and application rate limiting were exercised against a **separate Neon test branch and empty `bolo_ai_qa` database**. No production database, pre-existing QA account, or prior QA conversation was changed.

The OpenAI key is accepted by the models endpoint, but real generation is currently blocked: GPT-6.3 Astra and GPT-5.5 both returned HTTP 429 with provider code `credit_balance_exhausted`. The app now explains the account credit/quota limit without exposing the provider response or inventing an answer. A successful completion, post-response token accounting, and English/Nepali/mixed-language answer quality remain unverified until OpenAI credits or billing are available.

## Results

| Area | Result | Evidence |
| --- | --- | --- |
| TypeScript | Passed | `pnpm exec tsc --noEmit`. |
| Unit tests | Passed | `pnpm test`: 3 tests passed, including the account-credit error classification and safe-message regression. |
| Production build | Passed | `pnpm build` completed with Next.js 16.4.6 using Turbopack. |
| Isolated Neon schema | Passed | Migrations were exercised against the new QA branch/database; 9 application tables were present. Test traffic used only the `bolo_ai_qa` database. |
| Sign-up, sign-in, and session | Passed | Two temporary QA accounts were created in the isolated database. The authenticated workspace loaded; after sign-out the protected settings API returned `401` and the app returned to sign-in. |
| User isolation | Passed | The second account received `404` when it requested the first account's conversation. |
| Model preference | Passed | GPT-5.5 preference was saved and persisted in the isolated database. An unsupported model update returned `400`. |
| Duplicate-message protection | Passed | Reposting an existing message ID returned `409`; it did not create another message. |
| Chat rate limit | Passed | With the isolated test account at the configured 10-request threshold, the next chat request returned `429` and a `Retry-After` header. |
| OpenAI authentication | Passed | The server-side `GET /v1/models` request returned `200`; the key itself was never printed or included in the package. |
| Live AI generation | Blocked by provider account credit | GPT-6.3 Astra and GPT-5.5 generation attempts returned `429 credit_balance_exhausted`. No assistant response or usage row was written. |
| Browser error handling | Passed | The authenticated chat displayed a billing/quota explanation and no fabricated assistant response. A short recording and timestamp report are provided separately. |

## Provider action required

OpenAI rejected generation because the account's available credit/usage balance is exhausted. Restore OpenAI API billing or credit for the configured account, then retry generation to verify successful streaming and token usage. The app does not fall back to another provider or fabricate output.

## Isolated QA data

The newly created QA branch and `bolo_ai_qa` database contain two QA-only accounts, two conversations, three user messages, zero assistant messages, and zero usage rows. The rate-limit test changed only the isolated test account's rate-limit bucket. No existing QA user, previous QA record, or production record was modified or deleted.

## Recording

`bolo-ai-openai-qa-final2-edited.mp4` demonstrates the credit-limit response; its companion `.qa.json` contains the verified check and timestamps. Other auth, isolation, idempotency, settings, and rate-limit checks were exercised separately.
