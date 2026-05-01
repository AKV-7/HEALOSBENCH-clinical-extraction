# Requirements, Root Analysis & Edge Cases

## 1. The Extractor
**Requirements**: Turn clinical transcripts into verified JSON. Must use Anthropic tools. Retry loop up to 3 times. Store detailed trace of prompts, responses, errors, token sizes, caches.
**In-depth Analysis**: 
- *Caching*: Haiku allows cheap caching if structured correctly. To maximize caching, the System prompt (containing instructions, schema details, and few-shot examples) MUST be static and >1024 tokens to trigger prompt caching, marked with `cache_control: { type: "ephemeral" }`.
- *Hash*: A sha256 hash of the exact strategy strings will prevent comparing "v1" vs "v1.1" interchangeably. 
**Edge Cases**:
- *Infinite Error Loop*: What if the model repeats the exact same invalid JSON 3 times? We must enforce the max attempts and save a `failed` payload.
- *API Faults*: `429 Too Many Requests` or `529 Overloaded`. These shouldn't count against our "3 tries for validation". We need an HTTP retry utility decoupled from the validation retry utility.

## 2. The Evaluator (Metrics)
**Requirements**: Per field metrics.
- `chief_complaint`: Fuzzy string match.
- `vitals`: Tolerant numeric exact. (e.g. Temp F +/- 0.2).
- `medications`: Set F1. Soft matches for string normalization.
- `diagnoses`: Set F1 with description fuzzy match + icd10 exact match bonus.
- `plan`: Set F1 (Array of strings, fuzzy).
- `follow_up`: Exact interval, fuzzy reason.
**In-depth Analysis**: 
- `Fuzzy Matching`: We cannot just use Levenshtein distance arbitrarily because length varies. Better to use a normalized token-overlap ratio. Specifically, lower-casing, removing punctuation, and checking token subsets.
- `Set F1`: `Precision = TruePositives / (TruePositives + FalsePositives)`. `Recall = TruePositives / (TruePositives + FalseNegatives)`. `F1 = 2 * (P * R) / (P + R)`.
- `Normalization`: For meds, `10 mg` and `10mg`, `BID` and `twice daily`, `PO` and `by mouth`, must map to the same conceptual entity before running F1 logic. Make a manual translation dictionary.
**Edge Cases**:
- *Vitals missing*: If gold says `bp: null` and model says `bp: 120/80`. False positive.
- *Vitals partial missing*: Nested field correctness must be averaged. If 3/4 vitals match, score is 0.75 for vitals overall.

## 3. Hallucination Detection
**Requirements**: Find hallucinated variables with no textual support.
**In-depth Analysis**: 
- Check every string leaf node in the JSON output against the `transcript`.
- Simple `.toLowerCase().includes(target)` is too fragile (e.g., Target: "Type 2 Diabetes", Transcript: "Type-II Diabetes").
**Edge Cases**:
- Numeric conversions: "bp: 120/80" in extraction, but transcript says "one twenty over eighty". We need an aggressive normalizer or soft matching for the detector.

## 4. The Runner
**Requirements**: Handle 50 concurrent tasks respecting rate limits. Idempotent and resumable.
**In-depth Analysis**:
- *Concurrency*: Use a Semaphore or a connection queue. If limit = 5, we keep 5 active LLM requests in flight. Anthropic tier limits.
- *Resumability*: When a Run is initialized, a Postgres `runs` record is created. 50 `cases` row are initialized as `pending`. If the script stops and restarts, we select `WHERE run_id = X AND status = 'pending'` and continue.
- *Idempotency*: If we start a new run with `{ strategy: 'zero_shot', model: 'haiku...', transcript_id: 'case_001' }`. We first check the DB for previous EXACT identically hashed prompt/strategy on that transcript. If exists, copy result instead of calling API.

## 5. Architecture & DB Schema
- **Runs Table**: `id`, `strategy`, `model`, `prompt_hash`, `total_cases`, `completed_cases`, `overall_f1`, `cost_usd`, `status`, `created_at`.
- **Cases Table**: `id`, `run_id`, `transcript_path`, `gold_data`, `predicted_data`, `status`, `scores` (JSON), `hallucination_count`, `tokens_in`, `tokens_out`, `cache_read`, `cache_write`, `ms_duration`.
- **Traces Table (Optional/Embedded)**: Embed array of `messages` generated during the retry loop inside the Case row for UI viewing.
