# devbuddy

> **v1.6.0** — AI-powered dev CLI with unified chat + agent REPL, **native tool calling (OpenAI + Anthropic) with automatic text fallback**, **streaming responses**, **measured token-usage tracking**, **live UI themes (dark/light/auto)**, **thinking mode toggle**, **DevBuddy as an MCP server**, **phone control (ADB/Shizuku)**, **Ollama support (no API key needed)**, 17 providers incl. **OpenCode Zen & OpenCode Go**, sub-agents, **commit/review/doctor/features/usage** commands, and dual-channel auto-update. Inspired by Gemini CLI, Qwen CLI, OpenClaude, Hermes, Aider, Cline, ClosePaw — still smaller than all of them.

[![Version](https://img.shields.io/badge/version-1.6.0-cyan)](#)
[![License](https://img.shields.io/badge/license-MIT-blue)](#)
[![Node](https://img.shields.io/badge/node-%3E%3D18-green)](#)

🆕 **Latest: v1.6.0** — Termux installer fix (copy install, working wrapper, no CWD crash). [What's new](#whats-new-in-v160) · [Release history](#release-history) · [CHANGELOG](./CHANGELOG.md)

---

## Install

### Method 1: Curl One-Liner (Recommended for all environments including Termux)

```bash
curl -fsSL https://raw.githubusercontent.com/TheStrongestOfTomorrow/DevBuddy-CLI/main/scripts/install.sh | bash
```

### Method 2: Git Clone & Global Install (Bypasses EALLOWGIT)

If you see npm error code EALLOWGIT when installing directly via GitHub URL:

```bash
git clone https://github.com/TheStrongestOfTomorrow/DevBuddy-CLI.git
cd DevBuddy-CLI
npm pack
npm install -g ./thestrongestoftomorrow-devbuddy-*.tgz
```

> ⚠️ Don't use `npm install -g .` here — npm **symlinks** the clone into the
> global prefix, so deleting the clone folder later breaks the `devbuddy`
> command. Packing first installs a real copy (this is what the one-liner does).

### Method 3: Enable Git in npm config

```bash
npm config set allow-git all     # npm >= 12; older npm doesn't need this setting
npm install -g TheStrongestOfTomorrow/DevBuddy-CLI
```

> Older instructions said `allow-git true` — npm ≥ 12 rejects the boolean and
> warns on every call (`Must be one of: all, none, root`). If you set it before,
> run `npm config delete allow-git` (the v1.5.2 installer also cleans it up).

### Requirements

- **Node.js >= 18** (uses native `fetch`)
- An API key for one of the supported providers (HuggingFace and Groq have free tiers — recommended for trying it out). **Ollama needs no key** if you want to run fully locally.

---

## Quick start

```bash
# 1. Install (see above)

# 2. Onboard (one time, ~1 min)
devbuddy onboard

# 3. Just run devbuddy — launches unified chat + agent REPL (streaming)
devbuddy
# > hello!                    # chat mode, tokens stream as they arrive
# ai · Hi there! How can I help?
# > /agent                    # switch to agent mode
# [agent] > add a hello world route to app.js
# [agent] > /chat             # switch back
# > /exit

# 4. One-shot commands (all streaming)
devbuddy ask "what is a closure?"
cat error.log | devbuddy ask "why does this fail?"   # pipe context in (v1.4.0)
devbuddy ask "review this" --file src/app.js         # attach a file (v1.4.0)
devbuddy commit               # generate commit message from git diff
devbuddy review               # AI code review on staged changes
devbuddy doctor               # diagnose setup issues
devbuddy features             # review EVERY feature: configured? working?

# 5. Ollama (no API key needed!)
devbuddy onboard              # pick ollama, no key needed
devbuddy ask "hello"          # uses local ollama

# 6. DevBuddy as an MCP server (experimental)
devbuddy config set experimentalActAsMcp true
devbuddy act-as-mcp           # starts SSE server on :8765
# Other MCP clients can now connect to http://127.0.0.1:8765/sse

# 7. Phone control (experimental, Ollama-only)
devbuddy phone enable         # type "I trust this AI" to confirm
devbuddy --phone              # unified REPL with phone tools
devbuddy agent run --phone "open WhatsApp and send a message to Mom"
```

---

## Providers

| Provider | id | Free? | Default model |
|----------|----|-------|---------------|
| OpenCode Zen (v1.5.0) | `opencode_zen` | ❌ pay-as-you-go | deepseek-v4-flash |
| OpenCode Go (v1.5.0) | `opencode_go` | ❌ $10/mo sub | deepseek-v4.1-flash |
| HuggingFace | `huggingface` | ✅ | mistralai/Mistral-7B-Instruct-v0.3 |
| OpenAI | `openai` | ❌ | gpt-4o-mini |
| Anthropic | `anthropic` | ❌ | claude-3-5-sonnet-20241022 |
| Google Gemini (v1.5.0) | `gemini` | ✅ free tier | gemini-2.5-flash |
| DeepSeek (v1.5.0) | `deepseek` | ❌ (very cheap) | deepseek-flash |
| xAI Grok (v1.5.0) | `xai` | ❌ | grok-3 |
| Groq | `groq` | ✅ | llama-3.3-70b-versatile |
| OpenRouter | `openrouter` | ❌ | openai/gpt-4o-mini |
| Ollama (local) | `ollama` | ✅ | llama3.2 |
| Together | `together` | ✅ | meta-llama/Llama-3.3-70B-Instruct-Turbo-Free |
| Mistral | `mistral` | ❌ | mistral-small-latest |
| Cohere | `cohere` | ❌ | command-r-plus |
| Cerebras (v1.5.0) | `cerebras` | ✅ | llama-3.3-70b |
| Perplexity (v1.5.0) | `perplexity` | ❌ | sonar |
| GitHub Models (v1.5.0) | `github_models` | ✅ rate-limited | openai/gpt-4.1 |

Switch any time: `devbuddy onboard --force`, `devbuddy auth switch <id>`, or `devbuddy auth set <key> --provider groq`. Env vars work too (`OPENCODE_API_KEY`, `DEEPSEEK_API_KEY`, `GEMINI_API_KEY`, `XAI_API_KEY`, `CEREBRAS_API_KEY`, `PERPLEXITY_API_KEY`, `GITHUB_TOKEN`, …) — no stored key needed.

### OpenCode Zen / Go setup (v1.5.0)

```bash
# 1. Get a key at https://opencode.ai/console (Zen: add credits · Go: subscribe)
devbuddy auth add opencode_zen oc_sk_your_key     # Zen gateway
devbuddy auth switch opencode_zen
devbuddy auth model                               # live catalog (rotates weekly)
devbuddy auth model deepseek-v4-flash             # any listed model ID

# Go uses the SAME key — one key, both services:
devbuddy auth add opencode_go oc_sk_your_key
devbuddy auth switch opencode_go
```

- **Zen** is pay-as-you-go: one key for GPT/Claude/Gemini/open models; the Console translates every text model through the OpenAI-compatible endpoint. Free-tier Zen models require the OpenCode client itself — from DevBuddy use paid models (or Go).
- **Go** is a $10/mo subscription for open coding models with rolling usage limits. The IDs in the table use `/chat/completions`; MiniMax/Qwen IDs are Anthropic-dialect-only — add them as a custom provider: `devbuddy auth provider add go-ant --base-url https://opencode.ai/zen/go --type anthropic_messages`, then `devbuddy auth add go-ant oc_sk_your_key`.
- Both send the `x-opencode-session` header (one stable ID per CLI session) that OpenCode uses for routing + prompt caching.

---

## Commands

### `devbuddy onboard`
Interactive setup wizard. **Required** before any AI command. ~1 minute.

### `devbuddy init` (NEW in v0.4)
Create a `DEVBUDDY.md` template in the current directory.

```bash
devbuddy init           # creates DEVBUDDY.md
devbuddy init --force   # overwrite if exists
```

The template includes sections for project name, stack, conventions, file layout, AI notes, and style preferences. Edit it to describe your project — every AI command will use it as context.

Discovery order: `./DEVBUDDY.md` (project) → `~/.devbuddy/DEVBUDDY.md` (global fallback).

### `devbuddy chat` (NEW in v0.4)
Multi-message chat with AI. Saved to disk automatically.

```bash
devbuddy chat                          # start new global chat
devbuddy chat --project                # scope to current dir
devbuddy chat -c                       # resume most recent
devbuddy chat --chat <id>              # resume specific
devbuddy chat list                     # list saved chats
devbuddy chat list --scope project     # only project chats
devbuddy chat show <id>                # full message history
devbuddy chat branch <id>              # branch a chat
devbuddy chat export <id>              # export as Markdown
devbuddy chat export <id> -o out.md    # write to file
devbuddy chat rm <id>                  # delete
```

**In-REPL slash commands:**
- `/help` — show available commands (grouped: session / chat / model & provider / agent)
- `/exit` or `/quit` — save and exit
- `/clear` — clear screen
- `/save` — force-save
- `/new` — start a fresh chat in the same scope (v1.4.0; the old one stays saved)
- `/export [file]` — export the chat as Markdown (v1.4.0; default `devbuddy-chat-<id>.md`)
- `/summary` — AI generates a 1-paragraph summary of the chat so far
- `/compact` — AI compresses the context window, archiving raw history locally
- `/model <name>` — switch model for subsequent turns (`--manual <id>` for any ID)
- `/provider <id>` / `/switch-provider` — switch provider (restores its saved model)
- `/key <name>` — switch named API key (`/key clear` to unselect)
- `/theme <dark|light|auto>` — switch the UI theme live (v1.4.0)
- `/system <text>` — set/override system prompt (`/system clear` to reset)
- `/branch` — branch the chat at the current point
- `/title <text>` — rename the chat
- `/history` — message count + token estimate
- `/cost` — token usage: measured session + lifetime totals (v1.5.0; estimates flagged)
- `/context` — show which `DEVBUDDY.md` is being used
- `/thinking` — toggle step-by-step reasoning
- `/mode` — current mode, provider, model, and theme
- `/agent` / `/chat` — switch between agent and chat modes
- `/reset` — clear conversation history (keeps the chat)
- `/agents` — list sub-agent models

**Input line (v1.4.0):** ↑/↓ walk your message history (your draft is preserved), Tab/→ accept the inline suggestion, Ctrl-C clears the line (on an empty line it saves + exits), Ctrl-D on an empty line saves + exits.

**Storage:**
- Global chats: `~/.devbuddy/chats/<id>.json`
- Project chats: `./.devbuddy/chats/<id>.json`

Each chat is a single JSON file — easy to back up, copy, or inspect.

### `devbuddy ask "<question>"`
Ask any question. Uses `DEVBUDDY.md` as context if present. Streams by default.

```bash
devbuddy ask "what is a closure?"
devbuddy ask "why does this fail?" --file src/app.js   # attach a file (repeatable)
cat error.log | devbuddy ask "explain this error"      # piped stdin is auto-attached
devbuddy ask "hi" --stdin                              # force reading stdin
devbuddy ask "hi" --json                               # one parseable JSON object
devbuddy ask "hi" --no-stream --thinking               # wait for the full answer
```

Piped stdin is auto-detected for pipes and redirects (never for TTYs or `/dev/null`, so plain `ask` never blocks). Files and stdin are capped at 200KB each.

### `devbuddy summarize <file>`
Condense a file (or stdin) into key points.

### `devbuddy explain <file>`
Explain code in plain language.

### `devbuddy translate "<text>"`
Translate text.

### `devbuddy agent`
Agentic harness — read, write, edit files; run shell commands. **Off by default.**

**v1.5.0:** tools are called through the provider's **native function-calling API** (OpenAI `tools`, Anthropic `tool_use`) with real JSON schemas — faster and far more reliable than typed `TOOL:` blocks. Providers without native support (Cohere, legacy endpoints, gateways that reject `tools`) automatically use the plain-text protocol instead; the run header shows which mode is active. `DEVBUDDY_AGENT_MAX_STEPS` is honored (`--max-steps` > env > config > 20), and the summary reports measured token usage for the run.

```bash
devbuddy agent toggle                  # enable
devbuddy agent status                  # show config
devbuddy agent run "<task>"            # run
devbuddy agent run --plan "<task>"     # planner mode (NEW)
devbuddy agent run --allow <dir> "<task>"  # grant extra dir access (NEW)
devbuddy agent run --yolo "<task>"     # skip confirms (DANGEROUS)
devbuddy agent run --max-steps 30 "<task>"
devbuddy agent toggle --off            # disable
```

**Tools available to the agent:**
- `read_file` — read a file's contents (parallel-safe, 200KB max)
- `write_file` — write a new file (or overwrite)
- `edit_file` — find-and-replace in an existing file (refuses non-unique matches)
- `list_files` — list a directory (parallel-safe)
- `glob_search` — find files by pattern (parallel-safe, NEW)
- `run_shell` — execute a shell command (30s timeout)
- `plan` — record a multi-step plan (NEW)
- `finish` — signal task complete

**Safety:**
- **Per-session allowlist:** agent can only access CWD by default. Grant more with `--allow <dir>` (repeatable).
- **CWD-traversal blocked:** even with `--allow`, paths must fall within an allowed root.
- **Mutating actions prompt for confirmation** by default. `--yolo` skips (DANGEROUS).
- **Auto-rollback:** if a tool fails mid-step, all `write_file` / `edit_file` mutations from that step are rolled back automatically.
- **Shell commands time out after 30s.**
- **Project context loaded:** `DEVBUDDY.md` is added to the agent's system prompt.
- **Project memory loaded:** `./.devbuddy/memory.md` (if present) is shown to the agent at the start of each run — update it to give the agent persistent notes.

### `devbuddy auth`
Manage API keys across all providers.

```bash
devbuddy auth                          # status
devbuddy auth providers                # list all 17 providers
devbuddy auth set <key>                # set key for active provider
devbuddy auth set <key> --provider groq
devbuddy auth add <provider> <key>     # add key without switching (v0.5+)
devbuddy auth switch <provider>        # switch active provider (v0.5+)
devbuddy auth model [name]             # set/show model — any ID works (v1.0.1+)
devbuddy auth model llama3.2:8b        # custom model IDs allowed
devbuddy auth clear [provider]
```

### `devbuddy phone` (v1.1.0, experimental)
AI phone control via ADB/Shizuku. **Ollama-only.**

```bash
devbuddy phone enable                  # strict trust gate (type "I trust this AI")
devbuddy phone enable --mode rish      # Shizuku mode (on-phone)
devbuddy phone enable --mode rish --rish-path /data/data/moe.shizuku.privileged.api/start.sh
devbuddy phone rish-path /path/to/rish # set custom rish binary location (v1.1.2)
devbuddy phone rish-path ""            # clear (use rish from PATH)
devbuddy phone status                  # show config + connectivity
devbuddy phone test                    # test connectivity
devbuddy phone devices                 # list connected devices
devbuddy phone disable                 # disable
```

Then use with `devbuddy --phone` or `devbuddy agent run --phone "<task>"`.

### `devbuddy todo`
Quick local todos with priorities. **Offline — no AI needed.**

```bash
devbuddy todo add "ship the release" -p high   # high | medium | low (validated)
devbuddy todo list                             # open first, then priority, then age
devbuddy todo list --open                      # only open todos
devbuddy todo list --json                      # machine-readable (v1.4.0)
devbuddy todo edit 3 "ship the release notes"  # rewrite text (v1.4.0)
devbuddy todo prio 3 high                      # change priority (v1.4.0)
devbuddy todo done 3                           # mark done
devbuddy todo undo 3                           # reopen
devbuddy todo rm 3                             # remove
devbuddy todo clear                            # remove all completed
```

### `devbuddy config`
Persistent settings at `~/.devbuddy/config.json`.

```bash
devbuddy config                        # show all
devbuddy config set language zh
devbuddy config set theme light        # dark | light | auto — applied live (v1.4.0)
devbuddy config set agentEnabled true
devbuddy config set agentYolo false    # (don't enable this casually)
devbuddy config set autoUpdate silent
devbuddy config set experimentalCommandGuard true  # run_shell always confirms, even with --yolo (v1.4.0)
devbuddy config set autoCompactAt 30   # auto-compaction message threshold (v1.5.0)
devbuddy config set autoCompact false  # disable auto-compaction (v1.5.0)
devbuddy config export backup.json     # ⚠ contains API keys in plaintext
devbuddy config import backup.json     # validated + merged over defaults (v1.4.0)
devbuddy config reset
```

**Key security (v1.5.0):** `config.json` is created `0600` (owner-only) and an existing world-readable file is tightened automatically on the next run — `devbuddy features` reports it as `config-perms`. Prefer env vars (`OPENAI_API_KEY`, `OPENCODE_API_KEY`, …) if you don't want keys on disk at all.

**Themes (v1.4.0):** `dark` (default) keeps the cyan-on-dark look; `light` swaps in darker, saturated colors that stay readable on light terminals; `auto` detects your background from `COLORFGBG`. Inside the REPL, `/theme <name>` switches instantly and `/mode` shows the active palette.

### `devbuddy update`
Manually check for and install updates.

```bash
devbuddy update           # check + install
devbuddy update --check   # check only
```

---

## MCP (Model Context Protocol) servers

Connect devbuddy to any MCP server — locally via stdio, or remotely via HTTP/SSE. MCP tools are auto-discovered and made available to the agent.

### Configure

```bash
# Add a stdio server (runs a local command)
devbuddy mcp add filesystem stdio \
  --command npx \
  --args -y @modelcontextprotocol/server-filesystem /path/to/allow

# Add an HTTP server (remote)
devbuddy mcp add remote-api http \
  --url https://example.com/mcp \
  --header "Authorization=Bearer secret"

# List configured servers
devbuddy mcp list

# Test a server (connects + lists its tools)
devbuddy mcp test filesystem

# Remove a server
devbuddy mcp remove filesystem
```

### Config files (layered)

| Source | Path | Notes |
|--------|------|-------|
| Global | `~/.devbuddy/mcp.json` | All projects |
| Project | `./.devbuddy/mcp.json` | Overrides global (per-project) |
| config.json | `~/.devbuddy/config.json` `mcp` section | Overrides files |

Load order: global → project → config.json (later wins).

### Using MCP tools in the agent

When you run `devbuddy agent`, MCP tools are auto-discovered and registered with the prefix `mcp_<server>_<tool>`. The agent can call them like any other tool:

```
TOOL: mcp_filesystem_read_file
{"path": "/path/to/file"}
END_TOOL
```

The agent's system prompt automatically lists all available MCP tools.

---

## Experimental: Remote AI connector

⚠️ **Experimental.** For users who don't have local API keys and want to use a remote AI instead. Gated by `experimentalRemoteAI: true` config.

### Enable

```bash
devbuddy config set experimentalRemoteAI true
```

### SSH connector

Run prompts on a remote machine that has `devbuddy-agent` (or any command that reads stdin and writes stdout).

```bash
# One-shot
devbuddy remote ssh user@gpu-box "explain this code: $(cat src/app.js)"

# Interactive
devbuddy remote ssh user@gpu-box

# Test connectivity
devbuddy remote ssh-test user@gpu-box

# Options
devbuddy remote ssh user@host "prompt" --port 2222 --identity ~/.ssh/id_ed25519 --command my-agent
```

### Claude Desktop connector

Talk to a local Claude Desktop instance via its MCP server. Requires Claude Desktop running with MCP enabled.

```bash
devbuddy remote claude "what is 2 + 2?"
devbuddy remote claude-test
```

### Status

```bash
devbuddy remote status
```

⚠️ **Warnings:**
- SSH: prompts are sent to the remote machine in plaintext over SSH. Make sure you trust the remote.
- Claude Desktop: requires Claude Desktop installed and configured to expose a chat tool via MCP.
- This feature is experimental and may change or be removed in future versions.

---

## DevBuddy as an MCP server (experimental)

Run DevBuddy itself as an MCP server. Other MCP clients (Claude Desktop, etc.) can connect and use DevBuddy's capabilities.

### Enable (gated)

```bash
devbuddy config set experimentalActAsMcp true
```

### Run as SSE server (HTTP)

```bash
devbuddy act-as-mcp                              # default: SSE on :8765
devbuddy act-as-mcp --port 9000 --host 0.0.0.0   # custom port/host
```

Other MCP clients connect to `http://127.0.0.1:8765/sse`.

### Run as stdio server

```bash
devbuddy act-as-mcp --transport stdio
```

Launched by another MCP client (e.g., Claude Desktop config) — communicates via stdin/stdout.

### Exposed tools (12)

| Tool | Description |
|------|-------------|
| `chat` | Forward a prompt to DevBuddy's configured AI provider |
| `read_file` | Read a file (CWD-scoped) |
| `write_file` | Write a file |
| `edit_file` | Find-and-replace in a file |
| `list_files` | List directory contents |
| `grep_search` | Regex search of file contents |
| `glob_search` | Find files by pattern |
| `run_shell` | Run a shell command |
| `list_todos` | List DevBuddy todos |
| `add_todo` | Add a todo |
| `done_todo` | Mark a todo as done |
| `get_config` | Get current config (keys masked) |

---

## New v1.0 commands

### `devbuddy commit`
Generate a conventional commit message from staged changes.

```bash
devbuddy commit                  # show suggested message
devbuddy commit --apply          # commit with the message (after confirm)
devbuddy commit --unstaged       # use unstaged changes
```

### `devbuddy review`
AI code review on a diff (streaming output).

```bash
devbuddy review                  # review staged changes
devbuddy review --unstaged       # review unstaged
devbuddy review --commit HEAD~1  # review a specific commit
```

### `devbuddy doctor`
Diagnose setup issues.

```bash
devbuddy doctor                  # checks Node, config, keys, MCP, network, git
devbuddy doctor --json           # machine-readable report (scripts / issues)
```

### `devbuddy features` (NEW in v1.2.5)
Review **every feature** of the CLI in one command — core (node, config, onboarding, provider, API key, model, context), storage (config perms, chats, todos, history, MCP), agent & phone, and extras (updater, network, git, remote, act-as-mcp).

```bash
devbuddy features                # full review
devbuddy features --json         # machine-readable report (attach to GitHub issues)
devbuddy features --live         # also ping the active AI provider end-to-end (~8 tokens)
devbuddy features --category core|storage|agent|extras   # one area only
devbuddy features --quiet        # only the ! and ✗ rows
```

Each feature is marked **✓ configured** · **! not configured** (with the exact command to set it up) · **✗ broken** (configured but failing — that's a bug, file an issue) · **– off** (optional/experimental). Exit code is 1 when anything is broken, so scripts can gate on it. Every `!` / `✗` row carries the exact fix command, and `--json` prints a clean report you can paste into a GitHub issue.

### `devbuddy history`
Show command history.

```bash
devbuddy history                 # last 20 commands
devbuddy history -n 50           # last 50
devbuddy history --grep "agent"  # filter
devbuddy history --stats         # top commands + commands/day
devbuddy history --clear         # clear history
```

Every command you run is recorded automatically — including meta commands like `history`, `features`, or `doctor` themselves (and the bare REPL, as `repl`, since v1.5.0). API keys are masked in the log: `auth set` / `auth add` / `auth key add` keys show as `[masked]`, and any token matching `sk-`/`hf_`/`ghp_`/`oc_sk_`/etc. shapes is masked too.

### `devbuddy usage` (NEW in v1.5.0)
Real token-usage report, straight from provider responses.

```bash
devbuddy usage            # totals + per-provider/model breakdown
devbuddy usage --json     # machine-readable counters
devbuddy usage --reset    # clear lifetime counters
```

Every `ask` / chat / agent / benchmark request records the API's own `usage` block — including streamed replies (`stream_options.include_usage`). When a server returns no usage, the request is estimated (chars/4) and **flagged as estimated** in the report. Counters live in `~/.devbuddy/usage.json` (numbers only — no prompts or replies). Inside the REPL, `/cost` shows the same data for the current session plus lifetime totals. No dollar figure is invented: token counts are exact, prices vary per provider.

---

## Phone control (experimental, v1.1.0)

⚠️ **Experimental + dangerous.** Lets the AI agent control your Android phone via ADB or Shizuku (rish). **Ollama-only** for safety — no cloud APIs see your phone screen.

### Enable (strict trust gate)

```bash
# 1. Switch to Ollama (required)
devbuddy onboard          # pick ollama
# (or) devbuddy auth switch ollama

# 2. Enable phone control
devbuddy phone enable
# → shows all 11 tools
# → checks ADB/rish connectivity
# → type "I trust this AI" verbatim to confirm
```

### Use

```bash
# Unified REPL with phone tools
devbuddy --phone

# One-shot agent with phone tools
devbuddy agent run --phone "open WhatsApp and send a message to Mom"
devbuddy agent run --phone "take a screenshot and tell me what's on screen"
devbuddy agent run --phone "open settings and turn on battery saver"
```

### 11 phone tools

| Tool | Description | Tags |
|------|-------------|------|
| `phone_devices` | List connected devices / verify Shizuku | parallel-safe |
| `phone_screenshot` | Capture screenshot to `.devbuddy/phone-screenshots/` | — |
| `phone_tap` | Tap at (x, y) | confirm |
| `phone_long_press` | Long-press at (x, y) | confirm |
| `phone_swipe` | Swipe from (x1,y1) to (x2,y2) | confirm |
| `phone_type` | Type text into focused field | confirm |
| `phone_key` | Send key event (home, back, power, etc.) | confirm |
| `phone_launch_app` | Launch app by package name | confirm |
| `phone_list_apps` | List installed apps | parallel-safe |
| `phone_current_app` | Get focused app's package name | parallel-safe |
| `phone_shell` | Run arbitrary shell command | confirm, **DANGEROUS** |

### Two control modes

- **`adb`** (default) — DevBuddy runs on PC, phone connected via USB or WiFi (`adb connect <ip>:5555`). Commands run via `adb shell ...`.
- **`rish`** — DevBuddy runs on the phone itself (e.g. Termux), uses [Shizuku](https://shizuku.rikka.app/) for ADB-level access without root. Commands run via `rish ...`.

```bash
devbuddy phone enable --mode rish   # for on-phone Shizuku mode
devbuddy phone enable --mode adb    # for PC→phone ADB mode (default)
```

### Management

```bash
devbuddy phone status    # show config + connectivity
devbuddy phone test      # test connectivity only
devbuddy phone devices   # list connected devices (ADB mode)
devbuddy phone disable   # disable phone control
```

### Safety

1. **Ollama-only** — phone control sends screen content to the AI. Ollama runs locally, so no data leaves your machine. Cloud APIs (OpenAI, Anthropic, etc.) would receive your phone screen, which is unsafe.
2. **Strict trust gate** — `devbuddy phone enable` lists all 11 tools with their tags, checks connectivity, then requires typing `I trust this AI` verbatim.
3. **`phone_shell` blocks** `rm -rf /`, `dd if=`, `mkfs` commands.
4. **All mutating tools** (tap, swipe, type, key, launch, shell) prompt for confirmation by default. Use `--yolo` to skip (DANGEROUS).

### Prerequisites

**ADB mode:**
- `adb` installed (`apt install adb` / `brew install adb`)
- Phone has USB debugging enabled (Developer Options → USB Debugging)
- Phone connected via USB, or `adb connect <phone-ip>:5555` for WiFi
- Verify: `adb devices` should list your phone

**rish mode:**
- [Shizuku](https://shizuku.rikka.app/) app installed and running on the phone
- `rish` shell on your PATH (Shizuku provides this)
- DevBuddy running on the phone itself (e.g. in Termux)

### Inspired by

- [ClosePaw](https://github.com/imoonkey/closepaw) — open-source Android phone-use agent. Their toolset (mobile_action, open_app, system_button, shell, screenshot) maps directly to DevBuddy's 11 phone tools.
- [Shizuku](https://shizuku.rikka.app/) — ADB-level access without root, for on-phone mode.

---

## Project context: DEVBUDDY.md

Drop a `DEVBUDDY.md` in your project root. Its contents are appended to the system prompt of every AI command run from that directory.

Example:

```markdown
# DEVBUDDY.md

## Project
**Name:** my-api
**Stack:** Node.js + Express + Postgres

## Conventions
- 2-space indentation
- Prefer named exports
- All public functions need JSDoc comments

## Things the AI should know
- Test runner is vitest (not jest)
- Don't introduce new top-level dependencies without asking
```

Discovery order: `./DEVBUDDY.md` (project) → `~/.devbuddy/DEVBUDDY.md` (global).

Run `devbuddy init` to create a template.

---

## How the agentic harness evolved (design notes)

DevBuddy takes inspiration from many open-source agentic harnesses, while staying smaller than any of them:

**From OpenClaude:**
- ✅ Single-file agent core, tool registry as plain object
- ✅ Plain-text tool-call protocol (works with small models)
- ✅ Sub-agent pattern (agent-as-tool, v0.5+)

**From Hermes:**
- ✅ Provider abstraction (17 providers, one interface)
- ✅ `grep_search` + `web_fetch` tools (v0.5.5+)

**From Aider (v0.4+):**
- ✅ Auto-rollback on failure — mutations in a failed step are reverted
- ✅ Per-file backups recorded before each mutation
- ✅ `git_diff` tool (v0.5.5+)

**From Cline (v0.4+):**
- ✅ Planner mode — agent writes a plan first, then executes step-by-step
- ✅ Progress display between steps
- ✅ Project memory file (`.devbuddy/memory.md`)
- ✅ `memory_update` tool (v0.5.5+)

**From Continue (v0.4+):**
- ✅ `DEVBUDDY.md` project context (similar to `.continuerc.json`)
- ✅ Auto-discovery from CWD with home fallback

**From Gemini CLI / Qwen CLI (v0.5+):**
- ✅ Inline auto-suggest in the REPL (fish-shell style)
- ✅ Unified REPL (chat + agent in one session, switch with `/agent`)
- ✅ Welcome banner design

**From ClosePaw (v1.1.0+):**
- ✅ Phone control toolset (`phone_tap`, `phone_swipe`, `phone_type`, `phone_screenshot`, `phone_launch_app`, `phone_shell`)
- ✅ Two control modes (ADB for PC→phone, Shizuku/rish for on-phone)
- ✅ Safety-first design (Ollama-only, trust gate)

**What we still don't have (by design):**
- ❌ Tree-of-thought planning (linear plans only)
- ❌ Vector embeddings / RAG (use `DEVBUDDY.md` instead)
- ❌ Multi-modal (text only — phone screenshots are saved as files, not sent to the model)
- ❌ Plugin system (yet)

The core is ~10,100 lines across 44 files (all of `src/`), with 2 runtime deps (`chalk`, `commander`). Still smaller than OpenClaude, Hermes, Aider, Cline, Continue, or ClosePaw.

---

## Files

- `~/.devbuddy/config.json` — settings
- `~/.devbuddy/chats/<id>.json` — global chats
- `~/.devbuddy/DEVBUDDY.md` — global project context (fallback)
- `~/.devbuddy/mcp.json` — MCP server config (global)
- `~/.devbuddy/history.jsonl` — command history
- `~/.devbuddy/todos.json` — todos
- `./.devbuddy/chats/<id>.json` — project-scoped chats
- `./.devbuddy/mcp.json` — MCP server config (project)
- `./.devbuddy/memory.md` — agent project memory
- `./.devbuddy/phone-screenshots/` — phone screenshots (v1.1.0+)
- `./DEVBUDDY.md` — project context (preferred)

---

## Troubleshooting

| Error | Fix |
|-------|-----|
| `DevBuddy is not onboarded yet` | `devbuddy onboard` |
| `No API key set for X` | `devbuddy auth set <key>` or `devbuddy onboard --force` |
| `rate limit hit (429)` | Wait, switch models, or switch providers |
| `rejected your API key (HTTP 401)` | Re-create key at provider's site, re-onboard |
| `Agent mode is currently OFF` | `devbuddy agent toggle` |
| `Refusing to access path outside allowed roots` | Run from your project root, or use `--allow <dir>` |
| `old_string appears N times; needs to be unique` | Make the search string more specific (include surrounding context) |
| `Phone control is Ollama-only` | Switch: `devbuddy auth switch ollama` |
| `Phone not accessible in 'adb' mode` | Install adb, enable USB debugging, connect phone |
| `act-as-mcp is experimental and gated` | `devbuddy config set experimentalActAsMcp true` |
| `devbuddy: command not found` after installing (Termux) | Re-run the install one-liner (fixed in v1.5.2). If it's still not found: `export PATH="$PREFIX/bin:$PATH"` |
| `npm warn invalid config allow-git` | `npm config delete allow-git` — npm ≥ 12 rejects the old `true` value (v1.5.2 installer removes it automatically) |
| `ENOENT … uv_cwd` during install | Fixed in v1.5.2 — re-run the one-liner |
| Not sure if a feature is configured or working | `devbuddy features` (add `--json` for a report to attach to issues) |
| Run `devbuddy doctor` to diagnose other issues |

---

## Roadmap

- [x] ~~Streaming responses~~ ✅ v1.0.0
- [x] ~~`devbuddy commit`~~ ✅ v1.0.0
- [x] ~~`devbuddy review`~~ ✅ v1.0.0
- [x] ~~Phone control~~ ✅ v1.1.0
- [x] ~~Termux installer fix~~ ✅ v1.5.2 — curl one-liner now copy-installs + forwards args
- [x] ~~Shell completions~~ ✅ v1.6.0 — `devbuddy completion bash|zsh|fish`
- [x] ~~Termux doctor checks~~ ✅ v1.6.0 — detects `$PREFIX/bin` PATH issues
- [x] ~~Updater pinned~~ ✅ v1.6.0 — fallback installs exact checked version
- [x] ~~Agent shell hardening~~ ✅ v1.6.0 — proper shell escaping, no injection
- [ ] iOS support for phone control (via AppleScript/Shortcuts — limited, future)
- [ ] Multi-modal (send phone screenshots to vision models — future, opt-in)
- [ ] Plugin system for custom tools (future, gated)
- [ ] Not planned: npm registry publish — `curl` + GitHub is the channel (like nvm/rustup; avoids 2FA/token churn + spam)

## Contributing

PRs welcome!

```bash
git clone https://github.com/TheStrongestOfTomorrow/DevBuddy-CLI.git
cd DevBuddy-CLI
npm install
node bin/devbuddy.js --help
npm test                      # 70+ offline checks: 51+ smoke + 19 unit (mock provider, isolated HOME)
```

The test suite needs no API keys and no internet — it runs the real CLI against a local mock OpenAI-compatible provider. Add a check to `test/smoke.mjs` for every bug fix.

## License

MIT — see [LICENSE](./LICENSE).

## Release history

Per-version update notes, newest first — the full technical list lives in [CHANGELOG.md](./CHANGELOG.md).

### What's new in v1.6.0

- 🎯 **Shell completions** — `devbuddy completion bash|zsh|fish` generates a source-able script for all 24 commands + flags. `eval "$(devbuddy completion bash)"` gives you Tab completion for every subcommand. No deps.
- 📊 **Usage CSV + history export** — `devbuddy usage --csv` dumps per-model totals as CSV (for sheets/scripts), `devbuddy history --json` / `--export file.json` gives you machine-readable logs.
- 🩺 **Doctor actually fixes** — `devbuddy doctor --fix` auto-repairs `chmod 600 config.json` + removes the old `allow-git true` npm warning. Doctor + `features` now detect Termux (`$PREFIX` not in PATH, missing bin) instead of silently passing.
- 🛡️ **Agent shell hardening** — `glob_search`/`grep_search`/`git_diff`/`tree` used string stripping (`[].replace(/[\"\`$\\\\]/g,"")`) which still allowed `; | & $()` injection. Now uses proper POSIX single-quote escaping (`shellEscape`). `find`/`rg`/`grep` calls are safe even with hostile pattern input.
- 📌 **Updater pinned** — fallback path (`npm install -g repo`) now pins the exact checked version (`repo@1.6.0`) instead of floating `latest` — no surprise jumps.
- 🧩 **Termux-aware templates** — `devbuddy init --termux` creates a DEVBUDDY.md with phone/Termux notes section; auto-detects Termux via `$PREFIX`.
- ✅ **Todo export** — `devbuddy todo export [file] [--json]` dumps your todos as Markdown or JSON.
- 🔧 **CI fixed** — `actions/checkout@v4` + `setup-node@v4` bumped to **v5**, clears Node 20 deprecation warnings.
- 🧪 **Tests still green** — 47 smoke + 19 unit = 66 checks pass.

### What was new in v1.5.2

### What was new in v1.5.0

- 🔌 **8 new providers — OpenCode Zen, OpenCode Go + 6 more.** One `OPENCODE_API_KEY` unlocks the Zen pay-as-you-go gateway (`opencode_zen`) and the $10/mo Go coding-model subscription (`opencode_go`); requests send the `x-opencode-session` header OpenCode asks for, and `devbuddy auth model` fetches the **live** catalog (it rotates weekly). Also new: **DeepSeek**, **Google Gemini** (free tier), **xAI Grok**, **Cerebras** (free, ultra-fast), **Perplexity** (search-augmented), and **GitHub Models** (free with a PAT). That's 17 built-ins + unlimited custom providers.
- 🧠 **Native tool calling for the agent** — the agent now sends real JSON tool schemas via the OpenAI `tools` and Anthropic `tools`/`tool_use` APIs instead of asking the model to type `TOOL:` blocks. Tool results go back as proper `tool`/`tool_result` messages. If a server rejects `tools` (older Ollama, small gateways), the agent **automatically falls back to the plain-text protocol** mid-run — nothing breaks.
- 📊 **Real token-usage tracking** — every request records the provider's own `usage` block (streams too, via `stream_options.include_usage`). New **`devbuddy usage`** command shows per-provider/model totals (`--json`, `--reset`); REPL **`/cost`** shows measured session + lifetime tokens. Requests without an API usage block are estimated (chars/4) and clearly flagged — no more pretending estimates are measurements.
- 🔐 **API keys are private now** — `config.json` is written `0600` (owner-only) and pre-existing world-readable configs are tightened on the next run. `devbuddy features` gained a `config-perms` check. `auth key add` secrets (incl. `oc_sk_` OpenCode keys) are masked in command history.
- 🗜️ **Auto-compaction** — long REPL conversations compact into an AI summary automatically at a message threshold (`autoCompactAt`, default 30; disable with `autoCompact false`). Previously the loop silently dropped everything past the last 20 messages. The compaction archive is also capped (500 messages) instead of growing forever.
- ⏱️ **Provider requests have timeouts** — a hung endpoint can't freeze the CLI anymore (120s default, `DEVBUDDY_REQUEST_TIMEOUT_MS`; streams 10 min, `DEVBUDDY_STREAM_TIMEOUT_MS`).
- 🧪 **65-check offline test suite** — 46 end-to-end checks (now incl. native tool-calling agent runs in **both** dialects, the fallback path, usage, perms, auto-compaction) + a new 19-check unit suite (`test/unit.mjs`) for the tool parser, dialect conversion, allowlist, and rollback.

#### 🛠️ Bug-fix sweep (v1.5.0)

- 🔀 **`auth switch` validates keys correctly** — it accepted *any* active named key (even one bound to a different provider) and ignored env vars. It now resolves the key exactly like requests do, and tells you the env-var name when one exists.
- 🧹 **`auth clear` unselects bound named keys** — clearing a provider used to leave its named key active, silently authenticating "keyless" requests.
- 🐛 **`DEVBUDDY_AGENT_MAX_STEPS` works** — the env var was quoted in the prompt but never honored. Precedence: `--max-steps` > env > config > 20.
- 💾 **REPL `/model` persists** — it only saved to the chat record, so `ask` and future sessions reverted. It now saves to the provider config like `devbuddy auth model`.
- 📋 **`/provider` lists custom providers** (and marks them `(custom)`); `/agents` too.
- 🧯 **Parallel-block crash fixed** — a text `PARALLEL:` block containing a mutating tool threw unhandled; multi-call turns now run sequentially with per-call rollback unless every call is read-only.
- 🕵️ **Silent failures leave a trace** — ~20 `catch {}` blocks now log through `DEVBUDDY_DEBUG=1` (model-list fetches, MCP cleanup, history writes, usage persistence…). The root REPL is recorded in history (as `repl`), and a corrupt config no longer loses `createdAt`.
- 🧽 **Dead `experimentalCustomEndpoints` flag removed** — it was listed in config help since v1.3.0 but never did anything.

See [CHANGELOG.md](./CHANGELOG.md) for the full list.

---

### What was new in v1.4.0

- 🎨 **Live UI themes + refresh** — `devbuddy config set theme dark|light|auto` finally *does* something (the setting existed since v1.0.0 but was never applied). `light` uses darker, saturated colors readable on light terminals; `auto` detects your background. Switch live in the REPL with `/theme <name>`. The whole UI got a refresh: a width-aware welcome banner (borders align even with colored content), grouped `/help`, a richer `/mode`, and a spinner that shows elapsed time.
- ⌨️ **Fish-style ↑/↓ history** in the REPL input line — walk previous messages while keeping your current draft. **Ctrl-C clears the line** instead of killing the session, and **Ctrl-C/Ctrl-D on an empty line save the chat before exiting** (they used to `process.exit()` mid-read and lose it).
- 📤 **REPL `/export [file]` + `/new`** — export the current chat as Markdown without leaving the session, or start a fresh chat (the old one stays saved).
- 📎 **`devbuddy ask` context attachments** — pipe logs straight in (`cat error.log | devbuddy ask "why does this fail?"`, auto-detected) and attach files with `--file <path>` (repeatable). `--json` now really outputs JSON.
- ✅ **`devbuddy todo edit/prio` + `--json`** — rewrite a todo (`todo edit 3 new text`), change its priority (`todo prio 3 high`), and pipe the list (`todo list --json`). Invalid priorities are rejected instead of silently downgraded.
- 🛡️ **`experimentalCommandGuard` is real now** — enable it and dangerous agent commands (`run_shell`) always preview + confirm, **even under `--yolo`**. The flag shipped in v1.3.0 but was never wired up.
- 🧪 **`npm test` is a real test suite** — 29 offline end-to-end checks against a local mock provider (isolated HOME, no API keys, no internet).

#### 🛠️ Bug-fix sweep

- 🌊 **Streaming replies are no longer corrupted** — the REPL spinner used to paint over streamed tokens and erase the last line of the reply. It now stops the instant the first token arrives.
- 🎯 **`devbuddy benchmark` actually benchmarks each provider** — it used to hit the *active* provider once per row. Every row now targets its own provider with its own key and model.
- 🔑 **Named keys no longer leak across providers** — a selected named key was used for *every* provider (wrong key → 401). Keys now only apply to the provider they were saved for; `/provider` switching restores that provider's saved model and warns when no key is set.
- 🐛 **`edit_file` no longer corrupts `$`-patterns** — `$&`, `` $` ``, `$'`, `$$` in replacement text were interpreted as regex substitution patterns and mangled code. Replacements are literal now.
- 🧯 **Safer config & chats** — `config import` validates and merges instead of silently corrupting settings; `config export` warns about plaintext keys; chat IDs can't traverse out of the chats directory; piped REPL input no longer hangs or drops lines.
- 🧹 **Smaller fixes** — `ask --json` emits JSON; slash auto-suggest covers all REPL commands; `completeStream` errors include the response detail; `hr()` prints in no-color mode; help shows the real version; `install.sh` exits when Node/npm are missing; `web_fetch` sends the real version.

See [CHANGELOG.md](./CHANGELOG.md) for the full list.

---

### What was new in v1.3.0

- 🔌 **Custom API Providers & Endpoint Types** — create and use custom providers with your own Base URLs and endpoint formats using `devbuddy auth provider add <id> --base-url <url> --type <type>`. Supports `openai_chat` (`/chat/completions`), `openai_completions` (`/completions`), `openai_responses` (`/responses`), and `anthropic_messages` (`/v1/messages`).
- 🔑 **Named API Key Management** — save, name, and select multiple keys across providers using `devbuddy auth key add <name> <key>`, `devbuddy auth key list`, `devbuddy auth key select <name>`, and `devbuddy auth key remove <name>`.
- ⚡ **In-Session Provider & Key Switching** — switch active providers and named keys directly inside the chat/agent REPL using `/provider <id>`, `/switch-provider`, and `/key <name>`.
- 🗜️ **AI Context Compaction (`/compact`)** — compress active conversation history in the REPL into intelligent summaries using AI compaction while maintaining working context and archiving raw local logs.
- 🛠️ **Config Import / Export & Benchmark Tool** — backup and restore settings with `devbuddy config export` and `devbuddy config import`. Test and compare response latency across configured providers using `devbuddy benchmark`.

#### 🔄 Upgrading from v1.1.3 or older (Fixing stuck auto-updates)

If your installation is stuck on v1.1.3 or an older version where auto-update no longer fires:

1. **Uninstall the old version:**
   ```bash
   npm uninstall -g @thestrongestoftomorrow/devbuddy
   # or if installed under the legacy package name:
   npm uninstall -g devbuddy
   ```

2. **Re-install the latest v1.5.0 release from GitHub:**
   ```bash
   npm install -g TheStrongestOfTomorrow/DevBuddy-CLI
   ```

3. **Or run force update:**
   ```bash
   devbuddy update --force-install
   ```

---

### What was new in v1.2.5

- 🩺 **`devbuddy features` — review every feature in one command.** Walks through the whole CLI (core, storage, agent & phone, extras) and marks each feature **✓ configured** · **! not configured** (with the exact command to set it up) · **✗ broken** (configured but failing — file an issue!) · **– off** (optional/experimental). `devbuddy features --json` prints a machine-readable report you can attach to GitHub issues; `--live` also pings your active AI provider end-to-end (~8 tokens). Exits 1 when something is broken, so scripts can use it too.
- 🎯 **`devbuddy features --category core|storage|agent|extras`** — review just one area of the CLI (great for CI); `--quiet` shows only the `!` / `✗` rows.
- 📜 **`devbuddy history` actually records now** — the recorder existed since v1.0.0 but was never wired up, so history was always empty. Every command is recorded (API keys masked), and `--grep` / `--clear` finally have data to work on.
- 📊 **`devbuddy history --stats`** — top commands and commands-per-day, straight from your history file.
- 🔒 **`config set` validates values** — `theme=banana`, `agentMaxSteps=abc`, or `stream=yes` used to be stored silently and break features later. Now you get a clear error instead.
- 🩺 **`devbuddy doctor --json`** — machine-readable diagnostics for scripts and GitHub issues.
- 🛠️ **`chat --agent/--project/-c/--chat/--allow` and `agent run --yolo/--allow/--phone` work now** — commander was silently routing these to the root program's identically-named global options, so the documented `chat` alias flags had never actually taken effect.
- 🛠️ **`--phone` refuses cleanly when disabled** — instead of pretending phone tools are active while silently running without them; `act-as-mcp --transport stdio` also keeps its stdout free of banner text so MCP clients see pure JSON-RPC.
- 🧹 **Smaller fixes** — `phone rish-path ""` now actually clears the path; `history --grep "<bad regex>"` gives a friendly error instead of a raw regex crash; `update --check` exits 1 when the check fails so scripts can tell.

### What was new in v1.1.5 (hotfix)

- 📱 **`phone_devices` honors the custom rish path** — the v1.1.2 `devbuddy phone rish-path` setting was ignored by the `phone_devices` agent tool, which kept probing plain `rish` from PATH and reported "Shizuku not available" even when the custom path worked.
- 🛠️ **Rish paths with spaces no longer break phone tools** — all phone tools (tap, swipe, type, shell, …) now quote the configured rish path, matching what `phone status` and screenshots already did.

### What was new in v1.1.3

- 🧠 **Thinking mode toggle** — `/thinking` in the chat REPL toggles step-by-step reasoning on/off. When on, the AI shows its reasoning before the final answer. When off (default), direct answers. Also `devbuddy ask --thinking` for one-shot use. `summarize`, `explain`, `translate` stay no-thinking by default.

### What was new in v1.1.2 (hotfix)

- 📱 **Custom rish path** — `devbuddy phone rish-path <path>` lets you set a custom path to the `rish` binary (Shizuku), for when it's not on PATH.

### What was new in v1.1.1 (hotfix)

- 🛠️ **Updater timeout fix** — GitHub API timeout increased from 4s → 15s, with 2 retries. Fixes `devbuddy update` failing on slow networks (e.g. Termux on phone).
- 🚀 **`devbuddy update --force-install`** — skips the GitHub API check entirely and just runs `npm install -g` directly. Use when the API times out or is rate-limited.

### What was new in v1.1.0

- 📱 **Phone control (experimental)** (`devbuddy phone`) — AI agent can control your Android phone via ADB or Shizuku (rish). 11 tools: tap, swipe, type, screenshot, launch apps, run shell, etc. **Ollama-only** for safety (no cloud APIs see your phone screen). Strict trust gate: type `I trust this AI` to enable. Inspired by [ClosePaw](https://github.com/imoonkey/closepaw).

### What was new in v1.0.1

- ✎ **Custom model ID during onboarding** — model picker now has a "Type your own model ID…" option for downloaded Ollama models, fine-tunes, or any unlisted model.
- 🔧 **`devbuddy auth model [name]`** — set or show the active provider's model. Accepts any model ID (no list restriction).

### What was new in v1.0.0 (major)

- 📡 **DevBuddy as an MCP server** (`devbuddy act-as-mcp`) — expose DevBuddy's capabilities as MCP tools. SSE + stdio transports. 12 exposed tools.
- 🌊 **Streaming responses** — `devbuddy ask` and the unified REPL stream tokens as they arrive.
- 🦙 **Ollama auth fix** — Ollama no longer requires an API key. Use it locally with zero setup.
- 📝 **`devbuddy commit`** — generate conventional commit messages from git diff.
- 🔍 **`devbuddy review`** — AI code review on staged/unstaged/commit (streaming).
- 🩺 **`devbuddy doctor`** — diagnose setup issues.
- 📜 **`devbuddy history`** — command history across sessions.
- 🎨 **Theme support** — `config set theme dark|light|auto`.

### What was new in v0.5.5

- 🔌 **MCP server support**, 🧪 **experimental remote-AI (SSH/Claude)**, 🔧 **5 new agent tools** (grep_search, web_fetch, memory_update, git_diff, tree).

### What was new in v0.5.1

- 🎯 **Unified REPL** — `devbuddy` (no subcommand) launches chat + agent in one session. `/agent` and `/chat` to switch modes.

### What was new in v0.5.0

- 🐟 **Inline auto-suggest**, 🤖 **Sub-agents**, 🔑 **Multi-key onboarding**, 🛠️ **Dual-channel auto-update**.

- 🐟 **Inline auto-suggest** in the chat REPL — fish-shell style. Type `/` and commands suggest themselves; type a filename and it auto-completes from CWD; type the start of a previous message and history suggests the rest. Press **Tab** or **→** to accept.
- 🤖 **Sub-agents** (`agent` tool) — the main agent can spawn focused sub-agents for subtasks, optionally with a different model. Sub-agents have their own tool loop (minus `agent` and `finish` to prevent recursion) and use a `return` tool to bubble results back.
- 🔑 **Multi-key onboarding** — onboard now asks "add another provider?" in a loop. Configure multiple providers in one pass.
- ➕ **`devbuddy auth add`** — add a key for another provider without re-onboarding.
- 🔄 **`devbuddy auth switch`** — instantly switch the active provider (uses a key you already added).
- 📦 **Post-install package integration** — releases can ship a `packages.json` manifest listing extra npm packages to auto-install + integration hooks to run.
- 🛠️ **Dual-channel auto-update** — updater fetches a tagged `.sh` script (`scripts/update-v<version>.sh`) first, falls back to `npm install -g` from GitHub releases if the script is missing.
- 💬 **New slash commands**: `/reset` (clear history, keep chat), `/agents` (list sub-agent models), `/cost` (token estimate).
- 🎨 **Gemini-CLI-inspired welcome banner** in chat REPL.

See [CHANGELOG.md](./CHANGELOG.md) for the full diff.

---

## Changelog

See [CHANGELOG.md](./CHANGELOG.md).

## Project structure

```
DevBuddy-CLI/
├── bin/
│   └── devbuddy.js
├── scripts/
│   ├── update-v1.6.0.sh          # tagged update script (dual-channel updater)
│   ├── packages-v1.6.0.json      # package manifest (empty)
│   └── ... (update-v0.5.0.sh, update-v1.0.0.sh, update-v1.5.0.sh, update-v1.5.2.sh, etc.)
├── test/
│   ├── smoke.mjs                 # 47-check offline end-to-end suite (npm test)
│   ├── unit.mjs                  # 19-check agent-internals unit suite (npm test)
│   └── mock-provider.mjs         # local mock provider (echo + tool-calling routes)
├── src/
│   ├── index.js                  # entrypoint + auto-update wiring + --phone flag
│   ├── ui.js                     # live themes (dark/light/auto) + box renderer + spinner
│   ├── store.js                  # config (0600) + todos persistence
│   ├── debug.js                  # DEVBUDDY_DEBUG trace for swallowed errors (v1.5.0)
│   ├── prompt.js                 # DEVBUDDY.md loader
│   ├── ai/
│   │   ├── providers.js          # 17-provider adapter + streaming + native tool calling
│   │   └── usage.js              # measured token-usage tracking (v1.5.0)
│   ├── agent/
│   │   ├── core.js               # native-tool planner loop + text fallback + auto-rollback
│   │   ├── tools.js              # 13 built-in tools + allowlist + rollback tracking
│   │   ├── phone-tools.js        # 11 ADB/Shizuku phone tools (v1.1.0)
│   │   ├── mcp-bridge.js         # MCP → agent tool bridge
│   │   └── subagent/
│   │       └── index.js          # sub-agent system (agent-as-tool)
│   ├── chat/
│   │   └── store.js              # chat persistence (global + project scopes)
│   ├── mcp/
│   │   ├── client.js             # MCP client (stdio + HTTP/SSE)
│   │   ├── config.js             # MCP server config loader (layered)
│   │   └── server.js             # DevBuddy as MCP server (act-as-mcp)
│   ├── remote/
│   │   ├── ssh.js                # experimental SSH remote-AI connector
│   │   └── claude-desktop.js     # experimental Claude Desktop connector
│   ├── ui/
│   │   └── suggest.js            # fish-shell-style auto-suggest + ↑/↓ history nav
│   ├── updater/
│   │   └── updater.js            # dual-channel auto-update (.sh + releases)
│   └── commands/
│       ├── onboard.js            # interactive setup wizard + multi-key + custom model
│       ├── repl.js               # unified chat + agent REPL (v0.5.1+)
│       ├── init.js               # DEVBUDDY.md template
│       ├── chat.js               # chat alias + subcommands (list/show/branch/export/rm)
│       ├── ask.js                # streaming AI Q&A + stdin/--file context + --json
│       ├── auth.js               # multi-provider key management + auth model
│       ├── agent.js              # agent run/toggle/status (--allow, --plan, --phone)
│       ├── phone.js              # phone control enable/disable/status/test (v1.1.0)
│       ├── mcp.js                # MCP server management
│       ├── act-as-mcp.js         # DevBuddy as MCP server
│       ├── remote.js             # experimental remote-AI (SSH/Claude)
│       ├── commit.js             # conventional commit message from git diff
│       ├── review.js             # AI code review (streaming)
│       ├── doctor.js             # setup diagnostics (11 checks, --json)
│       ├── features.js           # feature-by-feature review (v1.2.5)
│       ├── usage.js              # token-usage report (v1.5.0)
│       ├── history.js            # command history (recording + stats)
│       ├── config.js             # settings management
│       ├── explain.js
│       ├── summarize.js
│       ├── todo.js               # local todos (add/edit/prio/done/undo/rm/clear, --json)
│       ├── translate.js
│       └── update.js             # manual update check
├── CHANGELOG.md
├── package.json
├── LICENSE
└── README.md
```

**Stats:** 45 files (all of `src/`), ~10,800 lines of source, 2 runtime deps (`chalk`, `commander`), plus a 70-check offline test suite (`test/`: 47 end-to-end + 19 unit).
