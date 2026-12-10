# Changelog

## [1.6.1] — 2026-12-10

### Fixed

- **Update path broken on Termux (npm 12 EALLOWGIT)** — `update-v1.6.0.sh` used `npm install -g repo@1.6.0` which npm parses as a **file path** (`repo@1.6.0/package.json` → ENOENT). Fallback `npm install -g repo` then failed with `EALLOWGIT: Fetching packages of type \"git\" have been disabled` on npm 12+ where `allow-git` defaults to blocking. Fixed to `npm install -g github:repo#v1.6.0` + tarball fallback, and both `scripts/install.sh` and `src/updater/updater.js` now auto-set `npm config set allow-git all` (retrying once on EALLOWGIT). Existing `update-v1.6.0.sh` on `main` was also patched so current 1.5.2 → 1.6.0 updates heal without needing 1.6.1.

## [1.6.0] — 2026-12-10

### Added

- **Shell completions** — `devbuddy completion bash|zsh|fish` generates a source-able completion script for all 24 commands, subcommands and global flags. Bash uses `compgen`, zsh uses `_describe`/`_arguments`, fish uses `complete -c`. Install with `eval "$(devbuddy completion bash)"` or save to `~/.bash_completion.d/`.
- **Termux doctor + features** — both `doctor` and `features` detect Termux (`$PREFIX` containing `com.termux`) and verify `$PREFIX/bin` is in PATH and `devbuddy` bin is found. Termux-specific fix hints added.
- **Usage CSV** — `devbuddy usage --csv` outputs `provider,model,requests,input,output,estimated` rows for sheets/scripts; total row included.
- **History JSON/export** — `devbuddy history --json` prints raw entries, `--export <file>` writes JSON array to file.
- **Doctor --fix** — auto-repairs `chmod 600 config.json` and removes invalid `npm allow-git true|false` warning (v1.5.2 leftover).
- **Init --termux** — `devbuddy init --termux` (or auto-detected via `$PREFIX`) adds a Termux/phone notes section to DEVBUDDY.md template.
- **Todo export** — `devbuddy todo export [file] [--json]` dumps todos as Markdown or JSON.

### Fixed

- **Agent shell injection** — `glob_search`, `grep_search`, `git_diff`, `tree` used `replace(/[\"`$\\]/g,"")` which still allowed `;`, `|`, `&`, `$()`, backticks. Now uses POSIX single-quote `shellEscape()` for every shell interpolation (roots, patterns, paths, glob filters).
- **Updater fallback pinned** — `npm install -g repo` floated to `latest`; now pins exact checked version `repo@<version>` (e.g. `TheStrongestOfTomorrow/DevBuddy-CLI@1.6.0`).
- **CI Node 20 deprecation** — `actions/checkout@v4` + `setup-node@v4` bumped to **v5** (clears deprecation warnings).
- **README Roadmap honesty** — marked `publish to npm` as *Not planned* (curl/GitHub is the channel, like nvm/rustup); clarified iOS/multimodal/plugin as *future* and marked v1.6.0 items done.

### Changed

- README: added v1.6.0 "What's new" section; updated Roadmap, stats (45 files, ~10.8k lines), and release-history pointer.
- Project stats: `src/` now 45 files with new `completion.js`; help text includes `completion`.

## [1.5.2] — 2026-12-05

### Fixed

- **Termux install: `devbuddy: command not found` after the curl one-liner** — `npm install -g .` *symlinks* the global package to the source folder, and the installer deleted its temp clone right after installing, leaving a dangling `devbuddy` bin. The installer now runs `npm pack` and installs the **tarball**, which copies files into the global prefix and survives cleanup.
- **Installer crashed with `ENOENT: process.cwd failed … uv_cwd`** — it `cd`'d into the temp dir, deleted it, then called `npm root -g` / `npm config get prefix` from the deleted directory. The rewrite never changes the main shell's CWD (subshells only) and captures the npm prefix before cleanup.
- **Termux wrapper dropped every argument** — the generated `$PREFIX/bin/devbuddy` heredoc expanded `"$@"` at *install time* (to `""`), so `devbuddy onboard` (or any subcommand) launched the bare REPL and died on the onboarding gate. The wrapper now forwards `"$@"` literally.
- **Installer printed a hardcoded `Version: v1.3.0`** when its version probes failed — the version is now read from the cloned `package.json` before anything is cleaned up.
- **Broken PATH hint (`export PATH=/bin:…`)** — it called npm after the CWD was deleted; the hint now uses the prefix captured up front and a literal `$PATH`.
- **`npm warn invalid config allow-git=true` on every npm call** — old README advice set a boolean that npm ≥ 12 rejects (`all|none|root`). The installer detects and removes the invalid value (with a notice); README Method 3 now uses `allow-git all`.

### Changed

- README Install Method 2 now packs a tarball before the global install (`npm install -g .` symlinks the clone — deleting the folder later breaks the command). Troubleshooting gained Termux/installer rows.
- `scripts/install.sh` accepts `DEVBUDDY_REPO_URL` / `DEVBUDDY_TARBALL_URL` overrides (forks, mirrors, and offline tests).

### Added

- **Installer regression test** — the smoke suite runs `install.sh` end-to-end against a local clone with an isolated npm prefix (Termux `PREFIX` branch included): asserts a copy-not-symlink install, no deleted-CWD crashes, a real version report, and a wrapper that forwards arguments. Suite is now **66 checks** (47 smoke + 19 unit).

---

## [1.5.1] — 2026-12-05

### Changed

- README restructure: Install / Quick start / Providers / Commands moved to the top; all per-version update notes consolidated under a `Release history` heading near the bottom, with a one-line "Latest" pointer up top.
- Automated release generated by GitHub Actions.

---

## [1.5.0] — 2026-12-04

### Added

- **8 new providers (17 built-ins total)** — **OpenCode Zen** (`opencode_zen`, pay-as-you-go gateway at `https://opencode.ai/zen/v1`) and **OpenCode Go** (`opencode_go`, $10/mo coding-model subscription at `https://opencode.ai/zen/go/v1`) share one `OPENCODE_API_KEY`; both send the `x-opencode-session` header OpenCode asks clients for (one stable ID per CLI session, used for routing + prompt caching). Also: **DeepSeek** (`deepseek-flash` / `deepseek-v4-pro`), **Google Gemini** (free tier, OpenAI-compatible endpoint), **xAI Grok**, **Cerebras** (free tier, ultra-fast), **Perplexity** (search-augmented `sonar` models), and **GitHub Models** (free with a PAT). `devbuddy auth model` fetches each gateway's live catalog — OpenCode's rotates weekly.
- **Native tool calling in the agent** — real JSON tool schemas via the OpenAI `tools`/`tool_calls` and Anthropic `tools`/`tool_use` APIs. The agent loop speaks a dialect-neutral history that `completeWithTools()` translates per provider; tool results return as proper `tool` messages (OpenAI) or merged `tool_result` blocks (Anthropic). Every registered tool (incl. MCP/phone tools) is exposed with its existing `inputSchema`.
- **Automatic plain-text fallback** — providers without native tools (Cohere, legacy completions/responses) use the `TOOL:` text protocol from the start; servers that reject `tools` with a 400 (older Ollama, small gateways) are downgraded **mid-run** with the protocol injected once. The run header shows which mode is active.
- **Measured token-usage tracking** — every provider path (chat, streaming, legacy, responses, Anthropic, Cohere, tool turns) records the API's `usage` block. Streams request `stream_options.include_usage` and retry once without it if the server 400s. New **`devbuddy usage`** command (`--json`, `--reset`) with per-provider/model lifetime totals in `~/.devbuddy/usage.json` (counters only — no prompts stored). REPL **`/cost`** shows measured session + lifetime tokens; requests without an API usage block are estimated (chars/4) and flagged. The agent summary reports per-run token totals.
- **Auto-compaction** — the REPL compacts long conversations into an AI summary automatically at `autoCompactAt` messages (default 30; `autoCompact false` disables). Previously the loop silently sent only the last 20 messages, dropping older context with no summary.
- **Request timeouts** — all provider HTTP is bounded (`DEVBUDDY_REQUEST_TIMEOUT_MS`, default 120s; streams `DEVBUDDY_STREAM_TIMEOUT_MS`, default 10 min; model-list fetches 15s). Timeouts produce a clear error instead of hanging forever.
- **`DEVBUDDY_DEBUG=1`** — swallowed errors (model-list fetches, MCP cleanup, history writes, usage persistence, stream SSE parse failures, corrupt config…) now leave a stderr trace instead of vanishing into `catch {}`.
- **`config-perms` feature row** — `devbuddy features` (storage) verifies `config.json` is owner-only.
- **Unit-test suite** — `test/unit.mjs` (19 checks): text-protocol parser, neutral↔OpenAI/Anthropic conversion (incl. consecutive tool-result merging), native-support detection, tool schema validity, allowlist enforcement, write/edit rollback, usage estimation/recording, config hardening. `npm test` runs both suites: **65 checks** (46 smoke + 19 unit), all offline.
- **Smoke-suite additions** — native tool-calling agent runs end-to-end in both dialects against new mock routes, tools-rejection fallback, `DEVBUDDY_AGENT_MAX_STEPS`, measured usage (ask + `/cost` + `usage --json`), 0600 perms, env-var key switch, named-key scoping on switch/clear, `auth key add` masking, `/model` persistence, auto-compaction, custom providers in `/provider`.

### Fixed

- **`config.json` was world-readable (0644)** — it stores API keys. Now written `0600`, and existing loose permissions are tightened on the next load (POSIX; best-effort on other platforms).
- **`auth switch` accepted a keyless provider** when *any* named key was active — even one bound to a different provider — and ignored env-var keys. It now resolves the key exactly like requests do (`getProviderKey`) and suggests the provider's env var when no key exists.
- **`auth clear` left a bound named key selected**, silently authenticating requests for the "cleared" provider. It now unselects named keys bound to the cleared provider.
- **`auth key add <name> <key>` landed in history cleartext** — positional masking only covered `auth set`/`auth add`. Added, plus `oc_sk_` (OpenCode) key shapes in the secret regex.
- **`DEVBUDDY_AGENT_MAX_STEPS` was ignored** — quoted in the system prompt but never applied. Precedence is now `--max-steps` > env > config `agentMaxSteps` > 20 (both CLI and REPL).
- **REPL `/model` persisted only to the chat record** — `ask` and future sessions reverted to the old model. It now saves to the provider config like `devbuddy auth model`.
- **`/provider` and `/agents` hid custom providers** — listings (and the unknown-provider error) now include them, marked `(custom)`.
- **Text `PARALLEL:` blocks with mutating tools crashed the agent** — `executeToolsParallel` threw unhandled. Multi-call turns now run in parallel only when every call is read-only/parallel-safe, otherwise sequentially with per-call rollback. Native multi-call turns get the same treatment, and `finish` inside a multi-call turn is honored.
- **The agent sent its system prompt as a `user` message** — now a proper `system` turn (Anthropic extracts it into the `system` field).
- **Compaction archive grew without bound** — `uncompressedHistory` is capped at 500 messages.
- **Corrupt config lost `createdAt`** on the fallback path (and failed silently) — defaults now include it, with a debug trace.
- **The root REPL never appeared in command history** — bare `devbuddy` is recorded as `repl`.

### Changed

- Provider auth/header construction centralized (`_authHeaders`) — OpenRouter referer/title and OpenCode session headers apply consistently across every dialect, including model-list fetches.
- Anthropic text extraction joins all `text` blocks (previously only the first block, which breaks tool-use replies).
- Removed the dead `experimentalCustomEndpoints` flag (listed since v1.3.0, never consumed) from config defaults, help, and reset.
- `npm test` = `node test/smoke.mjs && node test/unit.mjs`.

---

## [1.4.0] — 2026-12-04

### Added

- **Live UI themes** — `config set theme dark|light|auto` is finally applied to all output (the setting existed since v1.0.0 but never did anything). `light` uses darker, saturated colors that stay readable on light terminals; `auto` detects the background via `COLORFGBG`. New in the REPL: `/theme <name>` switches live, `/mode` shows the active palette.
- **REPL `/export [file]`** — export the current chat as Markdown without leaving the session (defaults to `devbuddy-chat-<id>.md`).
- **REPL `/new`** — start a fresh chat in the same scope; the old one stays saved.
- **↑/↓ history navigation** in the REPL input line (fish-style), preserving your current draft. Ctrl-C now clears the line first instead of killing the session.
- **`devbuddy ask` context attachments** — pipe stdin (`cat error.log | devbuddy ask "why?"`, auto-detected for pipes/redirects, or `--stdin`) and attach files with `--file <path>` (repeatable, 200KB cap each).
- **`devbuddy todo edit <id> <text>` and `devbuddy todo prio <id> <level>`** — rewrite a todo or change its priority; `todo list --json` prints a machine-readable list.
- **`experimentalCommandGuard` is enforced** — when enabled, dangerous agent tools (`run_shell`) always preview the command and ask for confirmation, even under `--yolo`. The flag existed since v1.3.0 but was never wired up.
- **`devbuddy features`** now reports `theme` (core) and `command guard` (agent) rows.
- **Offline smoke-test suite** — `npm test` runs 29 end-to-end checks against a local mock provider with an isolated HOME (no API keys or internet needed). Covers provider routing, named-key scoping, streaming, REPL slash commands, config import/export, todos, chat-id safety, and the `edit_file` `$`-pattern fix.

### Fixed

- **Streaming replies were corrupted by the spinner** — the REPL spinner kept painting over streamed tokens and its final clear erased the last line of the reply. It now stops the instant the first token arrives.
- **`devbuddy benchmark` tested the active provider N times** — `complete()` ignored `opts.provider`, so every row hit the same endpoint with the same key. It now targets each configured provider with that provider's own key and model.
- **Named API keys leaked across providers** — a selected named key was used for every provider, so switching providers signed requests with the wrong key (401). Named keys now only apply to the provider they were saved for.
- **`fetchProviderModels` used the active provider's key** for any provider's `/models` endpoint; it now uses the target provider's key.
- **`devbuddy ask --json` streamed plain text** instead of JSON; it now emits exactly one parseable JSON object (notices go to stderr).
- **`edit_file` corrupted `$`-patterns** — `String.replace` treats `$&`, `` $` ``, `$'`, `$$` in the replacement as special patterns, so code containing them was silently mangled. Replacements are now literal.
- **Ctrl-C / Ctrl-D in the REPL exited without saving** — the input reader called `process.exit()` mid-read. Both now resolve gracefully so the chat is saved first.
- **Slash-command auto-suggest missed the REPL commands** (`/agent`, `/provider`, `/compact`, `/key`, `/theme`, …) — the reader only knew the base command list. It now receives the full REPL list.
- **`/provider` switching left the session stale** — config wasn't reloaded, the provider's saved model was ignored (always reset to default), and missing keys weren't flagged. `/key` selection now also syncs provider + model.
- **Piped REPL input could hang or drop lines** — the non-TTY reader now buffers complete lines across reads and resolves on EOF.
- **`config import` accepted anything** — arrays/strings silently corrupted the config. Imports are validated (object shape + enum values) and merged over defaults; `config export` now warns that backups contain plaintext API keys.
- **Chat IDs were not validated** — `chat show/rm/export <id>` could traverse out of the chats directory (`../…`). IDs are now restricted to a safe charset.
- **`todo add -p banana` silently downgraded to medium** — invalid priorities are rejected with a clear error (matching the v1.2.5 `config set` validation).
- **`completeStream` errors were bare status codes** — HTTP failures now include the response detail, like `complete()` always did.
- **`warnRateLimit` suggested a nonexistent command** (`config set model`) — corrected to `devbuddy auth model <name>`.
- **`hr()` vanished in no-color mode** and `setColorEnabled(true)` never restored chalk's level.
- **Help text hardcoded v1.3.0** — it now shows the real package version.
- **`scripts/install.sh` kept going after printing "Node.js required"** — the error branches now exit 1.
- **`web_fetch` sent a hardcoded v0.5.5 User-Agent** — it now sends the real version.

### Changed

- **UI refresh** — new width-aware rounded box renderer (ANSI-safe padding/truncation, so borders align with colored content), refreshed REPL welcome banner with version + session metadata, grouped `/help`, richer `/mode`, spinner with elapsed time, and consistent key/value alignment.
- Removed the legacy pre-v0.5.1 chat REPL from `src/commands/chat.js` — it was dead code (the `chat` command delegates to the unified REPL) whose banner and help had drifted out of sync.
- `npm test` runs the new smoke suite (`test:help` keeps the old `--help` check).

---

## [1.3.4] — 2026-09-25

### Changed

- Automated release generated by GitHub Actions.

---

## [1.3.3] — 2026-09-25

### Changed

- Automated release generated by GitHub Actions.

---

## [1.3.2] — 2026-09-25

### Changed

- Automated release generated by GitHub Actions.

---

## [1.3.1] — 2026-09-25

### Changed

- Automated release generated by GitHub Actions.

---

## [1.3.0] — 2026-09-08

### Added

- **Custom API Providers**: Add and configure custom API endpoints with custom Base URLs using `devbuddy auth provider add <id> --base-url <url>`.
- **Multiple Connection Types**: Support for `openai_chat` (/chat/completions), `openai_completions` (/completions), `openai_responses` (/responses), and `anthropic_messages` (/v1/messages).
- **Named API Key Management**: Save, name, list, select, and remove multiple API keys across providers via `devbuddy auth key add/list/select/remove`.
- **In-Session Provider & Model Switching**: Switch providers and models dynamically during interactive chat and agent sessions with `/provider`, `/switch-provider`, `/key`, and `/model --manual <id>`.
- **AI Context Compaction (`/compact`)**: Condense noisy conversation history into structured summaries while preserving working state and archiving raw local logs.
- **Config Import / Export**: Backup and restore configuration files using `devbuddy config export` and `devbuddy config import`.
- **Latency & Speed Benchmark**: Test response latency across configured providers using `devbuddy benchmark`.
- **Experimental Guard Flags**: Added `experimentalCommandGuard` and `experimentalCustomEndpoints`.

### Fixed

- Improved input validation and error handling across subcommands.
- Refined UI theme, border alignments, banners, and spinners.

---

All notable changes to this project will be documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.5] — 2026-09-07

### Added

- `devbuddy features` — a feature-by-feature review of the entire CLI. For every feature (core, storage, agent & phone, extras) it reports ✓ configured / ! not configured / ✗ broken / – off, with the exact command to fix each one. `--json` prints a machine-readable report to attach to GitHub issues; `--live` also pings the active AI provider end-to-end. Exits 1 when something is broken, so it can be used in scripts.
- `devbuddy features --category core|storage|agent|extras` filters the review to a single area; `--quiet` shows only the `!` / `✗` rows.
- `devbuddy doctor --json` prints a machine-readable diagnostics report (for scripts / GitHub issues).
- `devbuddy history --stats` shows your top commands and commands-per-day activity.

### Fixed

- `devbuddy history` never recorded anything — the recorder existed since v1.0.0 but was never wired up. Every command is now recorded (API keys are masked) and `--grep` / `--clear` work over real data.
- `config set` validated nothing — `theme=banana`, `agentMaxSteps=abc`, or `stream=yes` were silently stored and broke features later. Enum / boolean / number keys are now validated with a clear error.
- `devbuddy phone rish-path ""` never actually cleared the rish path (documented, but a falsy check made it a no-op).
- `history --grep "<bad regex>"` printed a raw regex error and exited 0; now a clear message and exit 1.
- `devbuddy update --check` exited 0 even when the check itself failed; now exits 1 so scripts can detect it.
- `chat --agent` / `--project` / `-c` / `--chat` / `--allow` and `agent run --yolo` / `--allow` / `--phone` were silently ignored — commander routed them to the root program's identically-named global options. They are now honored (the REPL flags were documented since v0.4 and never worked via the `chat` alias).
- `--phone` (REPL and `agent run`) now refuses cleanly when phone control is disabled, instead of silently running without phone tools.
- `act-as-mcp --transport stdio` printed its banner to stdout, corrupting the JSON-RPC channel for MCP clients; banner text now goes to stderr.

---

## [1.1.5] — 2026-09-07

### Hotfix

- Phone control now honors the custom Shizuku `rish` path everywhere: `phone_devices` previously probed plain `rish` from PATH and ignored `devbuddy phone rish-path`, failing even when the custom path worked.
- Quoted the custom rish path in all phone tool commands so paths containing spaces work.

---

## [1.1.4] — 2026-08-22

### Changed

- Configured DevBuddy as the scoped `@thestrongestoftomorrow/devbuddy` package for GitHub Packages.
- Added `publishConfig` for the GitHub npm registry.
- Added automated patch/minor/major versioning, tagging, testing, and GitHub Packages publishing through GitHub Actions.
- Release automation avoids recursive release commits.

---

## [1.1.3] — 2026-06-20

### Added

- Thinking mode toggle in the chat REPL and `devbuddy ask --thinking`.
- Thinking status in `/mode` and slash-command suggestions.

---

## [1.1.2] — 2026-06-20

### Hotfix

- Added configurable Shizuku `rish` path for phone control.
- Added `scripts/update-v1.1.2.sh`.

---

## [1.1.1] — 2026-06-20

### Hotfix

- Increased GitHub API updater timeout and added retries.
- Added `devbuddy update --force-install`.
- Added `scripts/update-v1.1.1.sh`.

---

## [1.1.0] — 2026-06-20

### Added

- Experimental Android phone control through ADB/Shizuku with an Ollama-only safety gate.
- Phone tools, `devbuddy phone`, and `--phone` support.
- Added `scripts/update-v1.1.0.sh`.

---

## [1.0.1] — 2026-06-19

### Hotfix

- Added custom model IDs during onboarding.
- Added `devbuddy auth model [name]`.
- Refactored model picking and updated auth help.

---

## [1.0.0] — 2026-06-19

### Added

- DevBuddy as an MCP server with SSE and stdio transports.
- Streaming AI responses.
- Ollama support without an API key.
- `commit`, `review`, `doctor`, and `history` commands.
- Theme support and new configuration keys.
- Tagged updater and package manifest support.

---

## [0.5.5] — 2026-06-19

### Added

- MCP client support with stdio/HTTP-SSE transports and automatic tool discovery.
- Experimental SSH and Claude Desktop remote-AI connectors.
- `grep_search`, `web_fetch`, `memory_update`, `git_diff`, and `tree` agent tools.

---

## [0.5.1] — 2026-06-19

### Added

- Unified chat + agent REPL.
- `/agent`, `/chat`, `/mode`, `--agent`, and `--yolo` support.

### Changed

- `devbuddy` now launches the unified REPL by default.

---

## [0.5.0] — 2026-06-19

### Added

- Inline auto-suggest for slash commands, files, and history.
- Sub-agents and multi-key provider onboarding.
- `auth add` and `auth switch`.
- Dual-channel auto-update and per-version update/package manifests.
- `/reset`, `/agents`, and `/cost`.

---

## [0.4.0] — 2026-06-18

### Added

- Persistent multi-message chat and chat branching/export.
- `DEVBUDDY.md` project context and `devbuddy init`.
- Per-session directory grants, planner mode, auto-rollback, parallel reads, project memory, and `glob_search`.

---

## [0.3.0] — 2026-06-18

### Added

- Agentic harness with file and shell tools.
- Nine AI providers and interactive onboarding.
- Onboarding gate, automatic updates, safety guards, model/token flags, token masking, and config migration.

---

## [0.2.0] — 2026-06-18

### Breaking

- Replaced the unusable Z.ai sandbox SDK with the public HuggingFace Inference API.

### Added

- Provider-aware auth commands, rate-limit handling, model/token flags, token masking, and troubleshooting documentation.

---

## [0.1.0] — 2026-06-18

### Added

- Initial DevBuddy CLI release with `ask`, `summarize`, `explain`, `translate`, `todo`, and `config`.
- Minimal CLI theme, spinner, persistent config/todos, JSON output, and `NO_COLOR` support.

### Known issue

- The initial release depended on `z-ai-web-dev-sdk`; this was fixed in v0.2.0.
