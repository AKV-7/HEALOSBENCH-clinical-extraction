import type { ClinicalExtraction } from '@healos/shared';
import { fuzzyMatchString, calculateSetF1, normalizeMedString, detectHallucinations } from '../utils/metrics';

export interface FieldScores {
  chief_complaint: number;
  vitals: number;
  medications: number;
  diagnoses: number;
  plan: number;
  follow_up: number;
}

export interface EvaluationResult {
  scores: FieldScores;
  overallF1: number;
  hallucinationCount: number;
}

export function evaluateExtraction(gold: ClinicalExtraction, predicted: ClinicalExtraction, transcript: string): EvaluationResult {
  // 1. chief_complaint
  const chief_complaint = fuzzyMatchString(gold.chief_complaint, predicted.chief_complaint);

  // 2. vitals
  let vitalsSum = 0;
  let vitalsCount = 0;
  for (const key of ['bp', 'hr', 'temp_f', 'spo2'] as const) {
    const gVal = gold.vitals[key];
    const pVal = predicted.vitals[key];

    if (gVal === null && pVal === null) {
      vitalsSum += 1;
    } else if (gVal !== null && pVal !== null) {
      if (key === 'bp') {
        if (gVal === pVal) vitalsSum += 1;
      } else if (key === 'temp_f') {
        const diff = Math.abs((gVal as number) - (pVal as number));
        if (diff <= 0.2) vitalsSum += 1;
      } else {
        if (gVal === pVal) vitalsSum += 1;
      }
    }
    vitalsCount++;
  }
  const vitals = vitalsCount > 0 ? vitalsSum / vitalsCount : 1;

  // 3. medications
  const { f1: medications } = calculateSetF1(
    gold.medications,
    predicted.medications,
    (g, p) => {
      const nameScore = fuzzyMatchString(g.name, p.name);
      if (nameScore < 0.7) return false;

      const nGoldDose = normalizeMedString(g.dose || '');
      const nPredDose = normalizeMedString(p.dose || '');
      // Strict equality if both exist, otherwise soft pass
      if (nGoldDose && nPredDose && nGoldDose !== nPredDose) return false;

      const nGoldFreq = normalizeMedString(g.frequency || '');
      const nPredFreq = normalizeMedString(p.frequency || '');
      if (nGoldFreq && nPredFreq && nGoldFreq !== nPredFreq) return false;

      return true;
    }
  );

  // 4. diagnoses
  const { f1: diagnoses } = calculateSetF1(
    gold.diagnoses,
    predicted.diagnoses,
    (g, p) => {
      const descScore = fuzzyMatchString(g.description, p.description);
      if (descScore < 0.6) return false;
      // icd10 bonus (not technically negative if missing, but if exactly wrong it penalizes)
      if (g.icd10 && p.icd10 && g.icd10 !== p.icd10) return false;
      return true;
    }
  );

  // 5. plan
  const { f1: plan } = calculateSetF1(
    gold.plan,
    predicted.plan,
    (g, p) => fuzzyMatchString(g, p) > 0.7
  );

  // 6. follow_up
  let followUpScore = 0;
  if (gold.follow_up.interval_days === predicted.follow_up.interval_days) {
    followUpScore += 0.5;
  }
  
  const gReason = gold.follow_up.reason || '';
  const pReason = predicted.follow_up.reason || '';
  
  if (gReason === '' && pReason === '') {
    followUpScore += 0.5;
  } else {
    followUpScore += fuzzyMatchString(gReason, pReason) * 0.5;
  }
  const follow_up = followUpScore;

  // Hallucinations
  const hallucinationCount = detectHallucinations(transcript, predicted);

  const overallF1 = (chief_complaint + vitals + medications + diagnoses + plan + follow_up) / 6.0;

  return {
    scores: {
      chief_complaint,
      vitals,
      medications,
      diagnoses,
      plan,
      follow_up
    },
    overallF1,
    hallucinationCount
  };
}
