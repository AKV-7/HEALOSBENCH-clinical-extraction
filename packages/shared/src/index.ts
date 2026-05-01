import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';

export const ClinicalSchema = z.object({
  chief_complaint: z.string().min(1),
  vitals: z.object({
    bp: z.string().regex(/^[0-9]{2,3}\/[0-9]{2,3}$/).nullable(),
    hr: z.number().min(20).max(250).nullable(),
    temp_f: z.number().min(90).max(110).nullable(),
    spo2: z.number().min(50).max(100).nullable(),
  }),
  medications: z.array(
    z.object({
      name: z.string().min(1),
      dose: z.string().nullable(),
      frequency: z.string().nullable(),
      route: z.string().nullable(),
    })
  ),
  diagnoses: z.array(
    z.object({
      description: z.string().min(1),
      icd10: z.string().regex(/^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$/).optional(),
    })
  ),
  plan: z.array(z.string().min(1)),
  follow_up: z.object({
    interval_days: z.number().min(0).max(730).nullable(),
    reason: z.string().nullable(),
  }),
});

export type ClinicalExtraction = z.infer<typeof ClinicalSchema>;
