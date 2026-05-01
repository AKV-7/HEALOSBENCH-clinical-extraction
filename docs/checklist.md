# Project Checklist: HEALOSBENCH Eval Harness

## Phase 1: Planning and Architecture (Current)
- [x] Initial Monorepo exploration
- [x] Scaffolding documentation (`docs/`)
- [x] Define root requirements, edge cases, and in-depth plan (`requirements_and_edge_cases.md`, `plan.md`)
- [x] Scaffold basic `packages/shared` and `packages/llm` dependencies

## Phase 2: Database & Core Infrastructure
- [x] Define DB schema in `packages/db/src/schema/eval.ts` (Runs, Cases, LLM Traces)
- [x] Implement `packages/shared/src` types (DTOs, metrics interface)
- [x] Update `drizzle.config.ts` and push initial schema to Postgres

## Phase 3: The Extractor (`packages/llm` & `extract.service.ts`)
- [x] Anthropic Haiku 4.5 wrapper with Tool Use (Structured Output)
- [x] Implement prompt caching (`cache_control: { type: 'ephemeral' }`) structure
- [x] Implement 3-attempt validation retry loop with error feedback
- [x] Implement swappable Prompt Strategies (`zero_shot`, `few_shot`, `cot`)
- [x] Content Hashing of prompts to enforce strict versioning
- [x] Track detailed LLM trace, cache usage, tokens, and cost per request

## Phase 4: The Evaluator (`evaluate.service.ts`)
- [x] Implement fuzzy string match utility (for `chief_complaint`, `plan` items, etc.)
- [x] Implement specific tolerance logic for `vitals`
- [x] Implement Set-based Precision/Recall/F1 utility (for `medications`, `diagnoses`, `plan`)
- [x] Normalize medication fields (e.g. `BID` to `twice daily`) for equality checks
- [x] Hallucination Detection: Check predicted structured data against raw transcript text
- [x] Map evaluation results to Case schema

## Phase 5: The Runner (`runner.service.ts`)
- [x] Concurrent orchestration with strict rate-limiting (Semaphore / Token Bucket)
- [x] Handling Anthropic 429 and 500 errors (Backoff and Retry)
- [x] Idempotency: Prevent re-running if `(strategy, model, transcript_id)` exists & is successful
- [x] Resumability: On crash, fetch from DB and resume from last unset case
- [x] Server-Sent Events (SSE) streaming of progress to frontend

## Phase 6: CLI & Integration
- [x] Build the HTTP endpoints (`POST /api/v1/runs`, `GET /api/v1/runs`, etc.) in `apps/server`
- [x] Build CLI command: `bun run eval -- --strategy=cot --model=claude-haiku-4-5-20251001`
- [ ] Verify everything works end-to-end via headless CLI runs

## Phase 7: The Dashboard (`apps/web`)
- [x] Setup API client TRPC/React Query or basic `fetch`
- [x] **Runs List View**: Table of runs, cost, duration, aggregate F1
- [x] **Run Detail View**: 50 cases table, side-by-side diff (Gold vs Predicted), Trace viewing
- [x] **Compare View**: Select two runs, show delta per field, clearly declare winner

## Phase 8: Testing & Polish
- [x] Implement 8+ specific unit tests (Validate retry, schema fallback, rate limit mock, F1 logic, fuzzy matching, hallucination positive/negative, idempotency, prompt-hash stability)
- [x] Cost and token analysis (Must be < $1 for 50 cases 3 strategies)
- [x] Produce `NOTES.md` regarding observations, conclusions, and technical tradeoffs
- [x] Final scrub and packaging
