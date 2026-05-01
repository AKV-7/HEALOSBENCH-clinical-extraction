// Import z from zod - keeping it even if not used to maintain consistency with potential future use
import { z } from 'zod';

/**
 * Fuzzy matches two strings using normalized tokens.
 * Computes the Sorenson-Dice similarity of token sets.
 * Returns score [0, 1].
 */
export function fuzzyMatchString(a: string, b: string): number {
  if (!a && !b) return 1;
  if (!a || !b) return 0;

  const normalizeTokenize = (str: string) =>
    str.toLowerCase().replace(/[^a-z0-9]/g, ' ').trim().split(/\s+/).filter(Boolean);

  const tA = normalizeTokenize(a);
  const tB = normalizeTokenize(b);

  if (tA.length === 0 && tB.length === 0) return 1;
  if (tA.length === 0 || tB.length === 0) return 0;

  let matches = 0;
  // A simple greedy token match logic
  const bTokens = [...tB];
  for (const token of tA) {
    const idx = bTokens.indexOf(token);
    if (idx !== -1) {
      matches++;
      bTokens.splice(idx, 1);
    }
  }

  return (2.0 * matches) / (tA.length + tB.length);
}

/**
 * Normalizes common medical terms to canonical forms.
 */
export function normalizeMedString(str: string | null | undefined): string {
  if (!str) return '';
  let s = str.toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
  
  // Replacements
  const dict: Record<string, string> = {
    'bid': 'twice daily',
    'twice a day': 'twice daily',
    '2x a day': 'twice daily',
    'tid': 'three times daily',
    'qd': 'daily',
    'prn': 'as needed',
    'po': 'by mouth',
    'mg': 'milligram',
    'mcg': 'microgram',
    'iv': 'intravenous'
  };

  for (const [k, v] of Object.entries(dict)) {
    const regex = new RegExp(`\\b${k}\\b`, 'g');
    s = s.replace(regex, v);
  }

  // Remove trailing empty components like " 10mg" to "10 milligram"
  s = s.replace(/(\d+)\s*(mg|mcg|g|ml)/g, (match, p1, p2) => `${p1} ${dict[p2] || p2}`);

  return s;
}

/**
 * Tests if two medication objects match.
 * Criteria: Fuzzy match on name > 0.7 AND dose + frequency equal after normalization.
 */
export function medsMatch(gold: any, pred: any): boolean {
  const nameScore = fuzzyMatchString(gold.name, pred.name);
  if (nameScore < 0.7) return false;

  const nGoldDose = normalizeMedString(gold.dose);
  const nPredDose = normalizeMedString(pred.dose);
  if (nGoldDose !== nPredDose && nGoldDose.length > 0 && nPredDose.length > 0) return false; // Allowed if 1 is null, but if both exist they must match

  const nGoldFreq = normalizeMedString(gold.frequency);
  const nPredFreq = normalizeMedString(pred.frequency);
  if (nGoldFreq !== nPredFreq && nGoldFreq.length > 0 && nPredFreq.length > 0) return false;

  return true;
}

export interface SetScores {
  precision: number;
  recall: number;
  f1: number;
}

/**
 * Generic Set F1 calculation given a match function.
 */
export function calculateSetF1<T>(goldItems: T[], predItems: T[], isMatch: (g: T, p: T) => boolean): SetScores {
  if (goldItems.length === 0 && predItems.length === 0) return { precision: 1, recall: 1, f1: 1 };
  if (goldItems.length > 0 && predItems.length === 0) return { precision: 0, recall: 0, f1: 0 };
  if (goldItems.length === 0 && predItems.length > 0) return { precision: 0, recall: 1, f1: 0 };

  const matchedGold = new Set<number>();
  const matchedPred = new Set<number>();

  let truePositives = 0;

  for (let i = 0; i < goldItems.length; i++) {
    for (let j = 0; j < predItems.length; j++) {
      if (!matchedGold.has(i) && !matchedPred.has(j) && isMatch(goldItems[i], predItems[j])) {
        truePositives++;
        matchedGold.add(i);
        matchedPred.add(j);
        break;
      }
    }
  }

  const precision = truePositives / predItems.length;
  const recall = truePositives / goldItems.length;
  const f1 = (precision + recall === 0) ? 0 : (2 * precision * recall) / (precision + recall);

  return { precision, recall, f1 };
}

export function detectHallucinations(transcript: string, predicted: any): number {
  let hallucinationCount = 0;
  const tNorm = transcript.toLowerCase();
  
  // Recursively extract all string leaves
  const extractLeaves = (obj: any): string[] => {
    let leaves: string[] = [];
    if (typeof obj === 'string') leaves.push(obj);
    else if (Array.isArray(obj)) obj.forEach(val => leaves.push(...extractLeaves(val)));
    else if (typeof obj === 'object' && obj !== null) {
      for (const val of Object.values(obj)) leaves.push(...extractLeaves(val));
    }
    return leaves;
  };

  const leaves = extractLeaves(predicted);

  for (const leaf of leaves) {
    if (!leaf || leaf.length < 3) continue; // too short to hallucinate meaningfully
    const normLeaf = normalizeMedString(leaf);
    // Rough heuristic: do at least half the tokens exist in the transcript?
    const tokens = normLeaf.split(' ').filter(Boolean);
    if (tokens.length === 0) continue;

    let hits = 0;
    for (const token of tokens) {
      if (tNorm.includes(token)) hits++;
    }

    if (hits / tokens.length < 0.5) {
      hallucinationCount++;
    }
  }

  return hallucinationCount;
}