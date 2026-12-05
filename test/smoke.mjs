// Offline smoke tests for DevBuddy CLI (v1.5.0+).
//
// Runs the REAL CLI in child processes against an isolated HOME and a local
// mock OpenAI-compatible provider — no API keys, no internet needed.
//
//   npm test          (this file + test/unit.mjs)
//
// Covers: help/version, todos (edit/prio/--json/validation), config
// (theme validation, safe import/export), ask (--json, stdin, --file),
// benchmark per-provider routing, named-key scoping, streaming REPL,
// /theme //export //new, chat-id traversal guard, features --json,
// history recording, and unit checks for edit_file `$` handling,
// suggestions, and ANSI-safe box helpers.
//
// v1.5.0 additions: new provider registry (OpenCode Zen/Go + 6 more),
// 0600 config perms, measured token usage (ask/usage//cost), native
// tool-calling agent e2e (OpenAI + Anthropic dialects), text-protocol
// fallback, DEVBUDDY_AGENT_MAX_STEPS, env-var key switch, named-key
// scoping on switch/clear, `auth key add` masking, /model persistence,
// auto-compaction, custom providers in /provider, config-perms feature row.
//
// v1.5.2 addition: install.sh end-to-end (local clone + isolated npm
// prefix, warm npm cache) — copy-not-symlink install, temp cleanup
// without CWD crashes, and a Termux wrapper that forwards arguments.

import { spawnSync, spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync, statSync, chmodSync, lstatSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BIN = join(ROOT, "bin", "devbuddy.js");
const PKG_VERSION = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;

// --- isolated environment ----------------------------------------------------

const HOME = mkdtempSync(join(tmpdir(), "devbuddy-smoke-home-"));
const PROJECT = mkdtempSync(join(tmpdir(), "devbuddy-smoke-proj-"));
const APP = join(HOME, ".devbuddy");
mkdirSync(APP, { recursive: true });

// The install.sh test reuses the REAL user's npm cache (warmed by
// `npm install` / CI's `npm ci`) so the global install works offline.
const REAL_HOME = homedir();

// Unit-test imports must see the isolated HOME too (ui.js resolves it at
// module load), so set it before any dynamic import of src/.
process.env.HOME = HOME;
process.env.USERPROFILE = HOME;
process.env.NO_COLOR = "1";

// --- mock provider (separate process) ---------------------------------------------
// Echoes back which provider/key/model/prompt it saw, so tests can assert
// routing. /bad always fails with a detailed error body. It MUST run in its
// own process: spawnSync below blocks this runner's event loop, which would
// starve an in-process server and hang every AI test.

const serverProc = spawn(process.execPath, [join(ROOT, "test", "mock-provider.mjs")], {
  env: { ...process.env },
  stdio: ["ignore", "pipe", "inherit"],
});
const PORT = await new Promise((resolve, reject) => {
  let buf = "";
  const timer = setTimeout(() => reject(new Error("mock provider did not start in time")), 10_000);
  serverProc.stdout.on("data", (c) => {
    buf += c.toString();
    const m = buf.match(/PORT=(\d+)/);
    if (m) { clearTimeout(timer); resolve(parseInt(m[1], 10)); }
  });
  serverProc.on("exit", (code) => { clearTimeout(timer); reject(new Error(`mock provider exited early (${code})`)); });
});
const BASE = `http://127.0.0.1:${PORT}`;

// --- config --------------------------------------------------------------------

function writeConfig(overrides = {}) {
  const cfg = {
    onboardingComplete: true,
    onboardedAt: new Date().toISOString(),
    provider: "mock-a",
    providers: {
      "mock-a": { apiKey: "KEY-A", model: "mock-model-a" },
      "mock-b": { apiKey: "KEY-B", model: "mock-model-b" },
      "mock-bad": { apiKey: "KEY-BAD", model: "mock-model-bad" },
    },
    customProviders: {
      "mock-a": { id: "mock-a", name: "Mock A", type: "openai_chat", baseUrl: `${BASE}/a`, defaultModel: "mock-model-a", models: ["mock-model-a"], isCustom: true },
      "mock-b": { id: "mock-b", name: "Mock B", type: "openai_chat", baseUrl: `${BASE}/b`, defaultModel: "mock-model-b", models: ["mock-model-b"], isCustom: true },
      "mock-bad": { id: "mock-bad", name: "Mock Bad", type: "openai_chat", baseUrl: `${BASE}/bad`, defaultModel: "mock-model-bad", models: ["mock-model-bad"], isCustom: true },
    },
    namedKeys: {},
    activeKeyName: null,
    theme: "dark",
    autoUpdate: "off",
    stream: true,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
  writeFileSync(join(APP, "config.json"), JSON.stringify(cfg, null, 2));
  return cfg;
}
writeConfig();

function run(args, { input = "", cwd = PROJECT, env = {} } = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    env: { ...process.env, HOME, USERPROFILE: HOME, NO_COLOR: "1", ...env },
    cwd,
    input,
    encoding: "utf8",
    timeout: 30_000,
  });
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "" };
}

// --- tiny harness ----------------------------------------------------------------

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.error(`  ✗ ${name}\n    ${e.message}`);
  }
}
async function testAsync(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    console.error(`  ✗ ${name}\n    ${e.message}`);
  }
}

console.log(`devbuddy smoke tests (v${PKG_VERSION}) — home: ${HOME}`);

// --- CLI basics ---------------------------------------------------------------

test("--help shows dynamic version", () => {
  const r = run(["--help"]);
  assert.equal(r.status, 0);
  assert.ok(r.stdout.includes(`DevBuddy v${PKG_VERSION}`), "help should show package version");
});

test("--version matches package.json", () => {
  const r = run(["--version"]);
  assert.equal(r.stdout.trim(), PKG_VERSION);
});

// --- todos ----------------------------------------------------------------------

test("todo add/list/edit/prio/done + --json", () => {
  assert.equal(run(["todo", "add", "write", "tests", "-p", "high"]).status, 0);
  assert.equal(run(["todo", "add", "ship", "release"]).status, 0);
  const edit = run(["todo", "edit", "1", "write", "MORE", "tests"]);
  assert.equal(edit.status, 0);
  assert.ok(edit.stdout.includes("write MORE tests"));
  assert.equal(run(["todo", "prio", "2", "high"]).status, 0);
  assert.equal(run(["todo", "done", "2"]).status, 0);
  const json = run(["todo", "list", "--json"]);
  assert.equal(json.status, 0);
  const todos = JSON.parse(json.stdout);
  assert.equal(todos.length, 2);
  assert.equal(todos.find((t) => t.id === 1).text, "write MORE tests");
  assert.equal(todos.find((t) => t.id === 2).priority, "high");
  assert.equal(todos.find((t) => t.id === 2).done, true);
});

test("todo add rejects invalid priority (no silent downgrade)", () => {
  const r = run(["todo", "add", "bad", "prio", "-p", "banana"]);
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes("invalid priority"));
});

test("todo prio rejects invalid level", () => {
  const r = run(["todo", "prio", "1", "urgent"]);
  assert.equal(r.status, 1);
});

// --- config -----------------------------------------------------------------------

test("config set theme validates + stores", () => {
  assert.equal(run(["config", "set", "theme", "banana"]).status, 1);
  assert.equal(run(["config", "set", "theme", "light"]).status, 0);
  assert.equal(run(["config", "get", "theme"]).stdout.trim(), "light");
  run(["config", "set", "theme", "dark"]);
});

test("config export warns about plaintext keys", () => {
  const target = join(PROJECT, "backup.json");
  const r = run(["config", "export", target]);
  assert.equal(r.status, 0);
  assert.ok(existsSync(target));
  assert.ok(r.stdout.includes("PLAINTEXT"));
});

test("config import rejects non-objects", () => {
  const bad = join(PROJECT, "bad-import.json");
  writeFileSync(bad, JSON.stringify([1, 2, 3]));
  const r = run(["config", "import", bad]);
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes("not a config object"));
  // Config must be untouched.
  assert.equal(run(["config", "get", "provider"]).stdout.trim(), "mock-a");
});

test("config import merges partial backup over defaults", () => {
  const partial = join(PROJECT, "partial-import.json");
  writeFileSync(partial, JSON.stringify({ language: "te", theme: "light" }));
  const r = run(["config", "import", partial]);
  assert.equal(r.status, 0);
  assert.equal(run(["config", "get", "language"]).stdout.trim(), "te");
  // Defaults filled in for keys the backup didn't carry.
  assert.equal(run(["config", "get", "agentMaxSteps"]).stdout.trim(), "20");
  writeConfig(); // restore full test config
});

// --- ask: --json, stdin, --file -----------------------------------------------------

test("ask --json emits exactly one parseable JSON object", () => {
  const r = run(["ask", "hello", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  const obj = JSON.parse(r.stdout);
  assert.equal(obj.provider, "mock-a");
  assert.equal(obj.model, "mock-model-a");
  assert.ok(obj.answer.startsWith("mock-a:KEY-A:mock-model-a:hello"));
});

test("ask streams by default", () => {
  const r = run(["ask", "stream", "me"]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("mock-a:KEY-A:mock-model-a:stream me"));
});

test("ask auto-attaches piped stdin", () => {
  const r = run(["ask", "why does this fail?"], { input: "LOG LINE 42: ECONNREFUSED\n" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("LOG LINE 42"), "stdin content should reach the model");
});

test("ask --file attaches file context", () => {
  const f = join(PROJECT, "context.txt");
  writeFileSync(f, "SECRET-MARKER-123");
  const r = run(["ask", "review", "--file", f]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("SECRET-MARKER-123"));
  assert.ok(r.stdout.includes("attached file"));
});

test("ask surfaces provider error detail (streaming path)", () => {
  writeConfig({ provider: "mock-bad" });
  const r = run(["ask", "hi"]);
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes("boom detail from mock"), `stderr was: ${r.stderr}`);
  writeConfig();
});

// --- provider routing ---------------------------------------------------------------

test("benchmark tests EACH provider with its own key", () => {
  const r = run(["benchmark"]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("mock-a:KEY-A"), "mock-a row should use KEY-A");
  assert.ok(r.stdout.includes("mock-b:KEY-B"), "mock-b row should use KEY-B");
  // mock-bad fails by design — its row must show the provider's own error
  // detail (proving the request went to mock-bad, not the active provider).
  assert.ok(r.stdout.includes("Mock Bad") && r.stdout.includes("boom detail from mock"),
    "mock-bad row should show its own failure");
});

test("named key does not leak across providers", () => {
  writeConfig({
    namedKeys: { "b-key": { name: "b-key", key: "KEY-B-NAMED", provider: "mock-b" } },
    activeKeyName: "b-key",
    provider: "mock-a",
  });
  const r = run(["ask", "hello", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  const obj = JSON.parse(r.stdout);
  assert.ok(obj.answer.startsWith("mock-a:KEY-A:"), `active provider must keep its own key, got: ${obj.answer}`);
  writeConfig();
});

test("auth model lists models using the target provider's key", () => {
  writeConfig({
    namedKeys: { "b-key": { name: "b-key", key: "KEY-B-NAMED", provider: "mock-b" } },
    activeKeyName: "b-key",
    provider: "mock-a",
  });
  const r = run(["auth", "model"]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("model-seen-KEY-A"), `expected KEY-A to be used, got: ${r.stdout}`);
  writeConfig();
});

// --- REPL (piped) ---------------------------------------------------------------------

test("REPL: /help, /theme, /mode, /export, /new, /exit", () => {
  const r = run([], { input: "/help\n/theme light\n/mode\n/export\n/new\n/exit\n" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("slash commands"));
  assert.ok(r.stdout.includes("theme set to light"));
  assert.ok(r.stdout.includes("new chat started"));
  assert.ok(r.stdout.includes("chat saved. bye."));
  const exports = r.stdout.match(/exported \d+ message\(s\) → (\S+)/);
  assert.ok(exports, "export should report a target file");
  assert.ok(existsSync(join(PROJECT, exports[1])), "exported markdown should exist");
  assert.equal(run(["config", "get", "theme"]).stdout.trim(), "light");
  run(["config", "set", "theme", "dark"]);
});

test("REPL: streams a reply cleanly (spinner stops on first token)", () => {
  const r = run([], { input: "hello mock\n/exit\n" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("mock-a:KEY-A:mock-model-a:hello mock"));
  // The spinner must not paint over the reply: no braille frames mid-output.
  assert.ok(!/[⠋⠹⠸⠴⠦⠧⠇⠏]/.test(r.stdout), "spinner frames leaked into output");
});

test("REPL: /provider switch restores saved model + warns on missing key", () => {
  const r = run([], { input: "/provider mock-b\n/mode\n/exit\n" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("Switched to provider 'Mock B'"));
  assert.ok(r.stdout.includes("mock-model-b"), "saved model for mock-b should be restored");
});

// --- chat storage safety -----------------------------------------------------------------

test("chat alias launches the unified REPL", () => {
  const r = run(["chat"], { input: "/mode\n/exit\n" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(`devbuddy v${PKG_VERSION}`), "unified REPL banner expected");
  assert.ok(r.stdout.includes("theme"), "/mode should report the theme");
});

test("chat subcommands: list/show/export/rm round-trip", () => {
  const list = run(["chat", "list"]);
  assert.equal(list.status, 0);
  const ids = readdirSync(join(APP, "chats")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
  assert.ok(ids.length > 0, "earlier REPL tests should have saved chats");
  const id = ids[0];
  assert.equal(run(["chat", "show", id]).status, 0);
  const exp = run(["chat", "export", id]);
  assert.equal(exp.status, 0);
  assert.ok(exp.stdout.includes("# "), "markdown export expected");
  assert.equal(run(["chat", "rm", id]).status, 0);
  assert.ok(!existsSync(join(APP, "chats", `${id}.json`)));
});

test("chat ids with path traversal are rejected", () => {
  const r = run(["chat", "show", "../../etc/passwd"]);
  assert.equal(r.status, 1);
  assert.ok(r.stderr.includes("chat not found"));
  const rm = run(["chat", "rm", "..%2f..%2fetc"]);
  assert.equal(rm.status, 1);
});

// --- features / history --------------------------------------------------------------------

test("features --category core --json is parseable and includes theme", () => {
  const r = run(["features", "--category", "core", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.ok(report.features.some((f) => f.id === "theme" && f.status === "ok"));
});

test("history records commands", () => {
  run(["todo", "list"]);
  const r = run(["history", "-n", "10"]);
  assert.equal(r.status, 0);
  assert.ok(r.stdout.includes("todo list"));
});

// --- v1.5.0: providers, security, usage, native tools, auto-compaction ------------------------

test("auth providers lists the v1.5.0 providers", () => {
  const r = run(["auth", "providers"]);
  assert.equal(r.status, 0, r.stderr);
  for (const id of ["opencode_zen", "opencode_go", "deepseek", "gemini", "xai", "cerebras", "perplexity", "github_models"]) {
    assert.ok(r.stdout.includes(id), `provider list should include ${id}`);
  }
});

test("config.json is tightened to 0600 (API keys are private)", () => {
  if (process.platform === "win32") return; // POSIX modes only
  writeConfig(); // writes with default (world-readable) mode
  chmodSync(join(APP, "config.json"), 0o644);
  run(["config", "get", "theme"]); // any command loads config → tightens
  const mode = statSync(join(APP, "config.json")).mode & 0o777;
  assert.equal(mode, 0o600, `config.json should be 0600, got ${mode.toString(8)}`);
});

test("ask records MEASURED token usage from the provider", () => {
  writeConfig();
  run(["usage", "--reset"]);
  const r = run(["ask", "count me", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  const u = run(["usage", "--json"]);
  assert.equal(u.status, 0, u.stderr);
  const agg = JSON.parse(u.stdout);
  assert.ok(agg.total.requests >= 1, "usage should record the ask request");
  assert.equal(agg.total.inputTokens, 11, "prompt tokens come from the mock's usage block");
  assert.equal(agg.total.outputTokens, 7, "completion tokens come from the mock's usage block");
  assert.equal(agg.total.estimatedRequests, 0, "stream usage chunk should make this measured");
  assert.ok(agg.byModel["mock-a/mock-model-a"], "per-model row expected");
});

test("usage --reset clears the counters", () => {
  run(["usage", "--reset"]);
  const u = run(["usage", "--json"]);
  const agg = JSON.parse(u.stdout);
  assert.equal(agg.total.requests, 0);
});

// Agent end-to-end runs: each in its own project dir so markers don't collide.

function agentProject(name, providerId, type, route) {
  const dir = join(PROJECT, name);
  mkdirSync(dir, { recursive: true });
  const base = writeConfig();
  writeConfig({
    ...base,
    agentEnabled: true,
    provider: providerId,
    providers: { ...base.providers, [providerId]: { apiKey: "KEY-T", model: "mock-tool-model" } },
    customProviders: {
      ...base.customProviders,
      [providerId]: { id: providerId, name: `Mock ${name}`, type, baseUrl: `${BASE}/${route}`, defaultModel: "mock-tool-model", models: ["mock-tool-model"], isCustom: true },
    },
  });
  return dir;
}

test("agent: native OpenAI tool calling end-to-end", () => {
  const dir = agentProject("agent-native", "mock-t", "openai_chat", "t");
  const r = run(["agent", "run", "create", "the", "marker", "file", "--yolo"], { cwd: dir });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("native function calling"), "should announce native tool mode");
  assert.ok(r.stdout.includes("native run complete"), "finish summary expected");
  assert.equal(readFileSync(join(dir, "agent-marker.txt"), "utf8"), "native-tool-ok");
  assert.ok(r.stdout.includes("tokens:"), "agent should report token usage");
  writeConfig();
});

test("agent: native Anthropic tool_use end-to-end", () => {
  const dir = agentProject("agent-ant", "mock-ant", "anthropic_messages", "ant");
  const r = run(["agent", "run", "create", "the", "marker", "file", "--yolo"], { cwd: dir });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("native function calling"), "anthropic dialect supports native tools");
  assert.ok(r.stdout.includes("anthropic run complete"), "finish summary expected");
  assert.equal(readFileSync(join(dir, "ant-marker.txt"), "utf8"), "anthropic-tool-ok");
  writeConfig();
});

test("agent: falls back to TOOL: text protocol when server rejects tools", () => {
  const dir = agentProject("agent-fallback", "mock-badtools", "openai_chat", "badtools");
  const r = run(["agent", "run", "create", "the", "marker", "file", "--yolo"], { cwd: dir });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("falling back to text protocol"), "downgrade should be announced");
  assert.ok(r.stdout.includes("fallback run complete"), "finish summary expected");
  assert.equal(readFileSync(join(dir, "fallback-marker.txt"), "utf8"), "text-tool-ok");
  writeConfig();
});

test("agent: DEVBUDDY_AGENT_MAX_STEPS is honored", () => {
  const dir = agentProject("agent-loop", "mock-loop", "openai_chat", "loop");
  writeFileSync(join(dir, "loop.txt"), "round and round");
  const r = run(["agent", "run", "loop", "forever", "--yolo"], { cwd: dir, env: { DEVBUDDY_AGENT_MAX_STEPS: "1" } });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("max-steps: 1"), `env should set max-steps, got: ${r.stdout.slice(0, 400)}`);
  assert.ok(r.stdout.includes("hit max-steps (1)"), "loop should stop at the env limit");
  writeConfig();
});

test("auth switch accepts an env-var key (no stored key needed)", () => {
  writeConfig();
  const r = run(["auth", "switch", "gemini"], { env: { GEMINI_API_KEY: "env-key-for-test" } });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("Google Gemini"));
  writeConfig();
});

test("auth switch rejects a named key bound to a DIFFERENT provider", () => {
  writeConfig({
    namedKeys: { "b-key": { name: "b-key", key: "KEY-B-NAMED", provider: "mock-b" } },
    activeKeyName: "b-key",
  });
  const r = run(["auth", "switch", "deepseek"], { env: { DEEPSEEK_API_KEY: "" } });
  assert.equal(r.status, 1, "switching to a keyless provider must fail even with an active named key");
  writeConfig();
});

test("auth clear unselects a named key bound to the cleared provider", () => {
  writeConfig({
    namedKeys: { "a-key": { name: "a-key", key: "KEY-A-NAMED", provider: "mock-a" } },
    activeKeyName: "a-key",
  });
  const r = run(["auth", "clear", "mock-a"]);
  assert.equal(r.status, 0, r.stderr);
  const cfg = JSON.parse(readFileSync(join(APP, "config.json"), "utf8"));
  assert.equal(cfg.activeKeyName, null, "bound named key should be unselected");
  writeConfig();
});

test("history masks `auth key add` secrets (incl. oc_sk_ keys)", () => {
  const r = run(["auth", "key", "add", "smokekey", "oc_sk_SUPERSECRET123456"]);
  assert.equal(r.status, 0, r.stderr);
  const hist = readFileSync(join(APP, "history.jsonl"), "utf8");
  assert.ok(!hist.includes("SUPERSECRET"), "key must not land in history cleartext");
  assert.ok(hist.includes("auth key add"), "command itself should be recorded");
});

test("REPL /model persists to the provider config (not just the chat)", () => {
  writeConfig();
  const r = run([], { input: "/model mock-model-persisted\n/exit\n" });
  assert.equal(r.status, 0, r.stderr);
  const cfg = JSON.parse(readFileSync(join(APP, "config.json"), "utf8"));
  assert.equal(cfg.providers["mock-a"].model, "mock-model-persisted");
  writeConfig();
});

test("REPL auto-compacts at the configured threshold", () => {
  writeConfig({ autoCompactAt: 4 });
  const r = run([], { input: "first message\nsecond message\n/exit\n" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("auto-compacting"), "threshold should trigger auto-compaction");
  assert.ok(r.stdout.includes("Context compacted"), "compaction should succeed against the mock");
  writeConfig();
});

test("REPL /cost reports measured session usage", () => {
  writeConfig();
  const r = run([], { input: "hello usage\n/cost\n/exit\n" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("11 in / 7 out"), `measured tokens expected, got: ${r.stdout}`);
  assert.ok(r.stdout.includes("all measured"), "no estimates when the API reports usage");
});

test("REPL /provider lists custom providers too", () => {
  writeConfig();
  const r = run([], { input: "/provider\n/exit\n" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("mock-a"), "custom provider should be listed");
  assert.ok(r.stdout.includes("(custom)"), "custom tag expected");
  assert.ok(r.stdout.includes("opencode_zen"), "new built-ins should be listed");
});

test("features reports config-perms in storage category", () => {
  const r = run(["features", "--category", "storage", "--json"]);
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  const perms = report.features.find((f) => f.id === "config-perms");
  assert.ok(perms, "config-perms row expected");
  assert.equal(perms.status, "ok", "config should be 0600 after earlier tests");
});

// --- installer (Termux regression, v1.5.2) ----------------------------------------------------
// Runs scripts/install.sh against a LOCAL clone (DEVBUDDY_REPO_URL=repo root)
// and an isolated npm prefix, with PREFIX set so the Termux wrapper branch
// executes. Regression covers the three shipped bugs: dangling symlink after
// temp cleanup (`npm install -g .` links the folder), npm called from a
// deleted CWD (uv_cwd ENOENT), and the wrapper's "$@" expanded at install
// time (every `devbuddy <cmd>` became the bare REPL → onboarding error).

test("install.sh: copy install + working wrapper survive temp cleanup (Termux)", () => {
  if (process.platform === "win32") return; // bash installer, POSIX paths
  const IHOME = mkdtempSync(join(tmpdir(), "devbuddy-install-home-"));
  const IPREFIX = mkdtempSync(join(tmpdir(), "devbuddy-install-prefix-"));
  // `npm test` injects lowercase npm_config_* vars into the child env; they
  // collide with our NPM_CONFIG_* overrides non-deterministically (npm may
  // pick the inherited prefix and install elsewhere). Strip them all.
  const baseEnv = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !/^npm_config_/i.test(k))
  );
  const env = {
    ...baseEnv,
    HOME: IHOME,
    USERPROFILE: IHOME,
    PREFIX: IPREFIX, // exercise the Termux wrapper branch
    NPM_CONFIG_PREFIX: IPREFIX,
    NPM_CONFIG_CACHE: join(REAL_HOME, ".npm"), // warm cache → offline
    NPM_CONFIG_PREFER_OFFLINE: "true",
    NPM_CONFIG_AUDIT: "false",
    NPM_CONFIG_FUND: "false",
    PATH: `${IPREFIX}/bin:${process.env.PATH}`,
    DEVBUDDY_REPO_URL: ROOT, // local clone — no network
    NO_COLOR: "1",
  };
  const r = spawnSync("bash", [join(ROOT, "scripts", "install.sh")], {
    env, cwd: PROJECT, encoding: "utf8", timeout: 120_000,
  });
  const out = (r.stdout || "") + (r.stderr || "");
  try {
    assert.equal(r.status, 0, out);
    assert.ok(!/uv_cwd|ENOENT/.test(out), "installer must not call npm from a deleted CWD");
    assert.ok(out.includes("installed successfully"), out);
    const vMatch = out.match(/Version: v?(\d+\.\d+\.\d+)/);
    assert.ok(vMatch, `real version expected (no hardcoded fallback): ${out}`);

    // The global package must be a real COPY, not a symlink into the
    // deleted temp clone (the original "command not found" bug).
    const pkgDir = join(IPREFIX, "lib", "node_modules", "@thestrongestoftomorrow", "devbuddy");
    assert.ok(existsSync(pkgDir), "global package must survive temp cleanup");
    assert.ok(!lstatSync(pkgDir).isSymbolicLink(), "global install must copy, not symlink the clone");

    // The wrapper must forward arguments: --version must print a version,
    // not launch the bare REPL and hit the onboarding gate.
    const bin = join(IPREFIX, "bin", "devbuddy");
    assert.ok(existsSync(bin), "devbuddy bin must exist (not dangling)");
    assert.ok(readFileSync(bin, "utf8").includes('"$@"'), "wrapper must forward \"$@\" literally");
    const vr = spawnSync(bin, ["--version"], { env, encoding: "utf8", timeout: 30_000 });
    assert.equal(vr.status, 0, vr.stderr || vr.stdout);
    assert.equal(vr.stdout.trim(), vMatch[1], "installed bin must report the installed version");
  } finally {
    rmSync(IHOME, { recursive: true, force: true });
    rmSync(IPREFIX, { recursive: true, force: true });
  }
});

// --- unit checks (import src with isolated HOME) ----------------------------------------------

await testAsync("edit_file inserts $-patterns literally", async () => {
  const { TOOLS, resetSession } = await import(join(ROOT, "src", "agent", "tools.js"));
  process.chdir(PROJECT);
  resetSession([]);
  const f = join(PROJECT, "dollar.js");
  const oldStr = 'const s = "a$&b";';
  writeFileSync(f, `// header\n${oldStr}\n// footer\n`);
  const newStr = 'const t = "$& $` $\' $$ $1";';
  await TOOLS.edit_file.run({ path: "dollar.js", old_string: oldStr, new_string: newStr });
  const after = readFileSync(f, "utf8");
  assert.ok(after.includes(newStr), `$-patterns were corrupted: ${after}`);
  assert.ok(!after.includes(oldStr));
});

await testAsync("suggestFor covers REPL slash commands", async () => {
  const { suggestFor } = await import(join(ROOT, "src", "ui", "suggest.js"));
  const { SLASH_COMMANDS } = await import(join(ROOT, "src", "commands", "repl.js"));
  assert.equal(suggestFor("/ag", [], SLASH_COMMANDS), "ent");
  assert.equal(suggestFor("/comp", [], SLASH_COMMANDS), "act");
  assert.equal(suggestFor("/the", [], SLASH_COMMANDS), "me");
  assert.equal(suggestFor("/exp", [], SLASH_COMMANDS), "ort");
});

await testAsync("ANSI-safe padding/truncation keeps box borders aligned", async () => {
  const ui = await import(join(ROOT, "src", "ui.js"));
  const colored = "\x1b[36mhello\x1b[0m";
  assert.equal(ui.displayWidth(colored), 5);
  assert.equal(ui.padDisplay(colored, 8), colored + "   ");
  assert.equal(ui.displayWidth(ui.truncateDisplay(colored, 4)), 4);
  assert.equal(ui.stripAnsi(colored), "hello");
});

await testAsync("themes swap palette members in place", async () => {
  const ui = await import(join(ROOT, "src", "ui.js"));
  const before = ui.theme.ok;
  ui.applyTheme("light");
  assert.notEqual(ui.theme.ok, before);
  assert.equal(ui.getResolvedTheme(), "light");
  ui.applyTheme("auto");
  assert.ok(["dark", "light"].includes(ui.getResolvedTheme()));
  ui.applyTheme("dark");
  assert.equal(ui.getResolvedTheme(), "dark");
});

// --- teardown ----------------------------------------------------------------------------------

serverProc.kill();
try { rmSync(HOME, { recursive: true, force: true }); } catch {}
try { rmSync(PROJECT, { recursive: true, force: true }); } catch {}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
