// Unit tests for agent-loop internals (v1.5.0).
//
//   node test/unit.mjs   (also run by `npm test`)
//
// Direct module imports — no CLI spawning, no network. Covers the text
// protocol parser, neutral↔OpenAI/Anthropic message conversion, native-tool
// support detection, tool JSON schemas, allowlist enforcement, auto-rollback,
// usage estimation/recording, and config load/save hardening.

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, statSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// Isolated HOME BEFORE importing src (ui.js resolves APP_DIR at load).
const HOME = mkdtempSync(join(tmpdir(), "devbuddy-unit-home-"));
const PROJECT = mkdtempSync(join(tmpdir(), "devbuddy-unit-proj-"));
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
process.env.NO_COLOR = "1";
process.chdir(PROJECT);

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.error(`  ✗ ${name}\n    ${e.message}`);
  }
}

console.log("devbuddy unit tests (agent internals)\n");

const { parseToolCalls } = await import(join(ROOT, "src", "agent", "core.js"));
const { supportsNativeTools, messagesToOpenAI, messagesToAnthropic } = await import(join(ROOT, "src", "ai", "providers.js"));
const { TOOLS, resetSession, rollbackStep, clearBackups, isPathAllowed } = await import(join(ROOT, "src", "agent", "tools.js"));
const usage = await import(join(ROOT, "src", "ai", "usage.js"));
const store = await import(join(ROOT, "src", "store.js"));

// --- text protocol parser ----------------------------------------------------

await test("parseToolCalls: single call", () => {
  const { calls } = parseToolCalls('TOOL: read_file\n{"path": "a.js"}\nEND_TOOL');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "read_file");
  assert.deepEqual(calls[0].args, { path: "a.js" });
});

await test("parseToolCalls: PARALLEL block keeps order", () => {
  const text = 'PARALLEL:\nTOOL: read_file\n{"path": "a.js"}\nEND_TOOL\nTOOL: list_files\n{"path": "."}\nEND_TOOL\nEND_PARALLEL';
  const { calls } = parseToolCalls(text);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].name, "read_file");
  assert.equal(calls[1].name, "list_files");
});

await test("parseToolCalls: unknown tool → error entry, not a crash", () => {
  const { calls } = parseToolCalls('TOOL: no_such_tool\n{}\nEND_TOOL');
  assert.equal(calls.length, 1);
  assert.ok(calls[0].error.includes("Unknown tool"));
});

await test("parseToolCalls: invalid JSON → error entry", () => {
  const { calls } = parseToolCalls('TOOL: read_file\n{not json}\nEND_TOOL');
  assert.equal(calls.length, 1);
  assert.ok(calls[0].error.includes("Invalid JSON"));
});

await test("parseToolCalls: plain prose → no calls", () => {
  const { calls, raw } = parseToolCalls("I think we should refactor the module.");
  assert.equal(calls.length, 0);
  assert.equal(raw, null);
});

// --- native tool support + dialect conversion --------------------------------

await test("supportsNativeTools: chat + anthropic yes, cohere/responses/legacy no", () => {
  assert.equal(supportsNativeTools({ type: "openai_chat" }), true);
  assert.equal(supportsNativeTools({ type: "anthropic_messages" }), true);
  assert.equal(supportsNativeTools({ type: "cohere" }), false);
  assert.equal(supportsNativeTools({ type: "openai_responses" }), false);
  assert.equal(supportsNativeTools({ type: "openai_completions" }), false);
  assert.equal(supportsNativeTools({}), true); // default type = openai_chat
});

await test("messagesToOpenAI: assistant toolCalls → tool_calls, tool → tool_call_id", () => {
  const neutral = [
    { role: "system", content: "sys" },
    { role: "user", content: "go" },
    { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "read_file", args: { path: "x" } }] },
    { role: "tool", toolCallId: "c1", name: "read_file", content: "file body" },
  ];
  const out = messagesToOpenAI(neutral);
  assert.deepEqual(out[0], { role: "system", content: "sys" });
  assert.equal(out[2].tool_calls[0].id, "c1");
  assert.equal(out[2].tool_calls[0].type, "function");
  assert.equal(out[2].tool_calls[0].function.name, "read_file");
  assert.deepEqual(JSON.parse(out[2].tool_calls[0].function.arguments), { path: "x" });
  assert.equal(out[2].content, null); // empty content must be null, not ""
  assert.deepEqual(out[3], { role: "tool", tool_call_id: "c1", content: "file body" });
});

await test("messagesToAnthropic: system extracted, tool_use blocks built", () => {
  const neutral = [
    { role: "system", content: "sys one" },
    { role: "system", content: "sys two" },
    { role: "user", content: "go" },
    { role: "assistant", content: "working", toolCalls: [{ id: "t1", name: "write_file", args: { path: "x", content: "y" } }] },
    { role: "tool", toolCallId: "t1", name: "write_file", content: "Wrote 1 chars" },
  ];
  const { system, messages } = messagesToAnthropic(neutral);
  assert.equal(system, "sys one\n\nsys two");
  assert.equal(messages.length, 3);
  const assistant = messages[1];
  assert.equal(assistant.content[0].type, "text");
  assert.equal(assistant.content[1].type, "tool_use");
  assert.deepEqual(assistant.content[1].input, { path: "x", content: "y" });
  assert.equal(messages[2].content[0].type, "tool_result");
  assert.equal(messages[2].content[0].tool_use_id, "t1");
});

await test("messagesToAnthropic: consecutive tool results merge into ONE user turn", () => {
  const neutral = [
    { role: "assistant", content: "", toolCalls: [
      { id: "a", name: "read_file", args: { path: "1" } },
      { id: "b", name: "read_file", args: { path: "2" } },
    ] },
    { role: "tool", toolCallId: "a", name: "read_file", content: "one" },
    { role: "tool", toolCallId: "b", name: "read_file", content: "two" },
  ];
  const { messages } = messagesToAnthropic(neutral);
  assert.equal(messages.length, 2, "assistant + a single merged user turn");
  assert.equal(messages[1].role, "user");
  assert.equal(messages[1].content.length, 2);
  assert.equal(messages[1].content[0].tool_use_id, "a");
  assert.equal(messages[1].content[1].tool_use_id, "b");
});

// --- tool schemas -------------------------------------------------------------

await test("every registered tool exposes a valid object inputSchema", () => {
  for (const [name, t] of Object.entries(TOOLS)) {
    assert.ok(t.description, `${name} needs a description`);
    assert.ok(t.inputSchema, `${name} needs an inputSchema`);
    assert.equal(t.inputSchema.type, "object", `${name} schema must be an object`);
    assert.ok(t.inputSchema.properties, `${name} schema needs properties`);
  }
});

// --- allowlist + rollback -------------------------------------------------------

await test("allowlist: paths outside allowed roots are refused", async () => {
  resetSession([]);
  assert.equal(isPathAllowed(join(PROJECT, "ok.txt")), true);
  assert.equal(isPathAllowed("/etc/passwd"), false);
  await assert.rejects(
    () => TOOLS.read_file.run({ path: "/etc/passwd" }),
    /outside allowed roots/
  );
});

await test("allowlist: --allow grants an extra root", () => {
  const extra = mkdtempSync(join(tmpdir(), "devbuddy-unit-extra-"));
  resetSession([extra]);
  assert.equal(isPathAllowed(join(extra, "f.txt")), true);
  rmSync(extra, { recursive: true, force: true });
  resetSession([]);
});

await test("rollback: write_file creating a NEW file is undone (file deleted)", async () => {
  resetSession([]);
  clearBackups();
  await TOOLS.write_file.run({ path: "rollback-new.txt", content: "temp" });
  assert.ok(existsSync(join(PROJECT, "rollback-new.txt")));
  const n = rollbackStep();
  assert.equal(n, 1);
  assert.ok(!existsSync(join(PROJECT, "rollback-new.txt")), "new file should be deleted on rollback");
});

await test("rollback: edit_file restores the ORIGINAL content", async () => {
  resetSession([]);
  clearBackups();
  const f = join(PROJECT, "rollback-edit.txt");
  writeFileSync(f, "original body");
  await TOOLS.edit_file.run({ path: "rollback-edit.txt", old_string: "original", new_string: "mutated" });
  assert.equal(readFileSync(f, "utf8"), "mutated body");
  const n = rollbackStep();
  assert.equal(n, 1);
  assert.equal(readFileSync(f, "utf8"), "original body");
});

// --- usage tracking ---------------------------------------------------------------

await test("estimateTokens: ceil(chars/4), objects stringified", () => {
  assert.equal(usage.estimateTokens(""), 0);
  assert.equal(usage.estimateTokens("abcd"), 1);
  assert.equal(usage.estimateTokens("abcde"), 2);
  assert.ok(usage.estimateTokens({ a: "bbbb" }) > 0);
});

await test("recordUsage: measured tokens are NOT flagged estimated", () => {
  usage.resetUsage();
  const r = usage.recordUsage({ provider: "p", model: "m", inputTokens: 10, outputTokens: 5 });
  assert.equal(r.estimated, false);
  const s = usage.getSessionUsage();
  assert.equal(s.requests, 1);
  assert.equal(s.inputTokens, 10);
  assert.equal(s.outputTokens, 5);
  assert.equal(s.estimatedRequests, 0);
  const agg = usage.getAggregateUsage();
  assert.equal(agg.byModel["p/m"].inputTokens, 10);
});

await test("recordUsage: missing API usage falls back to flagged estimates", () => {
  usage.resetUsage();
  const r = usage.recordUsage({ provider: "p", model: "m", inputText: "12345678", outputText: "1234" });
  assert.equal(r.estimated, true);
  assert.equal(r.inputTokens, 2);
  assert.equal(r.outputTokens, 1);
  const agg = usage.getAggregateUsage();
  assert.equal(agg.total.estimatedRequests, 1);
  usage.resetUsage();
  assert.equal(usage.getAggregateUsage().total.requests, 0);
});

// --- config hardening ---------------------------------------------------------------

await test("saveConfig writes 0600; loadConfig tightens a 0644 file", () => {
  const cfg = store.loadConfig();
  store.saveConfig(cfg);
  const file = join(HOME, ".devbuddy", "config.json");
  if (process.platform !== "win32") {
    assert.equal(statSync(file).mode & 0o777, 0o600);
    chmodSync(file, 0o644);
    store.loadConfig();
    assert.equal(statSync(file).mode & 0o777, 0o600);
  }
});

await test("corrupt config → defaults WITH createdAt (no crash, no null)", () => {
  const file = join(HOME, ".devbuddy", "config.json");
  writeFileSync(file, "{definitely not json");
  const cfg = store.loadConfig();
  assert.ok(cfg.createdAt, "createdAt must be set on the corrupt-config path");
  assert.equal(cfg.onboardingComplete, false);
  store.saveConfig(cfg); // restore a valid file for any later imports
});

// --- teardown ------------------------------------------------------------------------

try { rmSync(HOME, { recursive: true, force: true }); } catch {}
try { rmSync(PROJECT, { recursive: true, force: true }); } catch {}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
