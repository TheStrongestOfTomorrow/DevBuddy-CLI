// Unified REPL: chat + agent modes in one session.
//
// Launched by `devbuddy` (no subcommand). User can toggle between modes:
//   /agent [--yolo]   → switch to agent mode (optional --yolo to skip confirms)
//   /chat             → switch back to chat mode
//   /provider <id>    → switch provider on-the-fly
//   /switch-provider  → pick or switch provider with model selection
//   /key <name>       → switch named API key
//   /compact          → compress chat context with AI summary & preserve files/state
//   /theme <name>     → switch UI theme live (dark | light | auto)   [v1.4.0]
//   /export [file]    → export the chat as Markdown                  [v1.4.0]
//   /new              → start a fresh chat without leaving the REPL  [v1.4.0]

import { createChat, getChat, saveChat, appendMessage, listChats, deleteChat, branchChat, exportChatAsMarkdown } from "../chat/store.js";
import { complete, completeStream, isOnboarded, isAuthenticated, getActiveProvider, getActiveModel, warnRateLimit, PROVIDERS, PROVIDER_IDS, getActiveProviderId, getProviderKey, fetchProviderModels, getAllProviders } from "../ai/providers.js";
import { getSessionUsage, getAggregateUsage } from "../ai/usage.js";
import { loadDevbuddyMd, findDevbuddyMd, systemPromptSuffix } from "../prompt.js";
import { loadConfig, saveConfig, setActiveProvider, setProviderModel, getNamedKeys, selectNamedKey } from "../store.js";
import { writeFileSync, existsSync } from "node:fs";
import { readlineWithSuggest, SLASH_COMMANDS as BASE_SLASH_COMMANDS } from "../ui/suggest.js";
import { runAgent } from "../agent/core.js";
import * as ui from "../ui.js";

export const SLASH_COMMANDS = [
  ...BASE_SLASH_COMMANDS,
  { cmd: "/agent",           desc: "switch to agent mode (optional: --yolo)" },
  { cmd: "/chat",            desc: "switch to chat mode" },
  { cmd: "/mode",            desc: "show current mode" },
  { cmd: "/provider",        desc: "switch AI provider (/provider <id>)" },
  { cmd: "/switch-provider", desc: "interactive provider & model switch" },
  { cmd: "/key",             desc: "switch active named API key (/key <name>)" },
  { cmd: "/compact",         desc: "compress context window with AI summary" },
  { cmd: "/theme",           desc: "switch UI theme (dark | light | auto)" },
  { cmd: "/export",          desc: "export chat as Markdown (/export [file])" },
  { cmd: "/new",             desc: "start a fresh chat (keeps the old one saved)" },
];

const SLASH_DESC = Object.fromEntries(SLASH_COMMANDS.map((c) => [c.cmd.slice(1), c.desc]));

// /help is grouped so the growing command list stays scannable.
const HELP_GROUPS = [
  ["session",           ["help", "mode", "theme", "new", "save", "clear", "exit", "quit"]],
  ["chat",              ["reset", "compact", "summary", "export", "branch", "title", "history", "cost", "context", "system"]],
  ["model & provider",  ["model", "provider", "switch-provider", "key", "agents", "thinking"]],
  ["agent",             ["agent", "chat"]],
];

function requireOnboarding() {
  if (!isOnboarded()) {
    ui.error("DevBuddy is not onboarded yet.\n  Run: devbuddy onboard");
    process.exit(1);
  }
  if (!isAuthenticated()) {
    const p = getActiveProvider();
    ui.error(`No API key set for ${p.name}. Re-run: devbuddy onboard --force`);
    process.exit(1);
  }
}

function requireAgentEnabled() {
  const cfg = loadConfig();
  if (!cfg.agentEnabled) {
    ui.warn(
      "Agent mode is currently OFF in config.\n" +
      "  Enable with: devbuddy agent toggle\n" +
      "  (or)         devbuddy config set agentEnabled true\n" +
      "  Proceeding anyway for this session."
    );
  }
}

function estimateTokens(messages) {
  const chars = messages.reduce((n, m) => n + (m.content?.length || 0), 0);
  return Math.ceil(chars / 4);
}

function renderWelcome(chat, { model, devbuddyMd, cfg, mode, yolo, thinking }) {
  ui.blank();
  const modeLabel = mode === "agent"
    ? ui.theme.warn("AGENT" + (yolo ? " (yolo)" : ""))
    : ui.theme.accent("chat");
  const lines = [
    `${ui.theme.key("chat")}   ${chat.title}`,
    `${ui.theme.key("id")}     ${ui.theme.muted(chat.id)}`,
    `${ui.theme.key("scope")}  ${chat.scope}${chat.scopePath ? ui.theme.muted(` (${chat.scopePath})`) : ""}`,
    `${ui.theme.key("model")}  ${model}`,
    `${ui.theme.key("prov")}   ${cfg.provider || "(none)"}${cfg.activeKeyName ? ui.theme.muted(` · key: ${cfg.activeKeyName}`) : ""}`,
    `${ui.theme.key("mode")}   ${modeLabel}${thinking ? ui.theme.accent(" + thinking") : ""}`,
  ];
  if (devbuddyMd) lines.push(`${ui.theme.key("ctx")}    ${ui.theme.muted(devbuddyMd.path)}`);
  lines.push("");
  lines.push(ui.theme.muted("type your message · Tab/→ accept suggestion · ↑/↓ history"));
  lines.push(ui.theme.muted("/agent ↔ /chat switch modes · /help all commands"));
  ui.box(lines, { title: `devbuddy v${ui.getVersion()}`, width: 68 });
  ui.blank();
}

function renderHelp(mode) {
  ui.blank();
  ui.heading("slash commands");
  for (const [group, cmds] of HELP_GROUPS) {
    ui.muted(`  ${group}`);
    for (const name of cmds) {
      const cmd = "/" + name;
      const active = (cmd === "/agent" && mode === "agent") || (cmd === "/chat" && mode === "chat");
      const mark = active ? ui.theme.ok("→") : " ";
      console.log(`    ${mark} ${ui.theme.value(ui.padDisplay(cmd, 18))} ${ui.theme.muted(SLASH_DESC[name] || "")}`);
    }
  }
  ui.blank();
  ui.muted(`current mode: ${mode}`);
  ui.blank();
}

function parseSlash(input) {
  if (!input.startsWith("/")) return null;
  const [cmd, ...rest] = input.slice(1).split(/\s+/);
  const argStr = input.slice(1 + cmd.length).trim();
  return { cmd: cmd.toLowerCase(), argStr, rest };
}

async function runAgentInline(task, { yolo, model, allow, cfg, chat, phone }) {
  ui.blank();
  ui.heading(`agent task`);
  ui.muted(`task: ${task}`);
  if (yolo) ui.muted(`mode: yolo (no confirms)`);
  if (phone) ui.warn(`⚠️ phone control active — agent can control your phone`);
  ui.blank();

  let result;
  try {
    result = await runAgent(task, {
      yolo: yolo || cfg.agentYolo,
      cfgMaxSteps: cfg.agentMaxSteps, // env DEVBUDDY_AGENT_MAX_STEPS wins over config
      model,
      allow: allow || [],
      phone: phone || false,
    });
  } catch (e) {
    result = { steps: 0, summary: `(agent failed: ${e.message})`, history: [] };
    ui.error(e?.message || String(e));
  }

  appendMessage(chat, "user", `[agent task] ${task}`);
  appendMessage(chat, "assistant", `[agent result, ${result.steps} steps]\n${result.summary || "(no summary)"}`);

  ui.blank();
  ui.ok(`agent done (${result.steps} steps).`);
  ui.blank();
  return result;
}

// Perform AI context compaction
async function performCompaction(chat, { modelOverride, cfg }) {
  if (chat.messages.length < 2) {
    ui.warn("Not enough conversation history to compact.");
    return;
  }

  ui.muted("Compacting conversation history using AI summary...");
  const rawConvo = chat.messages.map((m) => `${m.role.toUpperCase()}: ${m.content}`).join("\n\n");
  const compPrompt = "Summarize the key facts, tasks, decisions, code edits, and state of this developer conversation concise and structured." + systemPromptSuffix();

  try {
    const summary = await complete(rawConvo, {
      system: compPrompt,
      model: modelOverride,
      maxTokens: 500,
    });

    // Backup current full messages to an archive array in chat JSON.
    // v1.5.0: capped at 500 messages — it used to grow without bound and
    // bloat the chat file on every compaction.
    if (!chat.uncompressedHistory) chat.uncompressedHistory = [];
    chat.uncompressedHistory.push(...chat.messages);
    if (chat.uncompressedHistory.length > 500) {
      chat.uncompressedHistory = chat.uncompressedHistory.slice(-500);
    }

    // Rebuild working context with structured boundary marker
    const compactedMessage = {
      role: "assistant",
      content: `[COMPACTED CONTEXT SUMMARY]\n${summary}\n\n[Working session continued with lightweight summary]`
    };

    chat.messages = [compactedMessage];
    saveChat(chat);

    ui.ok("Context compacted successfully!");
    ui.muted(`  Summary tokens: ~${Math.ceil(summary.length / 4)}`);
    ui.muted("  Full uncompressed history archived to local chat record.");
  } catch (e) {
    ui.error(`Compaction failed: ${e.message}`);
  }
}

// --- Main unified REPL loop ---

export async function runUnifiedRepl({ chat: initialChat, opts = {} }) {
  let cfg = loadConfig();
  let mode = opts.mode || "chat";        // 'chat' | 'agent'
  let yolo = !!opts.yolo;
  let thinking = false;                   // thinking mode (step-by-step reasoning)
  let modelOverride = opts.model || initialChat.model || getActiveModel();
  let allow = opts.allow || [];
  const devbuddyMd = findDevbuddyMd();

  warnRateLimit();

  let chat = initialChat;
  renderWelcome(chat, { model: modelOverride, devbuddyMd, cfg, mode, yolo, thinking });

  if (chat.messages.length > 0) {
    ui.muted(`(resuming — ${chat.messages.length} messages)`);
    for (const m of chat.messages) {
      const label = m.role === "user" ? ui.theme.accent("you") : ui.theme.value("ai");
      console.log(`  ${label} ${ui.theme.muted("·")} ${m.content.slice(0, 200)}${m.content.length > 200 ? "…" : ""}`);
    }
    ui.blank();
  }

  const history = chat.messages.filter((m) => m.role === "user").map((m) => m.content);

  // eslint-disable-next-line no-constant-condition
  while (true) {
    const promptPrefix = mode === "agent"
      ? `${ui.theme.warn("[agent]")} ${ui.theme.accent("> ")}`
      : ui.theme.accent("> ");
    const input = await readlineWithSuggest(promptPrefix, history, { commands: SLASH_COMMANDS });
    if (input === null) {
      saveChat(chat);
      ui.ok("chat saved. bye.");
      return;
    }
    const trimmed = input.trim();
    if (trimmed === "") continue;

    if (trimmed.startsWith("/")) {
      const { cmd, argStr, rest } = parseSlash(trimmed);

      switch (cmd) {
        case "exit":
        case "quit":
          saveChat(chat);
          ui.ok("chat saved. bye.");
          return;

        case "help":
          renderHelp(mode);
          continue;

        case "clear":
          console.clear();
          renderWelcome(chat, { model: modelOverride, devbuddyMd, cfg, mode, yolo, thinking });
          continue;

        case "save":
          saveChat(chat);
          ui.ok(`saved (${chat.messages.length} messages).`);
          continue;

        case "new": {
          saveChat(chat);
          chat = createChat({ scope: chat.scope, cwd: chat.scopePath });
          history.length = 0;
          ui.ok(`new chat started: ${chat.id}`);
          renderWelcome(chat, { model: modelOverride, devbuddyMd, cfg, mode, yolo, thinking });
          continue;
        }

        case "reset":
          chat.messages = [];
          saveChat(chat);
          ui.ok("conversation history cleared (chat kept).");
          continue;

        case "compact":
          await performCompaction(chat, { modelOverride, cfg });
          continue;

        case "export": {
          saveChat(chat);
          const target = argStr || `devbuddy-chat-${chat.id}.md`;
          const res = exportChatAsMarkdown(chat.id, { cwd: chat.scopePath });
          if (!res) { ui.error("could not export chat."); continue; }
          try {
            writeFileSync(target, res.markdown, "utf8");
            ui.ok(`exported ${chat.messages.length} message(s) → ${target}`);
          } catch (e) {
            ui.error(`export failed: ${e.message}`);
          }
          continue;
        }

        case "theme": {
          const name = (rest[0] || "").toLowerCase();
          if (!name) {
            ui.muted(`theme: ${ui.getThemeName()} (rendering: ${ui.getResolvedTheme()})`);
            ui.muted("usage: /theme dark | light | auto");
            continue;
          }
          if (!["dark", "light", "auto"].includes(name)) {
            ui.error(`unknown theme '${name}'. valid: dark | light | auto`);
            continue;
          }
          cfg = loadConfig();
          cfg.theme = name;
          saveConfig(cfg);
          ui.applyTheme(name);
          ui.ok(`theme set to ${name} (rendering: ${ui.getResolvedTheme()}).`);
          continue;
        }

        case "provider":
        case "switch-provider": {
          const provId = rest[0];
          if (provId) {
            const p = PROVIDERS[provId];
            if (!p) {
              ui.error(`Unknown provider '${provId}'. Available: ${Object.keys(getAllProviders()).join(", ")}`);
              continue;
            }
            setActiveProvider(provId);
            cfg = loadConfig();
            // Restore the model saved for that provider, not just the default.
            modelOverride = cfg.providers?.[provId]?.model || p.defaultModel;
            chat.provider = provId;
            chat.model = modelOverride;
            saveChat(chat);
            ui.ok(`Switched to provider '${p.name}' (${provId}). Model: ${modelOverride}`);
            if (provId !== "ollama" && !getProviderKey(provId)) {
              ui.warn(`No API key set for ${p.name} — add one with: devbuddy auth set <key>`);
            }
          } else {
            ui.heading("Available Providers");
            // v1.5.0: custom providers are listed (and switchable) too —
            // the old list only showed built-ins.
            for (const id of Object.keys(getAllProviders())) {
              const p = PROVIDERS[id];
              const mark = id === getActiveProviderId() ? ui.theme.ok("→") : " ";
              const hasKey = id === "ollama" || Boolean(getProviderKey(id));
              const keyMark = hasKey ? ui.theme.ok("✓") : ui.theme.muted("·");
              const customTag = p.isCustom ? ui.theme.muted(" (custom)") : "";
              console.log(`  ${mark} ${keyMark} ${ui.theme.value(ui.padDisplay(id, 16))} ${p.name}${customTag}`);
            }
            ui.muted("Usage: /provider <id>  (e.g. /provider openai, /provider opencode_zen)");
          }
          continue;
        }

        case "key": {
          cfg = loadConfig();
          if (!argStr) {
            const keys = getNamedKeys();
            ui.heading("Named API Keys");
            for (const [kName, kObj] of Object.entries(keys)) {
              const mark = kName === cfg.activeKeyName ? ui.theme.ok("→") : " ";
              console.log(`  ${mark} ${ui.theme.value(ui.padDisplay(kName, 16))} [${kObj.provider || "any"}]`);
            }
            ui.muted("Usage: /key <name>  (or /key clear to unselect)");
            continue;
          }
          if (argStr === "clear") {
            selectNamedKey(null);
            cfg = loadConfig();
            ui.ok("Active named key cleared.");
          } else {
            try {
              selectNamedKey(argStr);
              cfg = loadConfig();
              ui.ok(`Active named key set to '${argStr}'.`);
              // selectNamedKey may also switch the provider — keep the
              // session's model + chat metadata in sync with it.
              const named = cfg.namedKeys?.[argStr];
              if (named?.provider && PROVIDERS[named.provider]) {
                modelOverride = cfg.providers?.[named.provider]?.model || PROVIDERS[named.provider].defaultModel;
                chat.provider = named.provider;
                chat.model = modelOverride;
                saveChat(chat);
                ui.muted(`  provider: ${named.provider} · model: ${modelOverride}`);
              }
            } catch (e) {
              ui.error(e.message);
            }
          }
          continue;
        }

        case "agent": {
          const parts = (argStr || "").split(/\s+/).filter(Boolean);
          const newArgs = { yolo, allow: [...allow] };
          for (let i = 0; i < parts.length; i++) {
            if (parts[i] === "--yolo" || parts[i] === "yolo") newArgs.yolo = true;
            else if (parts[i] === "--allow" && parts[i + 1]) { newArgs.allow.push(parts[++i]); }
            else if (parts[i] === "--safe") newArgs.yolo = false;
          }
          yolo = newArgs.yolo;
          allow = newArgs.allow;
          mode = "agent";
          requireAgentEnabled();
          ui.ok(`switched to AGENT mode${yolo ? ui.theme.warn(" (yolo — no confirms)") : ""}.`);
          if (allow.length > 0) {
            ui.muted(`extra allowed roots:`);
            for (const r of allow) ui.muted(`  - ${r}`);
          }
          ui.muted(`your messages will now run as agent tasks.`);
          ui.muted(`/chat to switch back. /help for all commands.`);
          ui.blank();
          continue;
        }

        case "chat":
          mode = "chat";
          ui.ok(`switched to CHAT mode.`);
          ui.muted(`your messages will now go to the AI as conversation turns.`);
          ui.muted(`/agent to switch back. /help for all commands.`);
          ui.blank();
          continue;

        case "mode":
          ui.kv("mode", `${mode}${mode === "agent" && yolo ? " (yolo)" : ""}${thinking ? " + thinking" : ""}`);
          ui.kv("provider", `${getActiveProviderId()}${cfg.activeKeyName ? ` · key: ${cfg.activeKeyName}` : ""}`);
          ui.kv("model", modelOverride);
          ui.kv("theme", `${ui.getThemeName()} (rendering: ${ui.getResolvedTheme()})`);
          continue;

        case "thinking":
          thinking = !thinking;
          if (thinking) {
            ui.ok("thinking mode ON — AI will reason step-by-step before answering.");
            ui.muted("  (toggle off with /thinking again)");
          } else {
            ui.ok("thinking mode OFF — direct answers.");
          }
          continue;

        case "summary": {
          if (chat.messages.length === 0) { ui.warn("chat is empty."); continue; }
          ui.muted("asking AI for a summary…");
          const convo = chat.messages.map((m) => `${m.role}: ${m.content}`).join("\n\n");
          const sys = "Summarize the following conversation in one paragraph. Be concise." + systemPromptSuffix();
          try {
            const sum = await complete(convo, { system: sys, model: modelOverride, maxTokens: 300 });
            ui.blank();
            ui.body(sum);
            ui.blank();
          } catch (e) { ui.error(e.message); }
          continue;
        }

        case "model": {
          let manual = false;
          let targetModel = argStr;
          if (argStr.startsWith("--manual")) {
            manual = true;
            targetModel = argStr.replace("--manual", "").trim();
          }
          if (!targetModel) {
            ui.muted(`current model: ${modelOverride}`);
            ui.muted("  (pass model ID or use `--manual <id>`)");
            continue;
          }
          modelOverride = targetModel;
          chat.model = targetModel;
          saveChat(chat);
          // v1.5.0 fix: /model used to persist only to the chat record, so
          // `ask` and the next REPL session silently reverted. Persist to
          // the provider config as well (same as `devbuddy auth model`).
          setProviderModel(getActiveProviderId(), targetModel);
          cfg = loadConfig();
          ui.ok(`model switched to: ${targetModel}${manual ? " (manual override)" : ""}`);
          ui.muted("  saved for this provider (ask + future sessions use it too)");
          continue;
        }

        case "system":
          if (!argStr || argStr === "clear") {
            opts.system = null;
            ui.ok("system prompt cleared (will use defaults).");
          } else {
            opts.system = argStr;
            ui.ok("system prompt set for subsequent turns.");
          }
          continue;

        case "branch": {
          const b = branchChat(chat.id, { cwd: chat.scopePath });
          if (!b) { ui.error("could not branch."); continue; }
          ui.ok(`branched → new chat id: ${b.id}`);
          ui.muted("run `devbuddy chat --chat " + b.id + "` to switch to it.");
          continue;
        }

        case "title":
          if (!argStr) { ui.muted(`current title: ${chat.title}`); continue; }
          chat.title = argStr;
          saveChat(chat);
          ui.ok(`renamed to: ${argStr}`);
          continue;

        case "history": {
          const tokens = estimateTokens(chat.messages);
          ui.muted(`messages: ${chat.messages.length}  |  est. tokens: ~${tokens}  |  mode: ${mode}`);
          continue;
        }

        case "cost": {
          // v1.5.0: measured token usage from provider responses, not just
          // chars/4 guesses. Estimates are labeled as estimates.
          const ctxTokens = estimateTokens(chat.messages);
          const s = getSessionUsage();
          const agg = getAggregateUsage();
          ui.muted(`context: ~${ctxTokens} tokens (est) across ${chat.messages.length} messages  |  mode: ${mode}`);
          if (s.requests > 0) {
            ui.muted(`session: ${s.requests} request(s) · ${s.inputTokens} in / ${s.outputTokens} out${s.estimatedRequests ? ` · ${s.estimatedRequests} estimated` : " · all measured"}`);
          } else {
            ui.muted("session: no API calls yet");
          }
          if (agg.total.requests > 0) {
            ui.muted(`lifetime: ${agg.total.requests} request(s) · ${agg.total.inputTokens} in / ${agg.total.outputTokens} out`);
          }
          ui.muted("per-model breakdown: `devbuddy usage` (prices vary by provider — tokens are exact, dollars aren't)");
          continue;
        }

        case "context": {
          const f = findDevbuddyMd();
          if (f) ui.muted(`using: ${f.path} (${f.source})`);
          else ui.muted("no DEVBUDDY.md found in CWD or ~/.devbuddy/.");
          continue;
        }

        case "agents": {
          ui.heading("available sub-agent models");
          const activeId = getActiveProviderId();
          for (const id of Object.keys(getAllProviders())) {
            const p = PROVIDERS[id];
            const hasKey = id === "ollama" || Boolean(getProviderKey(id));
            const mark = id === activeId ? ui.theme.ok("→") : " ";
            const key = hasKey ? ui.theme.ok("✓") : ui.theme.muted("·");
            const tag = p.free ? ui.theme.ok("(free)") : ui.theme.muted("(paid)");
            console.log(`  ${mark} ${key} ${ui.padDisplay(id, 12)} ${tag} ${p.name}`);
            ui.muted(`        models: ${(p.models || [p.defaultModel]).slice(0, 3).join(", ")}${(p.models || []).length > 3 ? "…" : ""}`);
          }
          ui.blank();
          continue;
        }

        default:
          ui.warn(`unknown command: /${cmd}. type /help.`);
          continue;
      }
    }

    if (mode === "agent") {
      await runAgentInline(trimmed, { yolo, model: modelOverride, allow, cfg, chat, phone: opts.phone });
      history.push(trimmed);
      continue;
    }

    appendMessage(chat, "user", trimmed);
    history.push(trimmed);

    const baseSystem = opts.system ||
      `You are a helpful, concise developer assistant. Answer in ${cfg.language}. ` +
      `Use code blocks when useful.` +
      (thinking ? ` Think step-by-step before answering. Show your reasoning, then give the final answer.` : "") +
      systemPromptSuffix();

    const convo = chat.messages.slice(-20).map((m) => ({
      role: m.role,
      content: m.content,
    }));

    // v1.4.0 fix: the spinner used to keep painting over the streamed reply
    // (and its final clear erased the last line). Now it stops the instant
    // the first token arrives, then the reply streams untouched.
    const spinner = new ui.Spinner("thinking");
    spinner.start();
    let streaming = false;
    const beginOutput = () => {
      if (streaming) return;
      streaming = true;
      spinner.stop();
      process.stdout.write(`  ${ui.theme.value("ai")} ${ui.theme.muted("·")} `);
    };

    try {
      const reply = await completeStream(null, {
        messages: [
          { role: "system", content: baseSystem },
          ...convo,
        ],
        model: modelOverride,
        maxTokens: 1024,
        onToken: (chunk) => {
          beginOutput();
          process.stdout.write(chunk);
        },
      });
      spinner.stop();
      if (!streaming) {
        beginOutput();
        process.stdout.write(ui.theme.muted("(empty response)"));
      }
      ui.blank(); ui.blank();

      appendMessage(chat, "assistant", reply);

      // v1.5.0: auto-compaction. The loop only ever sent the last 20
      // messages, silently dropping older context with no summary. Now a
      // long conversation is compacted into a summary automatically at
      // the configured threshold (config: autoCompact / autoCompactAt).
      const compactAt = Number(cfg.autoCompactAt) > 1 ? Number(cfg.autoCompactAt) : 30;
      if (cfg.autoCompact !== false && chat.messages.length >= compactAt) {
        ui.muted(`auto-compacting: ${chat.messages.length} messages ≥ threshold ${compactAt} (config: autoCompactAt)`);
        await performCompaction(chat, { modelOverride, cfg });
      }
    } catch (e) {
      spinner.stop();
      if (streaming) ui.blank();
      ui.error(e?.message || String(e));
      chat.messages.pop();
      saveChat(chat);
    }
  }
}

export async function launchUnified(opts = {}) {
  requireOnboarding();

  if (opts.phone) {
    const phoneCfg = loadConfig();
    if (!phoneCfg.phoneControlEnabled || !phoneCfg.phoneControlTrusted) {
      ui.error(
        "Phone control is not enabled.\n" +
        "  Enable it first (requires Ollama + type-to-confirm trust):\n" +
        "  devbuddy phone enable\n\n" +
        "  Phone control lets the AI control your Android phone, so it stays OFF\n" +
        "  until you explicitly enable and trust it. Status: devbuddy phone status"
      );
      process.exit(1);
    }
  }

  let chat;
  if (opts.continue) {
    const list = listChats({ scope: opts.project ? "project" : "all" });
    if (list.length === 0) {
      chat = createChat({ scope: opts.project ? "project" : "global" });
    } else {
      chat = getChat(list[0].id) || createChat({ scope: opts.project ? "project" : "global" });
    }
  } else if (opts.chat) {
    chat = getChat(opts.chat);
    if (!chat) {
      ui.error(`chat not found: ${opts.chat}`);
      ui.muted("list chats with: devbuddy chat list");
      process.exit(1);
    }
  } else {
    chat = createChat({ scope: opts.project ? "project" : "global" });
  }

  if (opts.agent) {
    opts.mode = "agent";
  }

  await runUnifiedRepl({ chat, opts });
}
