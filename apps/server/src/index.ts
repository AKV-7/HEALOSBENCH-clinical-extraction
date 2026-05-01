import { auth } from "@test-evals/auth";
import { env } from "@test-evals/env/server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { executeRun } from "./services/runner.service";
import { streamSSE } from "hono/streaming";

const app = new Hono();

app.use(logger());
app.use(
  "/*",
  cors({
    origin: env.CORS_ORIGIN,
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  }),
);

app.on(["POST", "GET"], "/api/auth/*", (c) => auth.handler(c.req.raw));

app.get("/", (c) => {
  return c.text("OK");
});

app.post("/api/v1/runs", async (c) => {
  const body = await c.req.json();
  const { strategy = 'zero_shot', model = 'claude-haiku-4-5-20251001', force = false } = body;
  
  // Return SSE stream
  return streamSSE(c, async (stream) => {
    try {
      await stream.writeSSE({ event: "start", data: JSON.stringify({ strategy, model }) });
      await executeRun({
        strategy,
        model,
        force,
        onProgress: async (caseId, result) => {
          await stream.writeSSE({
            event: "progress",
            data: JSON.stringify({ caseId, status: result.status, f1: result.overallF1, stats: result.stats })
          });
        }
      });
      await stream.writeSSE({ event: "complete", data: JSON.stringify({ success: true }) });
    } catch (e: any) {
      await stream.writeSSE({ event: "error", data: JSON.stringify({ error: e.message }) });
    }
  });
});

export default app;