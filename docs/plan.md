# Implementation Plan

## Step 1: Database Setup
1. Define Postgres schema in `packages/db/src/schema/eval.ts`.
2. Connect to local postgres `healosbench` database and do `bun run db:push`.

## Step 2: Shared Package & LLM Client
1. Refine the Zod Schema in `packages/shared`. Add strict typing for scores, metrics, trace log formats.
2. Initialize Anthropic SDK in `packages/llm`.
3. Scaffold `zero_shot`, `few_shot`, `cot` templates. Build the prompt hash.

## Step 3: Evaluation Engine
1. Write pure functions in `apps/server/src/utils/metrics.ts`. 
2. Fuzzy matching helper function.
3. Meds normalization helper function.
4. Hallucination detection helper function.
5. Create the 8+ Jest/Vitest unit tests purely on these helper functions.

## Step 4: Run Orchestration
1. Implement the queue/semaphore logic in `runner.service.ts`.
2. Wrap Anthropic calls with a customized backoff mechanism.
3. Integrate DB checks for idempotency and resumability.

## Step 5: Web API & CLI
1. Hook up Hono Endpoints in `apps/server/src/index.ts`.
2. Map CLI script (`bun run eval`) to call the inner service. Test End-to-End via standard output.

## Step 6: Frontend Dashboard
1. Next.js Tailwind UI.
2. Implement Runs Table.
3. Implement Run details page + Diffing component + Trace component.
4. Implement the Compare view (A vs B matrix of fields).

## Step 7: Tuning & Documentation
1. Run on all 50 samples. Tune prompts if extraction fails excessively.
2. Review costs.
3. Write `NOTES.md`.
