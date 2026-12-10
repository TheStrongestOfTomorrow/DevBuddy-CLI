// `devbuddy todo` — local todo management with priorities.
// v1.4.0: `edit` + `prio` subcommands, `list --json`, and invalid priorities
// are rejected instead of silently downgraded to medium.

import { loadTodos, saveTodos } from "../store.js";
import * as ui from "../ui.js";

const PRIORITIES = ["high", "medium", "low"];

function findTodo(todos, id) {
  const num = parseInt(id, 10);
  return todos.find((x) => x.id === num) || null;
}

function requirePriority(level) {
  if (!PRIORITIES.includes(level)) {
    ui.error(`invalid priority '${level}'. valid: ${PRIORITIES.join(" | ")}`);
    process.exit(1);
  }
  return level;
}

const PRIORITY_LABEL = {
  high:   { label: "high",   color: (s) => ui.theme.err(s) },
  medium: { label: "medium", color: (s) => ui.theme.warn(s) },
  low:    { label: "low",    color: (s) => ui.theme.muted(s) },
};

function nextId(todos) {
  return todos.reduce((m, t) => Math.max(m, t.id), 0) + 1;
}

// Created-at → "2d ago" / "today". Missing or invalid timestamps must not
// render as "NaNd ago" (v1.2.5 fix) — they get no age suffix instead.
function ageLabel(t, now) {
  if (!t.createdAt) return "";
  const ts = new Date(t.createdAt).getTime();
  if (Number.isNaN(ts)) return "";
  const age = Math.floor((now - ts) / 86400000);
  return age <= 0 ? "today" : `${age}d ago`;
}

// Sort key for created-at (missing/invalid sorts as oldest).
function createdAtMs(t) {
  const ts = new Date(t.createdAt).getTime();
  return Number.isNaN(ts) ? 0 : ts;
}

function renderTodos(todos) {
  if (todos.length === 0) {
    ui.muted("  (no todos) — add one with `devbuddy todo add <text>`");
    return;
  }
  const now = Date.now();
  for (const t of todos) {
    const status = t.done
      ? ui.theme.ok("✓")
      : ui.theme.muted("•");
    const prio = (PRIORITY_LABEL[t.priority] || PRIORITY_LABEL.medium).color(
      t.priority || "medium"
    );
    const ageStr = ageLabel(t, now);
    const agePart = ageStr ? ` ${ui.theme.muted("· " + ageStr)}` : "";
    const text = t.done ? ui.theme.muted(t.text) : t.text;
    console.log(
      `  ${status} ${ui.theme.muted("#" + t.id)} ${prio} ${text}${agePart}`
    );
  }
}

function filterAndSort(todos) {
  return [...todos]
    .sort((a, b) => {
      // Open before done
      if (a.done !== b.done) return a.done ? 1 : -1;
      // Higher priority first
      const order = { high: 0, medium: 1, low: 2 };
      const pa = order[a.priority] ?? 1;
      const pb = order[b.priority] ?? 1;
      if (pa !== pb) return pa - pb;
      // Older first
      return createdAtMs(a) - createdAtMs(b);
    });
}

export function register(program) {
  const todo = program.command("todo").description("Manage quick todos.");

  todo
    .command("add <text...>")
    .description("Add a new todo.")
    .option("-p, --priority <level>", "high | medium | low", "medium")
    .action((parts, opts) => {
      const text = parts.join(" ").trim();
      if (!text) { ui.error("todo text is required"); process.exit(1); }
      const todos = loadTodos();
      const t = {
        id: nextId(todos),
        text,
        priority: requirePriority(opts.priority),
        done: false,
        createdAt: new Date().toISOString(),
      };
      todos.push(t);
      saveTodos(todos);
      ui.ok(`added #${t.id}: ${t.text}`);
    });

  todo
    .command("list")
    .description("List todos (default).")
    .option("--all", "Show completed todos too (default).")
    .option("--open", "Only show open todos.")
    .option("--done", "Only show completed todos.")
    .option("--json", "Output the todo list as JSON (scripts / pipes).")
    .action((opts) => {
      let todos = loadTodos();
      if (opts.open) todos = todos.filter((t) => !t.done);
      else if (opts.done) todos = todos.filter((t) => t.done);
      const sorted = filterAndSort(todos);
      if (opts.json) {
        ui.printJson(sorted);
        return;
      }
      renderTodos(sorted);
    });

  todo
    .command("edit <id> <text...>")
    .description("Rewrite a todo's text.")
    .action((id, parts) => {
      const text = parts.join(" ").trim();
      if (!text) { ui.error("todo text is required"); process.exit(1); }
      const todos = loadTodos();
      const t = findTodo(todos, id);
      if (!t) { ui.error(`no todo #${id}`); process.exit(1); }
      const before = t.text;
      t.text = text;
      t.updatedAt = new Date().toISOString();
      saveTodos(todos);
      ui.ok(`edited #${t.id}: ${before} → ${t.text}`);
    });

  todo
    .command("prio <id> <level>")
    .description("Change a todo's priority (high | medium | low).")
    .action((id, level) => {
      requirePriority(level);
      const todos = loadTodos();
      const t = findTodo(todos, id);
      if (!t) { ui.error(`no todo #${id}`); process.exit(1); }
      t.priority = level;
      t.updatedAt = new Date().toISOString();
      saveTodos(todos);
      ui.ok(`priority of #${t.id} set to ${level}: ${t.text}`);
    });

  todo
    .command("done <id>")
    .description("Mark a todo as done.")
    .action((id) => {
      const num = parseInt(id, 10);
      const todos = loadTodos();
      const t = todos.find((x) => x.id === num);
      if (!t) { ui.error(`no todo #${id}`); process.exit(1); }
      t.done = true;
      t.completedAt = new Date().toISOString();
      saveTodos(todos);
      ui.ok(`done #${t.id}: ${t.text}`);
    });

  todo
    .command("undo <id>")
    .description("Reopen a completed todo.")
    .action((id) => {
      const num = parseInt(id, 10);
      const todos = loadTodos();
      const t = todos.find((x) => x.id === num);
      if (!t) { ui.error(`no todo #${id}`); process.exit(1); }
      t.done = false;
      delete t.completedAt;
      saveTodos(todos);
      ui.ok(`reopened #${t.id}: ${t.text}`);
    });

  todo
    .command("rm <id>")
    .description("Remove a todo.")
    .action((id) => {
      const num = parseInt(id, 10);
      const todos = loadTodos();
      const i = todos.findIndex((x) => x.id === num);
      if (i === -1) { ui.error(`no todo #${id}`); process.exit(1); }
      const [removed] = todos.splice(i, 1);
      saveTodos(todos);
      ui.ok(`removed #${removed.id}: ${removed.text}`);
    });

  todo
    .command("clear")
    .description("Remove all completed todos.")
    .action(() => {
      const todos = loadTodos();
      const before = todos.length;
      const kept = todos.filter((t) => !t.done);
      saveTodos(kept);
      ui.ok(`cleared ${before - kept.length} completed todo(s).`);
    });

  todo
    .command("export [file]")
    .description("Export todos as Markdown or JSON (with --json).")
    .option("--json", "Output JSON instead of Markdown.")
    .action((file, opts) => {
      const todos = loadTodos();
      if (opts.json) {
        const out = JSON.stringify(todos, null, 2);
        if (file) { import("node:fs").then(({ writeFileSync }) => writeFileSync(file, out)); ui.ok(`exported ${todos.length} todos to ${file}`); }
        else console.log(out);
        return;
      }
      let md = `# Todos (${new Date().toISOString().slice(0,10)})\n\n`;
      for (const t of filterAndSort(todos)) {
        md += `- [${t.done ? "x" : " "}] **${t.priority||"medium"}** #${t.id}: ${t.text}${t.done ? " (done)" : ""}\n`;
      }
      if (file) { import("node:fs").then(({ writeFileSync }) => writeFileSync(file, md)); ui.ok(`exported ${todos.length} todos to ${file}`); }
      else console.log(md);
    });

  // Default action when no subcommand: list
  todo.action(() => {
    renderTodos(filterAndSort(loadTodos()));
  });
}
