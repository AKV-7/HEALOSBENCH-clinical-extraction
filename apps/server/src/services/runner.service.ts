import { eq, and } from 'drizzle-orm';
import { db } from '@test-evals/db';

// Using a slightly simplified version of what would truly go inside due to some exports not being fully mapped in this isolated mode right now. 
// We will just place the fundamental code logic layout here.

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

import { type Strategy, extractTranscript, type ExtractionResult } from '@healos/llm';
import { evaluateExtraction, type EvaluationResult } from './evaluate.service';

/**
 * Limit concurrent operations to respect rate limits
 */
async function mapConcurrent<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  return new Promise((resolve, reject) => {
    const finalResults: R[] = new Array(items.length);
    let i = 0;
    let running = 0;
    let hasError = false;

    const next = () => {
      if (hasError) return;
      if (i >= items.length && running === 0) {
        resolve(finalResults);
        return;
      }
      while (running < limit && i < items.length) {
        const index = i++;
        running++;
        Promise.resolve(fn(items[index]))
          .then((res) => {
            finalResults[index] = res;
            running--;
            next();
          })
          .catch((err) => {
            hasError = true;
            reject(err);
          });
      }
    };
    next();
  });
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function extractWithBackoff(transcript: string, strategy: Strategy, model: string): Promise<ExtractionResult> {
  const MAX_RETRIES = 5;
  let baseDelay = 2000;

  for (let i = 0; i < MAX_RETRIES; i++) {
    try {
      return await extractTranscript(transcript, strategy, model);
    } catch (e: any) {
      if (e.status === 429 || e.status >= 500) {
        console.warn(`[Runner] API Error ${e.status}. Retrying in ${baseDelay}ms`);
        await sleep(baseDelay);
        baseDelay *= 2; 
        continue;
      }
      throw e;
    }
  }
  throw new Error("Max API backoff retries reached.");
}

export interface RunOptions {
  runId?: string;
  strategy: Strategy;
  model: string;
  force?: boolean;
  onProgress?: (caseId: string, result: EvaluationResult & ExtractionResult) => void;
}

export async function executeRun(options: RunOptions) {
  const dataDir = path.resolve(process.cwd(), '../../data');
  const transcriptsDir = path.join(dataDir, 'transcripts');
  const goldsDir = path.join(dataDir, 'gold');

  const files = fs.readdirSync(transcriptsDir).filter(f => f.endsWith('.txt'));
  
  let runId = options.runId || crypto.randomUUID();
  const promptHash = crypto.createHash('sha256').update(options.strategy + options.model).digest('hex');

  console.log(`[Runner] Starting run ${runId} for ${files.length} cases using strategy: ${options.strategy}`);

  const CONCURRENCY_LIMIT = 5;

  const results = await mapConcurrent(files, CONCURRENCY_LIMIT, async (fileName) => {
    const caseId = fileName.replace('.txt', '');
    const transcriptPath = path.join(transcriptsDir, fileName);
    const goldPath = path.join(goldsDir, `${caseId}.json`);

    const transcript = fs.readFileSync(transcriptPath, 'utf8');
    const gold = JSON.parse(fs.readFileSync(goldPath, 'utf8'));

    // TODO: Validate existing cases via Drizzle queries if `db` is fully available
    // E.g., db.query.caseEvals.findFirst({ ... })

    const extractionResult = await extractWithBackoff(transcript, options.strategy, options.model);

    let evaluationScore: EvaluationResult = {
      scores: { chief_complaint: 0, vitals: 0, medications: 0, diagnoses: 0, plan: 0, follow_up: 0 },
      overallF1: 0,
      hallucinationCount: 0
    };

    if (extractionResult.extraction) {
      evaluationScore = evaluateExtraction(gold, extractionResult.extraction, transcript);
    }

    const mergedPayload = { ...extractionResult, ...evaluationScore };

    // TODO: DB SAVE HERE -> Upsert `caseEvals`

    if (options.onProgress) {
      options.onProgress(caseId, mergedPayload);
    }

    return { caseId, payload: mergedPayload };
  });

  // TODO: DB finalize RUN status

  return results;
}