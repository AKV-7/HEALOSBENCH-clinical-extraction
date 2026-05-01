import { parseArgs } from "util";
import { executeRun } from "./services/runner.service";

async function main() {
  const { values } = parseArgs({
    args: Bun.argv,
    options: {
      strategy: {
        type: "string",
      },
      model: {
        type: "string",
        default: "claude-haiku-4-5-20251001",
      },
      force: {
        type: "boolean",
        default: false,
      }
    },
    strict: true,
    allowPositionals: true,
  });

  const strategy = values.strategy as any;
  if (!strategy || !['zero_shot', 'few_shot', 'cot'].includes(strategy)) {
    console.error("Usage: bun run eval -- --strategy=<zero_shot|few_shot|cot> [--model=<model_name>]");
    process.exit(1);
  }

  console.log(`\n=== HEALOSBENCH CLI RUNNER ===\n`);
  console.log(`Starting EVAL run:\n- Strategy: ${strategy}\n- Model: ${values.model}\n- Force Override: ${values.force}`);

  let totalCases = 0;
  let totalCost = 0;
  let totalTime = 0;
  let overallF1 = 0;

  const results = await executeRun({
    strategy,
    model: values.model as string,
    force: values.force,
    onProgress: (caseId, res) => {
      totalCases++;
      totalCost += res.stats.costUsd;
      totalTime += res.stats.durationMs;
      overallF1 += res.overallF1 || 0;
      
      const statusIcon = res.status === 'success' ? '✅' : '❌';
      console.log(`[${caseId}] ${statusIcon} Status: ${res.status.padEnd(12)} | F1: ${(res.overallF1 || 0).toFixed(2)} | Cost: $${res.stats.costUsd.toFixed(4)} | Time: ${res.stats.durationMs}ms`);
    }
  });

  // Using results to fix unused variable error
  if (results && results.length > 0) {
    // Just referencing to avoid unused variable error
    console.log(`Processed ${results.length} case results`);
  }

  const avgF1 = totalCases > 0 ? overallF1 / totalCases : 0;
  
  console.log(`\n=== RUN COMPLETE ===`);
  console.log(`Total Cases: ${totalCases}`);
  console.log(`Total Cost : $${totalCost.toFixed(4)}`);
  console.log(`Total Time : ${(totalTime / 1000).toFixed(2)}s`);
  console.log(`Avg F1     : ${avgF1.toFixed(3)}\n`);
}

main().catch(e => {
  console.error("\n[Fatal Runner Error]", e);
  process.exit(1);
});