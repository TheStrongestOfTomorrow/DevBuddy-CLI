// `devbuddy doctor` — diagnose common setup issues.

import { loadConfig } from "../store.js";
import { PROVIDERS, getActiveProviderId, getActiveProvider, getActiveKey, isOnboarded, isAuthenticated } from "../ai/providers.js";
import { findDevbuddyMd } from "../prompt.js";
import { listServers } from "../mcp/config.js";
import { existsSync, readFileSync, accessSync, constants } from "node:fs";
import { join } from "node:path";
import { execSync } from "node:child_process";
import { APP_DIR, CONFIG_FILE, TODOS_FILE, getVersion } from "../ui.js";
import * as ui from "../ui.js";

const checks = [];
function ok(label, detail) { checks.push({ status: "ok", label, detail }); }
function warn(label, detail) { checks.push({ status: "warn", label, detail }); }
function err(label, detail) { checks.push({ status: "err", label, detail }); }

export function register(program) {
  program
    .command("doctor")
    .description("Diagnose common setup issues.")
    .option("--json", "Print a machine-readable JSON report (for scripts / GitHub issues).")
    .option("--fix", "Auto-fix safe issues (chmod 600 config, remove bad npm allow-git).")
    .action(async (opts) => {
      checks.length = 0;

      // 1. Node version
      try {
        const nodeVersion = process.version;
        const major = parseInt(nodeVersion.slice(1), 10);
        if (major >= 18) ok("Node.js", `${nodeVersion} (>= 18 ✓)`);
        else err("Node.js", `${nodeVersion} — devbuddy requires >= 18`);
      } catch (e) {
        err("Node.js", `could not determine: ${e.message}`);
      }

      // 2. App directory
      if (existsSync(APP_DIR)) ok("App directory", APP_DIR);
      else err("App directory", `${APP_DIR} does not exist (will be created on first use)`);

      // 3. Config file
      if (existsSync(CONFIG_FILE)) {
        try {
          const cfg = JSON.parse(readFileSync(CONFIG_FILE, "utf8"));
          ok("Config file", CONFIG_FILE);
          if (cfg.onboardingComplete) ok("Onboarding", "complete");
          else err("Onboarding", "not complete — run `devbuddy onboard`");
          if (cfg.provider) ok("Active provider", cfg.provider);
          else err("Active provider", "not set");
        } catch (e) {
          err("Config file", `invalid JSON: ${e.message}`);
        }
      } else {
        err("Config file", `${CONFIG_FILE} does not exist — run \`devbuddy onboard\``);
      }

      // 4. Onboarding + auth status
      if (isOnboarded()) ok("Onboarding status", "complete");
      else err("Onboarding status", "incomplete");

      if (isAuthenticated()) ok("API key", `set for ${getActiveProviderId()}`);
      else {
        const id = getActiveProviderId();
        if (id === "ollama") {
          warn("API key", "ollama provider (no key needed) — verify ollama is running");
        } else {
          err("API key", `not set for ${getActiveProviderId()}`);
        }
      }

      // 5. Provider details
      const provider = getActiveProvider();
      ok("Provider", `${provider.name} (${getActiveProviderId()})`);
      const key = getActiveKey();
      if (key && key !== "ollama") ok("Key format", `starts with ${key.slice(0, 4)}…`);
      else if (key === "ollama") ok("Key format", "(ollama dummy)");

      // 6. DEVBUDDY.md
      const dbMd = findDevbuddyMd();
      if (dbMd) ok("DEVBUDDY.md", `${dbMd.path} (${dbMd.source})`);
      else warn("DEVBUDDY.md", "not found (optional — run `devbuddy init` to create)");

      // 7. MCP servers
      const mcpServers = listServers();
      if (mcpServers.length === 0) warn("MCP servers", "none configured (optional)");
      else {
        ok("MCP servers", `${mcpServers.length} configured`);
        if (!opts.json) {
          for (const s of mcpServers) {
            ui.muted(`    - ${s.name} (${s.transport}, ${s.source})`);
          }
        }
      }

      // 8. Todos file
      if (existsSync(TODOS_FILE)) {
        try {
          const todos = JSON.parse(readFileSync(TODOS_FILE, "utf8"));
          ok("Todos file", `${TODOS_FILE} (${todos.length} todos)`);
        } catch {
          warn("Todos file", `${TODOS_FILE} exists but is invalid JSON`);
        }
      } else {
        ok("Todos file", "none yet (created on first todo)");
      }

      // 9. Network check (try to reach GitHub)
      try {
        execSync("curl -s -o /dev/null -w '%{http_code}' https://api.github.com", {
          timeout: 5000,
          stdio: ["pipe", "pipe", "pipe"],
        });
        ok("Network", "GitHub API reachable");
      } catch {
        warn("Network", "could not reach GitHub API (offline? rate-limited?)");
      }

      // 10. Git
      try {
        const gitVersion = execSync("git --version", { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
        ok("Git", gitVersion);
      } catch {
        warn("Git", "not installed (some agent tools won't work)");
      }

      // 11. Termux / PATH sanity (v1.6.0)
      try {
        const prefix = process.env.PREFIX || "";
        const isTermux = prefix.includes("com.termux") || prefix.includes("termux");
        if (isTermux) {
          ok("Termux", `detected PREFIX=${prefix}`);
          const pathEnv = process.env.PATH || "";
          if (pathEnv.split(":").includes(`${prefix}/bin`)) {
            ok("Termux PATH", `${prefix}/bin in PATH`);
          } else {
            warn("Termux PATH", `${prefix}/bin not in PATH — add: export PATH="$PREFIX/bin:$PATH"`);
          }
          try {
            execSync("command -v devbuddy", { stdio: "pipe", timeout: 2000 });
            ok("Termux bin", "devbuddy found in PATH");
          } catch {
            err("Termux bin", "devbuddy not found in PATH — re-run: curl -fsSL https://raw.githubusercontent.com/TheStrongestOfTomorrow/DevBuddy-CLI/main/scripts/install.sh | bash");
          }
        } else if (prefix) {
          ok("PREFIX", prefix);
        }
      } catch {}

      // 12. Experimental flags
      const cfg = loadConfig();
      if (cfg.experimentalRemoteAI) warn("experimentalRemoteAI", "enabled (experimental)");
      if (cfg.experimentalActAsMcp) warn("experimentalActAsMcp", "enabled (experimental)");

      const errs = checks.filter((c) => c.status === "err").length;
      const warns = checks.filter((c) => c.status === "warn").length;

      if (opts.fix) {
        let fixed = 0;
        try {
          // chmod 600 config.json if loose
          if (existsSync(CONFIG_FILE) && process.platform !== "win32") {
            const { statSync, chmodSync } = await import("node:fs");
            const mode = statSync(CONFIG_FILE).mode & 0o777;
            if (mode & 0o077) { chmodSync(CONFIG_FILE, 0o600); fixed++; ui.ok(`fixed config perms: ${mode.toString(8)} → 600`); }
          }
        } catch {}
        try {
          const out = execSync("npm config get allow-git", { encoding: "utf8", stdio: "pipe", timeout: 3000 }).trim();
          if (out === "true" || out === "false") { execSync("npm config delete allow-git", { stdio: "pipe" }); fixed++; ui.ok("removed invalid npm allow-git (use 'all' instead)"); }
        } catch {}
        if (fixed === 0) ui.muted("nothing to fix — already clean");
        else ui.ok(`${fixed} fix(es) applied. re-run: devbuddy doctor`);
        return;
      }

      // --json: print ONLY JSON (must parse cleanly with JSON.parse).
      if (opts.json) {
        const report = {
          tool: "devbuddy-doctor",
          version: getVersion(),
          generatedAt: new Date().toISOString(),
          summary: {
            ok: checks.filter((c) => c.status === "ok").length,
            warn: warns,
            err: errs,
          },
          checks: checks.map((c) => ({ status: c.status, label: c.label, detail: c.detail })),
        };
        ui.printJson(report);
        process.exitCode = errs > 0 ? 1 : 0;
        return;
      }

      // Render
      ui.title(`devbuddy doctor — v${getVersion()}`);
      ui.blank();
      for (const c of checks) {
        const icon = c.status === "ok" ? ui.theme.ok("✓") : c.status === "warn" ? ui.theme.warn("!") : ui.theme.err("✗");
        console.log(`  ${icon} ${ui.theme.heading(c.label.padEnd(20))} ${c.detail}`);
      }
      ui.blank();
      if (errs === 0 && warns === 0) {
        ui.ok("all checks passed.");
      } else {
        ui.warn(`${errs} error(s), ${warns} warning(s).`);
      }
      ui.blank();
      ui.muted("run `devbuddy features` for the full per-feature review");
      if (errs > 0) process.exit(1);
    });
}
