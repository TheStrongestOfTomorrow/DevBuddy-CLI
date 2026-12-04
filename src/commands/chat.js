// `devbuddy chat` — interactive multi-message chat with persistence.
//
// Subcommands:
//   devbuddy chat                          # start new global chat (unified REPL)
//   devbuddy chat --project                # start new project-scoped chat
//   devbuddy chat --continue               # resume most recent chat
//   devbuddy chat --chat <id>              # resume a specific chat
//   devbuddy chat list [--scope all|global|project]
//   devbuddy chat show <id>
//   devbuddy chat branch <id>
//   devbuddy chat export <id> [-o out.md]
//   devbuddy chat rm <id>
//
// The interactive session itself is the unified REPL (src/commands/repl.js)
// — same as running `devbuddy` with no subcommand. All slash commands
// (/help, /theme, /export, /new, /agent, …) are documented there.
//
// v1.4.0: removed the legacy pre-v0.5.1 chat REPL that lived in this file.
// It was dead code (the default action delegates to launchUnified) and its
// banner/help had drifted out of sync with the real REPL.

import { getChat, listChats, deleteChat, branchChat, exportChatAsMarkdown } from "../chat/store.js";
import { writeFileSync } from "node:fs";
import * as ui from "../ui.js";

// --- Command registration ---

export function register(program) {
  const chat = program.command("chat").description("Multi-message chat with AI. Saved to disk. (Alias: just run `devbuddy`.)");

  // Default: start a new chat (or resume with flags) via the unified REPL
  chat
    .option("--project", "Scope the chat to the current directory (saved to ./.devbuddy/chats/).")
    .option("-c, --continue", "Resume the most recent chat.")
    .option("--chat <id>", "Resume a specific chat by ID.")
    .option("-m, --model <name>", "Override the model for this chat.")
    .option("-s, --system <prompt>", "Set a system prompt for this chat.")
    .option("--agent", "Start directly in agent mode.")
    .option("--yolo", "Skip agent confirmations (DANGEROUS).")
    .option("--allow <dir>", "Grant access to an additional directory (agent mode). Repeatable.", (v, acc) => { (acc || []).push(v); return acc; }, [])
    .action(async (opts, cmd) => {
      // Delegate to the unified REPL (same as `devbuddy` with no subcommand).
      // Recheck fix (v1.2.5): flags that ALSO exist on the root program
      // (--project, -c, --chat, --agent, --yolo, --allow) are parsed by
      // commander as program-level global options, so they never reach this
      // action's opts. Merge them in from the ancestor chain.
      let globalOpts = {};
      let c = cmd && cmd.parent;
      while (c) {
        globalOpts = { ...globalOpts, ...c.opts() };
        c = c.parent;
      }
      const merged = { ...globalOpts, ...opts };
      // --allow has a default [] on this command, which would clobber a real
      // program-level value — keep the non-empty one.
      if (Array.isArray(opts.allow) && opts.allow.length === 0 && globalOpts.allow && globalOpts.allow.length > 0) {
        merged.allow = globalOpts.allow;
      }
      const { launchUnified } = await import("./repl.js");
      await launchUnified(merged);
    });

  chat
    .command("list")
    .description("List saved chats.")
    .option("--scope <scope>", "all | global | project", "all")
    .action((opts) => {
      const list = listChats({ scope: opts.scope });
      if (list.length === 0) {
        ui.muted("(no saved chats)");
        ui.muted("  start one with: devbuddy chat");
        return;
      }
      ui.title("saved chats");
      ui.blank();
      for (const c of list) {
        const scope = c.scope === "project" ? ui.theme.warn("[proj]") : ui.theme.muted("[globe]");
        const date = new Date(c.updatedAt).toLocaleString();
        const preview = c.preview ? c.preview.replace(/\n/g, " ").slice(0, 60) : "(empty)";
        console.log(`  ${scope} ${ui.theme.value(c.id)} ${ui.theme.muted("·")} ${c.title}`);
        console.log(`       ${ui.theme.muted(date + "  ·  " + c.messageCount + " msgs  ·  " + preview)}`);
      }
      ui.blank();
      ui.muted("resume: devbuddy chat --chat <id>    |    show: devbuddy chat show <id>");
    });

  chat
    .command("show <id>")
    .description("Show the full message history of a chat.")
    .action((id) => {
      const c = getChat(id);
      if (!c) { ui.error(`chat not found: ${id}`); process.exit(1); }
      ui.title(c.title);
      ui.muted(`id: ${c.id}  |  scope: ${c.scope}  |  model: ${c.model}  |  msgs: ${c.messages.length}`);
      ui.blank();
      for (const m of c.messages) {
        const label = m.role === "user" ? ui.theme.accent("you") : ui.theme.value("ai");
        console.log(`  ${label} ${ui.theme.muted("·")} ${m.ts || ""}`);
        console.log(`    ${m.content}`);
        ui.blank();
      }
    });

  chat
    .command("branch <id>")
    .description("Create a copy of a chat to explore a different direction.")
    .action((id) => {
      const b = branchChat(id);
      if (!b) { ui.error(`chat not found: ${id}`); process.exit(1); }
      ui.ok(`branched → ${b.id}`);
      ui.muted(`resume with: devbuddy chat --chat ${b.id}`);
    });

  chat
    .command("export <id>")
    .description("Export a chat as Markdown.")
    .option("-o, --output <file>", "Write to a file (default: stdout).")
    .action((id, opts) => {
      const result = exportChatAsMarkdown(id);
      if (!result) { ui.error(`chat not found: ${id}`); process.exit(1); }
      if (opts.output) {
        writeFileSync(opts.output, result.markdown);
        ui.ok(`exported to: ${opts.output}`);
      } else {
        console.log(result.markdown);
      }
    });

  chat
    .command("rm <id>")
    .description("Delete a chat.")
    .action((id) => {
      const ok = deleteChat(id);
      if (!ok) { ui.error(`chat not found: ${id}`); process.exit(1); }
      ui.ok(`deleted: ${id}`);
    });
}
