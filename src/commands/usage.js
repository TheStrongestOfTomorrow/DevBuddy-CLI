// `devbuddy usage` — real token-usage report (v1.5.0).
// Counters come from provider responses' usage blocks; requests where the
// API returned no usage are estimated (chars/4) and flagged as such.

import { getAggregateUsage, resetUsage } from "../ai/usage.js";
import * as ui from "../ui.js";

export function register(program) {
  program
    .command("usage")
    .description("Show token usage per provider/model (measured from API responses).")
    .option("--json", "Output raw JSON.")
    .option("--csv", "Output CSV (provider,model,requests,input,output,estimated)")
    .option("--reset", "Clear the lifetime usage counters.")
    .action((opts) => {
      if (opts.reset) {
        resetUsage();
        ui.ok("usage counters reset.");
        return;
      }

      const agg = getAggregateUsage();

      if (opts.json) {
        ui.printJson(agg);
        return;
      }

      if (opts.csv) {
        console.log("provider,model,requests,input_tokens,output_tokens,estimated_requests");
        for (const r of Object.values(agg.byModel)) {
          console.log(`${r.provider},${r.model},${r.requests},${r.inputTokens},${r.outputTokens},${r.estimatedRequests||0}`);
        }
        console.log(`total,,${agg.total.requests},${agg.total.inputTokens},${agg.total.outputTokens},${agg.total.estimatedRequests||0}`);
        return;
      }

      ui.title("devbuddy usage");
      ui.blank();

      if (agg.total.requests === 0) {
        ui.muted("(no usage recorded yet)");
        ui.muted("  every ask/chat/agent request is counted from v1.5.0 on.");
        return;
      }

      ui.kv("requests", String(agg.total.requests));
      ui.kv("input tokens", String(agg.total.inputTokens));
      ui.kv("output tokens", String(agg.total.outputTokens));
      if (agg.total.estimatedRequests > 0) {
        ui.kv("estimated", `${agg.total.estimatedRequests} request(s) had no API usage block (chars/4 estimate)`);
      }
      if (agg.updatedAt) ui.kv("last request", agg.updatedAt);
      ui.blank();

      ui.heading("per model");
      const rows = Object.values(agg.byModel).sort((a, b) => (b.inputTokens + b.outputTokens) - (a.inputTokens + a.outputTokens));
      for (const r of rows) {
        const est = r.estimatedRequests ? ui.theme.muted(` (${r.estimatedRequests} est)`) : "";
        console.log(`  ${ui.theme.value(ui.padDisplay(`${r.provider}/${r.model}`, 44))} ${ui.theme.muted(`${r.requests} req · ${r.inputTokens} in / ${r.outputTokens} out`)}${est}`);
      }
      ui.blank();
      ui.muted("Token counts are exact when the provider reports usage; prices vary per provider,");
      ui.muted("so no dollar figure is invented here. Reset with `devbuddy usage --reset`.");
    });
}
