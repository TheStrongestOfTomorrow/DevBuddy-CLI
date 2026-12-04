// Offline smoke tests for DevBuddy CLI (v1.4.0+).
//
// Runs the REAL CLI in child processes against an isolated HOME and a local
// mock OpenAI-compatible provider — no API keys, no internet needed.
//
//   npm test
//
// Covers: help/version, todos (edit/prio/--json/validation), config
// (theme validation, safe import/export), ask (--json, stdin, --file),
// benchmark per-provider routing, named-key scoping, streaming REPL,
// /theme //export //new, chat-id traversal guard, features --json,
// history recording, and unit checks for edit_file `$` handling,
// suggestions, and ANSI-safe box helpers.

import { spawnSync, spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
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

function run(args, { input = "", cwd = PROJECT } = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    env: { ...process.env, HOME, USERPROFILE: HOME, NO_COLOR: "1" },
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
