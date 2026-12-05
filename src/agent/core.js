// Agent core — v0.4 upgraded planner loop.
//
// New in v0.4:
//   - Planner mode (--plan): agent calls `plan` tool first, then executes
//     step-by-step with progress display.
//   - Streaming tool output: read_file etc. stream their first lines as
//     they execute, not after.
//   - Project memory: per-project memory file at ./.devbuddy/memory.md is
//     loaded as context. Agent can write to it via the run_shell tool or
//     by writing a special tool call.
//   - Parallel reads: agent can emit multiple parallel-safe tool calls in
//     a single turn via the PARALLEL: prefix.
//   - Auto-rollback: if a tool fails, all mutations from the current step
//     are rolled back automatically.
//   - Project context: DEVBUDDY.md is loaded and added to the system prompt.
//
// Inspired by OpenClaude (minimal core), Hermes (provider abstraction),
// Aider (auto-rollback), and Cline (planner mode + progress display).

import { completeWithTools, supportsNativeTools, getActiveProvider, getProvider } from "../ai/providers.js";
import { debugLog } from "../debug.js";
import { TOOLS, TOOL_NAMES, getToolNames, toolsForPrompt, executeTool, executeToolsParallel, resetSession, rollbackStep, clearBackups, getAllowedRoots, registerSubAgentTool } from "./tools.js";
import { registerMcpTools, cleanupMcp } from "./mcp-bridge.js";
import { registerPhoneTools, unregisterPhoneTools } from "./phone-tools.js";
import { systemPromptSuffix, findDevbuddyMd } from "../prompt.js";
import * as ui from "../ui.js";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

// Register the sub-agent tool once at module load.
registerSubAgentTool();

const MAX_STEPS_DEFAULT = 20;

// Plain-text tool protocol — used when the provider has no native
// function calling (cohere, legacy endpoints) or the server rejected
// `tools`. Also injected mid-run if a native turn gets downgraded.
function textProtocolPrompt() {
  return `To call a tool, emit EXACTLY this format on its own lines:

TOOL: <tool_name>
<json object of arguments>
END_TOOL

To call multiple PARALLEL-SAFE tools in one turn (read_file, list_files, glob_search), use:

PARALLEL:
TOOL: read_file
{"path": "src/a.js"}
END_TOOL
TOOL: read_file
{"path": "src/b.js"}
END_TOOL
END_PARALLEL`;
}

function buildSystemPrompt(task, { allowedRoots, plannerMode, projectMemory, native, maxSteps }) {
  const allowedStr = allowedRoots.map((r) => `  - ${r}`).join("\n");
  const plannerNote = plannerMode
    ? `\n\nPLANNER MODE: For non-trivial tasks, call the \`plan\` tool first with a list of steps. The user will see the plan, then you execute step by step. Update progress in your head — don't restate the plan between steps.`
    : "";

  const memoryNote = projectMemory
    ? `\n\nPROJECT MEMORY: There is a memory file at ./.devbuddy/memory.md containing notes from previous agent runs in this project. Read it before starting work; update it via write_file when you learn something worth remembering for next time.`
    : "";

  // v1.5.0: with native function calling the model gets real JSON schemas
  // via the API — no fragile text protocol needed (it stays as fallback).
  const protocol = native
    ? `Call tools using the API's native function/tool calling — the tool schemas are provided with every request. Emit tool calls, not prose descriptions of tool calls.`
    : `${toolsForPrompt()}

${textProtocolPrompt()}`;

  const parallelRule = native
    ? "1. By default, call only ONE tool per turn. Multiple tool calls in one turn are allowed only for read-only tools (read_file, list_files, glob_search)."
    : "1. By default, call only ONE tool per turn. Use PARALLEL only for read-only tools where you need multiple results at once.";

  return `You are DevBuddy Agent — a minimal coding agent that completes tasks by calling tools.

${protocol}

Rules:
${parallelRule}
2. Always read a file before editing it — know its current contents.
3. Path arguments are relative to one of the allowed roots (do not use absolute paths unless they fall within an allowed root).
4. After all your work is done, call finish with a one-paragraph summary.
5. Do NOT explain at length between tool calls — just emit the next tool call.
6. If a tool returns an error, fix your approach and try again (don't repeat identical calls).
7. Stay inside the allowed roots. Never access files outside them.
8. If a tool fails after you've made mutations in the same step, the mutations will be auto-rolled-back — don't try to undo them yourself, just retry differently.
9. Max ${maxSteps || MAX_STEPS_DEFAULT} tool calls before you must finish.
${plannerNote}${memoryNote}

Allowed roots:
${allowedStr}

Current working directory: ${process.cwd()}

${systemPromptSuffix()}

User's task: ${task}

Begin.`;
}

// Parse the model's text for tool calls. Returns array of { name, args } —
// usually length 1, but can be more for PARALLEL: blocks.
// Exported in v1.5.0 for unit tests (text protocol is now the fallback path).
export function parseToolCalls(text) {
  const calls = [];

  // PARALLEL: block
  const parallelMatch = text.match(/PARALLEL:\s*\n([\s\S]*?)\nEND_PARALLEL/);
  if (parallelMatch) {
    const block = parallelMatch[1];
    const re = /TOOL:\s*(\w+)\s*\n([\s\S]*?)\nEND_TOOL/g;
    let m;
    while ((m = re.exec(block)) !== null) {
      const name = m[1].trim();
      const argsRaw = m[2].trim();
      if (!TOOLS[name]) {
        calls.push({ name: null, error: `Unknown tool '${name}'` });
        continue;
      }
      try {
        calls.push({ name, args: JSON.parse(argsRaw) });
      } catch (e) {
        calls.push({ name, error: `Invalid JSON args: ${e.message}` });
      }
    }
    return { calls, raw: parallelMatch[0] };
  }

  // Single tool call
  const m = text.match(/TOOL:\s*(\w+)\s*\n([\s\S]*?)\nEND_TOOL/);
  if (!m) return { calls: [], raw: null };
  const name = m[1].trim();
  const argsRaw = m[2].trim();
  if (!TOOLS[name]) return { calls: [{ name: null, error: `Unknown tool '${name}'` }], raw: m[0] };
  try {
    return { calls: [{ name, args: JSON.parse(argsRaw) }], raw: m[0] };
  } catch (e) {
    return { calls: [{ name, error: `Invalid JSON args: ${e.message}` }], raw: m[0] };
  }
}

// Load project memory if it exists.
function loadProjectMemory() {
  const memPath = join(process.cwd(), ".devbuddy", "memory.md");
  if (!existsSync(memPath)) return "";
  try {
    return readFileSync(memPath, "utf8");
  } catch (e) {
    debugLog("project memory unreadable", e);
    return "";
  }
}

// Ensure memory dir exists.
function ensureMemoryDir() {
  const dir = join(process.cwd(), ".devbuddy");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

/**
 * Run the agent loop.
 */
export async function runAgent(task, opts = {}) {
  // v1.5.0 fix: DEVBUDDY_AGENT_MAX_STEPS was mentioned in the prompt but
  // never actually honored. Precedence: explicit opts > env > config > 20.
  const envMax = parseInt(process.env.DEVBUDDY_AGENT_MAX_STEPS || "", 10);
  const maxSteps = opts.maxSteps
    || (Number.isFinite(envMax) && envMax > 0 ? envMax : 0)
    || opts.cfgMaxSteps
    || MAX_STEPS_DEFAULT;
  const yolo = !!opts.yolo;
  const plannerMode = !!opts.plan;
  const allowExtra = opts.allow || [];

  // Reset the session-scoped allowlist + rollback buffer
  resetSession(allowExtra);
  const allowedRoots = getAllowedRoots();

  // Discover and register MCP tools (best-effort, non-blocking on failure)
  let mcpToolNames = [];
  try {
    mcpToolNames = await registerMcpTools();
    if (mcpToolNames.length > 0) {
      ui.muted(`mcp: ${mcpToolNames.length} tool(s) from configured servers`);
    }
  } catch (e) {
    ui.warn(`mcp discovery failed: ${e.message}`);
  }

  // Register phone control tools if enabled (--phone flag or config)
  let phoneToolCount = 0;
  const { loadConfig } = await import("../store.js");
  const cfg = loadConfig();
  const phoneEnabled = (opts.phone || cfg.phoneControlEnabled) && cfg.phoneControlTrusted;
  if (phoneEnabled) {
    const { getActiveProviderId } = await import("../ai/providers.js");
    const providerId = getActiveProviderId();
    if (providerId !== "ollama") {
      ui.warn(`phone control requires Ollama (active: ${providerId}). phone tools NOT registered.`);
    } else {
      const phoneMode = cfg.phoneControlMode || "adb";
      const rishPath = cfg.phoneControlRishPath || "";
      phoneToolCount = await registerPhoneTools(phoneMode, rishPath);
      ui.warn(`⚠️ phone control ACTIVE (${phoneMode} mode${rishPath ? `, rish: ${rishPath}` : ""}, ${phoneToolCount} tools). Agent can control your phone.`);
    }
  }

  // Load project memory (if any)
  const projectMemory = loadProjectMemory();

  // v1.5.0: native tool calling when the provider supports it. Schemas are
  // built AFTER MCP/phone registration so dynamically added tools are
  // included. The text TOOL: protocol remains as an automatic fallback.
  const provider = opts.provider ? (getProvider(opts.provider) || getActiveProvider()) : getActiveProvider();
  let native = supportsNativeTools(provider);
  const toolSchemas = Object.entries(TOOLS).map(([name, t]) => ({
    name,
    description: t.description,
    inputSchema: t.inputSchema || { type: "object", properties: {} },
  }));
  let fallbackNotified = false;

  const history = [
    { role: "system", content: buildSystemPrompt(task, { allowedRoots, plannerMode, projectMemory: Boolean(projectMemory), native, maxSteps }) },
  ];

  if (projectMemory) {
    // Pre-seed the history with the memory content as context the agent sees.
    // (We don't include it in the system prompt directly to keep that terse.)
    history.push({
      role: "assistant",
      content: `(I've loaded the project memory file. Notes from previous runs in this project:)\n\n${projectMemory.slice(0, 2000)}`,
    });
    history.push({
      role: "user",
      content: "Got it — I'll keep that in mind. Continue with the task.",
    });
  }

  let steps = 0;
  let summary = "";
  let planShown = false;
  const usageTotal = { inputTokens: 0, outputTokens: 0, estimatedRequests: 0 };

  ui.title("devbuddy agent");
  ui.muted(`task: ${task}`);
  ui.muted(`mode: ${yolo ? "yolo (no confirms)" : "confirm-on-mutate"}${plannerMode ? " + planner" : ""}`);
  ui.muted(`tools: ${native ? `native function calling (${provider.name})` : "text protocol (no native tool support)"}`);
  ui.muted(`max-steps: ${maxSteps}`);
  ui.muted(`allowed roots:`);
  for (const r of allowedRoots) ui.muted(`  - ${r}`);
  if (projectMemory) {
    ui.muted(`project memory: loaded (${projectMemory.length} chars from ./.devbuddy/memory.md)`);
  }
  const dbMd = findDevbuddyMd();
  if (dbMd) {
    ui.muted(`project context: ${dbMd.path}`);
  }
  ui.blank();

  while (steps < maxSteps) {
    steps++;
    ui.heading(`step ${steps}/${maxSteps}`);

    // v1.5.0: one model turn via native function calling where supported,
    // plain-text TOOL: protocol otherwise (automatic fallback).
    let turn;
    try {
      turn = await completeWithTools(history, {
        model: opts.model,
        provider: opts.provider,
        maxTokens: 2048,
        temperature: 0.2,
        tools: native ? toolSchemas : undefined,
      });
    } catch (e) {
      ui.error(`model call failed: ${e.message}`);
      break;
    }
    if (turn.usage) {
      usageTotal.inputTokens += turn.usage.inputTokens;
      usageTotal.outputTokens += turn.usage.outputTokens;
      if (turn.usage.estimated) usageTotal.estimatedRequests++;
    }

    const assistantText = turn.text || "";
    let calls;
    let nativeTurn = false;

    if (turn.toolCalls?.length) {
      nativeTurn = true;
      calls = turn.toolCalls.map((tc) => {
        if (tc.parseError) return { id: tc.id, name: tc.name, error: tc.parseError };
        if (!TOOLS[tc.name]) return { id: tc.id, name: null, error: `Unknown tool '${tc.name}'` };
        return { id: tc.id, name: tc.name, args: tc.args || {} };
      });
      history.push({ role: "assistant", content: assistantText, toolCalls: turn.toolCalls });
    } else {
      // Server rejected `tools` mid-run → teach the model the text protocol
      // once, then keep parsing TOOL: blocks from its replies.
      if (native && turn.native === false && !fallbackNotified) {
        fallbackNotified = true;
        native = false;
        ui.warn("provider rejected native tools — falling back to text protocol.");
        history.push({
          role: "user",
          content: `Native tool calling is unavailable. Use this text protocol instead:\n\n${textProtocolPrompt()}\n\nContinue the task.`,
        });
      }
      history.push({ role: "assistant", content: assistantText });
      calls = parseToolCalls(assistantText).calls;
    }

    // Feed one tool result back in the right dialect: a real `tool` message
    // for native turns (every tool_call_id must get a reply), a plain user
    // turn for the text protocol.
    const pushResult = (call, resultStr) => {
      const trimmed = resultStr.length > 4000
        ? resultStr.slice(0, 4000) + `\n... (truncated, ${resultStr.length - 4000} more chars)`
        : resultStr;
      if (nativeTurn && call.id) {
        history.push({ role: "tool", toolCallId: call.id, name: call.name || "unknown", content: trimmed });
      } else {
        history.push({
          role: "user",
          content: `Tool ${call.name || "(unknown)"} result:\n${trimmed}\n\nContinue. Call the next tool, or call finish.`,
        });
      }
    };

    if (calls.length === 0) {
      const trimmed = assistantText.trim();
      if (trimmed) {
        ui.muted(`(model said, no tool call): ${trimmed.slice(0, 200)}`);
      }
      history.push({
        role: "user",
        content:
          "You did not call a tool. Either call a tool now, or call `finish` with a summary. " +
          "Do not output anything except a tool call.",
      });
      continue;
    }

    // Special handling for `plan` tool: display nicely, mark plan shown.
    if (calls.length === 1 && calls[0].name === "plan" && !calls[0].error) {
      try {
        const planText = await TOOLS.plan.run(calls[0].args);
        ui.heading("plan");
        console.log(ui.theme.value(planText));
        ui.blank();
        planShown = true;
        pushResult(calls[0], `Plan accepted. Begin executing step 1 now.\n${planText}`);
        clearBackups();
        continue;
      } catch (e) {
        ui.warn(`plan failed: ${e.message}`);
        pushResult(calls[0], `Plan call failed: ${e.message}`);
        continue;
      }
    }

    // Clear backups at the start of each step (only rollback within a step)
    clearBackups();

    // Single tool call (most common path)
    if (calls.length === 1) {
      const call = calls[0];
      if (call.error) {
        ui.warn(`parse error: ${call.error}`);
        pushResult(call, `ERROR: ${call.error}. Try again.`);
        continue;
      }

      ui.kv("tool", call.name);

      // Stream preview: for read_file/list_files, show first lines as they execute.
      let result;
      try {
        result = await executeTool(call.name, call.args, { yolo });
        _previewResult(result);
      } catch (e) {
        // Auto-rollback any mutations from this step
        const rolledBack = rollbackStep();
        if (rolledBack > 0) {
          ui.warn(`tool failed (${e.message}). rolled back ${rolledBack} mutation(s) in this step.`);
        } else {
          ui.error(`tool failed: ${e.message}`);
        }
        result = `ERROR: ${e.message}`;
      }

      pushResult(call, typeof result === "string" ? result : JSON.stringify(result));

      if (call.name === "finish") {
        summary = call.args.summary || "(no summary)";
        ui.blank();
        ui.ok("agent finished.");
        break;
      }
      continue;
    }

    // Multiple calls. Parallel only when ALL are read-only/parallel-safe —
    // this also fixes the old crash when a text PARALLEL: block contained
    // a mutating tool (executeToolsParallel threw unhandled).
    const allParallelSafe = calls.every((c) => !c.error && TOOLS[c.name]?.parallelSafe);

    if (allParallelSafe) {
      ui.kv("tools (parallel)", calls.map((c) => c.name).join(", "));
      const results = await executeToolsParallel(calls, { yolo });
      let ri = 0;
      for (const call of calls) {
        const r = results[ri++];
        const str = r.ok
          ? (typeof r.result === "string" ? r.result : JSON.stringify(r.result))
          : `ERROR: ${r.error}`;
        pushResult(call, str);
        if (call.name === "finish") summary = call.args?.summary || "(no summary)";
      }
      _previewResult(results.map((r) => (r.ok ? `${r.name}: ok` : `${r.name}: ERROR: ${r.error}`)).join("\n"));
      if (calls.some((c) => c.name === "finish")) {
        ui.blank();
        ui.ok("agent finished.");
        break;
      }
      continue;
    }

    // Mixed/mutating multi-call turn → sequential, with per-call rollback.
    ui.kv("tools (sequential)", calls.map((c) => c.name || "(parse error)").join(", "));
    let finished = false;
    for (const call of calls) {
      if (call.error) {
        ui.warn(`parse error: ${call.error}`);
        pushResult(call, `ERROR: ${call.error}`);
        continue;
      }
      ui.kv("tool", call.name);
      let result;
      try {
        result = await executeTool(call.name, call.args, { yolo });
        _previewResult(result);
      } catch (e) {
        const rolledBack = rollbackStep();
        if (rolledBack > 0) {
          ui.warn(`tool failed (${e.message}). rolled back ${rolledBack} mutation(s).`);
        } else {
          ui.error(`tool failed: ${e.message}`);
        }
        result = `ERROR: ${e.message}`;
      }
      pushResult(call, typeof result === "string" ? result : JSON.stringify(result));
      if (call.name === "finish") {
        summary = call.args.summary || "(no summary)";
        finished = true;
      }
    }
    if (finished) {
      ui.blank();
      ui.ok("agent finished.");
      break;
    }
  }

  if (steps >= maxSteps && !summary) {
    summary = `(stopped at max-steps=${maxSteps})`;
    ui.warn(`hit max-steps (${maxSteps}). stopping.`);
  }

  // Offer to save project memory
  if (projectMemory !== undefined) {
    // We don't auto-write; just inform the user.
    ui.muted(`tip: update ./.devbuddy/memory.md to save notes for next time`);
  }

  // Disconnect MCP servers
  try { await cleanupMcp(); } catch (e) { debugLog("mcp cleanup failed", e); }
  if (phoneToolCount > 0) {
    try { await unregisterPhoneTools(); } catch (e) { debugLog("phone tools unregister failed", e); }
  }

  ui.blank();
  ui.heading("summary");
  ui.body(summary || "(no summary)");
  if (usageTotal.inputTokens || usageTotal.outputTokens) {
    ui.muted(`tokens: ${usageTotal.inputTokens} in / ${usageTotal.outputTokens} out${usageTotal.estimatedRequests ? ` (${usageTotal.estimatedRequests} request(s) estimated)` : " (measured)"}`);
  }

  return { steps, summary, history, planShown, usage: usageTotal };
}

function _previewResult(result) {
  if (!result) return;
  const str = typeof result === "string" ? result : JSON.stringify(result);
  if (str === "(skipped by user)") return;
  const preview = str.split("\n").slice(0, 4).join("\n").slice(0, 300);
  ui.muted(`  → ${preview}${str.length > 300 ? "…" : ""}`);
}
