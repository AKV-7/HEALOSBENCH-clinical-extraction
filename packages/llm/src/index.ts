import Anthropic from '@anthropic-ai/sdk';
import { ClinicalSchema, ClinicalExtraction } from '@healos/shared';
import { z } from 'zod';
import * as crypto from 'crypto';

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY || 'dummy_string_for_typing', 
});

export type Strategy = 'zero_shot' | 'few_shot' | 'cot';

// Pricing for claude-3-5-haiku-20241022 per 1M tokens
const REQ_PRICE_IN = 0.25;
const REQ_PRICE_OUT = 1.25;
const REQ_PRICE_CACHE_WRITE = 0.3125;
const REQ_PRICE_CACHE_READ = 0.025;

export interface TraceEvent {
  attempt: number;
  input: any[];
  output: any;
  error?: string;
}

export interface ExtractionResult {
  extraction: ClinicalExtraction | null;
  status: 'success' | 'schema_error' | 'api_error';
  promptHash: string;
  trace: TraceEvent[];
  stats: {
    tokensIn: number;
    tokensOut: number;
    cacheRead: number;
    cacheWrite: number;
    costUsd: number;
    durationMs: number;
  };
}

const extractionTool = {
  name: 'extract_clinical_data',
  description: 'Extract structured clinical data from the transcript',
  input_schema: {
    type: 'object' as const,
    properties: {
      chief_complaint: { type: 'string', description: 'Patient reason for visit' },
      vitals: {
        type: 'object',
        properties: {
          bp: { type: ['string', 'null'], description: "Blood pressure as systolic/diastolic mmHg" },
          hr: { type: ['number', 'null'] },
          temp_f: { type: ['number', 'null'] },
          spo2: { type: ['number', 'null'] },
        },
      },
      medications: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            dose: { type: ['string', 'null'] },
            frequency: { type: ['string', 'null'] },
            route: { type: ['string', 'null'] },
          },
        },
      },
      diagnoses: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            description: { type: 'string' },
            icd10: { type: 'string' },
          },
        },
      },
      plan: { type: 'array', items: { type: 'string' } },
      follow_up: {
        type: 'object',
        properties: {
          interval_days: { type: ['number', 'null'] },
          reason: { type: ['string', 'null'] },
        },
      },
    },
    required: ['chief_complaint', 'vitals', 'medications', 'diagnoses', 'plan', 'follow_up'],
  },
};

export async function extractTranscript(
  transcript: string,
  strategy: Strategy,
  model = 'claude-haiku-4-5-20251001'
): Promise<ExtractionResult> {
  const startTime = Date.now();
  const trace: TraceEvent[] = [];
  const stats = {
    tokensIn: 0,
    tokensOut: 0,
    cacheRead: 0,
    cacheWrite: 0,
    costUsd: 0,
    durationMs: 0
  };

  let systemPrompt = "You are an expert clinical data extraction assistant. You must extract structured information from the provided transcript according to the tool schema. DO NOT output any conversational text, ONLY output through the `extract_clinical_data` tool.\n\nHere is the schema requirements:\n- vitals.bp must be string like '120/80'\n- follow_up.interval_days must be an integer\n- Everything unmentioned should be null or omitted as per schema.";
  
  if (strategy === 'few_shot') {
    systemPrompt += `\n\n<example_transcript>
Doctor: So you're here for a cough?
Patient: Yea, 3 days now.
Doctor: BP is 120 over 80. Are you still taking lisinopril 10mg daily?
Patient: Yes.
Doctor: Ok, I diagnose acute bronchitis. Keep taking the lisinopril, rest, and follow up in 7 days.
</example_transcript>
<example_extraction>
{
  "chief_complaint": "Cough for 3 days",
  "vitals": { "bp": "120/80", "hr": null, "temp_f": null, "spo2": null },
  "medications": [{ "name": "lisinopril", "dose": "10mg", "frequency": "daily", "route": null }],
  "diagnoses": [{ "description": "Acute bronchitis" }],
  "plan": ["Rest"],
  "follow_up": { "interval_days": 7, "reason": "Check on bronchitis" }
}
</example_extraction>`;
  } else if (strategy === 'cot') {
    systemPrompt += "\n\nFirst, inside an assistant message, write out a step-by-step thinking process <thinking>...</thinking> analyzing each required field before invoking the extraction tool.";
  }

  // Create prompt hash for strict versioning
  const promptHash = crypto.createHash('sha256').update(systemPrompt + model + strategy).digest('hex');

  const messages: Anthropic.MessageParam[] = [];
  messages.push({ role: 'user', content: transcript });

  let attempt = 0;
  const maxAttempts = 3;

  while (attempt < maxAttempts) {
    attempt++;
    
    const requestInput = {
      model,
      max_tokens: 2000,
      system: [
        {
          type: 'text',
          text: systemPrompt,
          cache_control: { type: 'ephemeral' }
        } as any
      ],
      messages,
      tools: [extractionTool],
      tool_choice: { type: 'tool' as const, name: 'extract_clinical_data' }
    };

    try {
      const response = await anthropic.messages.create(requestInput);
      
      // Update token stats
      if (response.usage) {
        stats.tokensIn += response.usage.input_tokens || 0;
        stats.tokensOut += response.usage.output_tokens || 0;
        stats.cacheRead += (response.usage as any).cache_read_input_tokens || 0;
        stats.cacheWrite += (response.usage as any).cache_creation_input_tokens || 0;
      }

      const toolCalls = response.content.filter((block: any) => block.type === 'tool_use');
      
      trace.push({
        attempt,
        input: messages.map(m => ({ role: m.role, content: m.content })),
        output: response.content
      });

      if (toolCalls.length === 0) {
        messages.push({
          role: 'assistant',
          content: response.content
        }, {
          role: 'user',
          content: 'You forgot to call the extraction tool. Please output via the tool.'
        });
        continue;
      }

      const toolUse = toolCalls[0] as Anthropic.ToolUseBlock;
      
      try {
        // Validate schema
        const parsed = ClinicalSchema.parse(toolUse.input);
        
        stats.durationMs = Date.now() - startTime;
        stats.costUsd = 
          (stats.tokensIn / 1e6 * REQ_PRICE_IN) + 
          (stats.tokensOut / 1e6 * REQ_PRICE_OUT) + 
          (stats.cacheWrite / 1e6 * REQ_PRICE_CACHE_WRITE) + 
          (stats.cacheRead / 1e6 * REQ_PRICE_CACHE_READ);

        return {
          extraction: parsed,
          status: 'success',
          promptHash,
          trace,
          stats
        };
      } catch (e: any) {
        if (e instanceof z.ZodError) {
          const errorMessage = `Validation failed: ${e.message}. Please fix these JSON schema validation errors and try again.`;
          messages.push({
            role: 'assistant',
            content: response.content
          }, {
            role: 'user',
            content: errorMessage
          });
          trace[trace.length - 1].error = errorMessage;
        } else {
          throw e; // unknown error
        }
      }
    } catch (apiError: any) {
      // Catch network/API errors completely outside the validation loop
      trace.push({
        attempt,
        input: messages.map(m => ({ role: m.role, content: m.content })),
        output: null,
        error: apiError.message
      });
      if (apiError.status === 429 || apiError.status >= 500) {
        throw apiError; // bubble up for the Runner backoff to handle
      }
      break; 
    }
  }

  stats.durationMs = Date.now() - startTime;
  stats.costUsd = 
    (stats.tokensIn / 1e6 * REQ_PRICE_IN) + 
    (stats.tokensOut / 1e6 * REQ_PRICE_OUT) + 
    (stats.cacheWrite / 1e6 * REQ_PRICE_CACHE_WRITE) + 
    (stats.cacheRead / 1e6 * REQ_PRICE_CACHE_READ);

  return {
    extraction: null,
    status: 'schema_error',
    promptHash,
    trace,
    stats
  };
}