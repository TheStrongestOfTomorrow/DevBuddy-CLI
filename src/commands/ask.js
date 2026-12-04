// `devbuddy ask "<question>"` — AI Q&A in the terminal.
//
// v1.4.0:
//   - `--json` really outputs JSON now (it used to stream plain text).
//   - Pipe context in: `cat error.log | devbuddy ask "why does this fail?"`
//     (auto-detected when stdin is a pipe/redirect, or forced with --stdin).
//   - Attach files: `devbuddy ask "review this" --file src/app.js`.

import { completeWithRetry, completeStream, isOnboarded, isAuthenticated, warnRateLimit, getActiveProvider, getActiveModel } from "../ai/providers.js";
import { loadConfig } from "../store.js";
import { systemPromptSuffix, findDevbuddyMd } from "../prompt.js";
import { readFileSync, fstatSync } from "node:fs";
import * as ui from "../ui.js";

const MAX_CONTEXT_CHARS = 200_000;

function requireOnboarding() {
  if (!isOnboarded()) {
    ui.error(
      "DevBuddy is not onboarded yet.\n" +
      "  Run: devbuddy onboard\n" +
      "  (one-time setup, ~1 minute — picks provider + API key + model)"
    );
    process.exit(1);
  }
  if (!isAuthenticated()) {
    const p = getActiveProvider();
    ui.error(
      `No API key set for ${p.name}.\n` +
      `  Re-run: devbuddy onboard --force\n` +
      `  (or)   devbuddy auth set <key>`
    );
    process.exit(1);
  }
}

// Read piped/redirected stdin. Auto-detection only fires for FIFOs (pipes),
// regular files (redirects), and sockets (programmatic pipes) — never for
// TTYs or character devices like /dev/null, so plain `devbuddy ask "hi"`
// never blocks on an open stdin.
function readStdinContext(force) {
  try {
    const st = fstatSync(0);
    const piped = st.isFIFO() || st.isFile() || st.isSocket();
    if (!force && !piped) return null;
    if (!force && st.isFile() && st.size === 0) return null;
    const text = readFileSync(0, "utf8");
    if (!text.trim()) return null;
    return text.length > MAX_CONTEXT_CHARS
      ? text.slice(0, MAX_CONTEXT_CHARS) + "\n... (truncated)"
      : text;
  } catch {
    return null;
  }
}

function readFileContext(paths) {
  const blocks = [];
  for (const p of paths) {
    let text;
    try {
      text = readFileSync(p, "utf8");
    } catch (e) {
      ui.error(`cannot read --file '${p}': ${e.message}`);
      process.exit(1);
    }
    if (text.length > MAX_CONTEXT_CHARS) {
      text = text.slice(0, MAX_CONTEXT_CHARS) + "\n... (truncated)";
    }
    blocks.push({ path: p, content: text });
  }
  return blocks;
}

export function register(program) {
  program
    .command("ask <question...>")
    .description("Ask any question, get an AI answer in the terminal. Pipe stdin or attach --file for context.")
    .option("-s, --system <prompt>", "Override the system prompt.")
    .option("-m, --model <name>", "Override the model for this call.")
    .option("--max-tokens <n>", "Max output tokens.", "1024")
    .option("--json", "Output raw JSON instead of pretty text (disables streaming).")
    .option("--no-stream", "Disable streaming (wait for full response).")
    .option("--thinking", "Enable step-by-step thinking (default: off for one-shot commands).")
    .option("--file <path>", "Attach a file as context (repeatable).", (v, acc) => { (acc || []).push(v); return acc; }, [])
    .option("--stdin", "Read context from stdin even if it is not a pipe/redirect.")
    .action(async (questionParts, opts) => {
      requireOnboarding();
      const question = questionParts.join(" ").trim();
      if (!question) { ui.error("question is required"); process.exit(1); }

      // Keep stdout pure JSON in --json mode — notices go to stderr only.
      if (!opts.json) warnRateLimit();

      const cfg = loadConfig();
      const dbMd = findDevbuddyMd();
      const system =
        opts.system ||
        `You are a helpful, concise developer assistant. Answer in ${cfg.language}. ` +
        `Prefer clear explanations over long essays. Use code blocks when useful.` +
        (opts.thinking ? ` Think step-by-step before answering. Show your reasoning, then give the final answer.` : "") +
        systemPromptSuffix();

      // Gather extra context: attached files + piped stdin.
      const fileBlocks = readFileContext(opts.file || []);
      const stdinText = readStdinContext(Boolean(opts.stdin));
      const contextBlocks = [
        ...fileBlocks.map((b) => `--- File: ${b.path} ---\n${b.content}`),
        ...(stdinText ? [`--- Piped input (stdin) ---\n${stdinText}`] : []),
      ];
      const fullPrompt = contextBlocks.length > 0
        ? `${question}\n\n${contextBlocks.join("\n\n")}`
        : question;

      if (!opts.json) {
        if (dbMd) ui.muted(`using project context: ${dbMd.path}`);
        for (const b of fileBlocks) ui.muted(`attached file: ${b.path} (${b.content.length} chars)`);
        if (stdinText) ui.muted(`piped stdin: ${stdinText.length} chars`);
      }

      // Streaming path (default) — never used for --json, which must emit
      // exactly one parseable JSON object on stdout.
      if (opts.stream !== false && !opts.json) {
        ui.blank();
        try {
          await completeStream(fullPrompt, {
            system,
            model: opts.model,
            maxTokens: parseInt(opts.maxTokens, 10) || 1024,
            onToken: (chunk) => process.stdout.write(chunk),
          });
          ui.blank(); ui.blank();
        } catch (e) {
          ui.error(e?.message || String(e));
          process.exit(1);
        }
        return;
      }

      // Non-streaming path (--no-stream or --json)
      const spinner = new ui.Spinner("Thinking");
      if (!opts.json) spinner.start();

      try {
        const answer = await completeWithRetry(
          fullPrompt,
          { system, model: opts.model, maxTokens: parseInt(opts.maxTokens, 10) || 1024 },
          2
        );
        spinner.succeed();

        if (opts.json) {
          ui.printJson({
            question,
            provider: getActiveProvider().id,
            model: opts.model || getActiveModel(),
            context: dbMd ? dbMd.path : null,
            contextFiles: fileBlocks.map((b) => b.path),
            stdin: Boolean(stdinText),
            answer,
          });
          return;
        }
        ui.blank();
        ui.body(answer);
        ui.blank();
      } catch (e) {
        spinner.fail();
        ui.error(e?.message || String(e));
        process.exit(1);
      }
    });
}
