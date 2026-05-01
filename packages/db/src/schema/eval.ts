import { relations } from "drizzle-orm";
import { pgTable, text, timestamp, integer, jsonb, real, index } from "drizzle-orm/pg-core";

export const runs = pgTable("run", {
  id: text("id").primaryKey(), // Generate UUID in app layer
  strategy: text("strategy").notNull(), // 'zero_shot', 'few_shot', 'cot'
  model: text("model").notNull(),
  promptHash: text("prompt_hash").notNull(),
  status: text("status").notNull(), // 'pending', 'running', 'completed', 'error'
  totalCases: integer("total_cases").notNull().default(0),
  completedCases: integer("completed_cases").notNull().default(0),
  overallF1: real("overall_f1"),
  costUsd: real("cost_usd").default(0),
  durationMs: integer("duration_ms").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const caseEvals = pgTable("case_eval", {
  id: text("id").primaryKey(),
  runId: text("run_id")
    .notNull()
    .references(() => runs.id, { onDelete: "cascade" }),
  transcriptId: text("transcript_id").notNull(), // e.g. "case_001.txt"
  status: text("status").notNull(), // 'pending', 'success', 'schema_error', 'api_error'
  predictedData: jsonb("predicted_data"),
  scores: jsonb("scores"), // field-level scores mapped out
  hallucinationCount: integer("hallucination_count").default(0),
  llmTrace: jsonb("llm_trace"), // list of raw trace requests
  tokensIn: integer("tokens_in").default(0),
  tokensOut: integer("tokens_out").default(0),
  cacheReadTokens: integer("cache_read_tokens").default(0),
  cacheWriteTokens: integer("cache_write_tokens").default(0),
  costUsd: real("cost_usd").default(0),
  durationMs: integer("duration_ms").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
}, (table) => [
  index("case_eval_runId_idx").on(table.runId),
  index("case_eval_transcriptId_idx").on(table.transcriptId)
]);

export const runsRelations = relations(runs, ({ many }) => ({
  caseEvals: many(caseEvals),
}));

export const caseEvalsRelations = relations(caseEvals, ({ one }) => ({
  run: one(runs, {
    fields: [caseEvals.runId],
    references: [runs.id],
  }),
}));
