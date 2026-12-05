// Inline fuzzy auto-suggest input line reader.
//
// Inspired by fish shell's autosuggest + Gemini CLI's command palette.
// As the user types, we show a dim suggestion above/beside the prompt.
// Press Tab or Right-Arrow to accept.
//
// Suggestions come from:
//   1. Slash commands (when input starts with /) — the caller can pass the
//      full REPL command list so /agent, /provider, /compact… suggest too.
//   2. Filenames (when input looks like a path)
//   3. Chat history (most-recent-first prefix match)
//
// v1.4.0:
//   - ↑/↓ walk the input history (fish-style), preserving the current draft.
//   - Ctrl-C clears the current line; on an empty line it exits gracefully
//     (resolves null so the REPL can save the chat first — it used to
//     process.exit() mid-read and lose the session).
//   - Ctrl-D on an empty line exits gracefully the same way.
//   - Piped (non-TTY) input resolves on EOF instead of hanging when the
//     last line has no trailing newline.

import { readdirSync, existsSync } from "node:fs";
import { dirname, resolve, basename } from "node:path";

// --- Suggestion sources ---

export const SLASH_COMMANDS = [
  { cmd: "/help",     desc: "show available commands" },
  { cmd: "/exit",     desc: "save and exit" },
  { cmd: "/quit",     desc: "save and exit" },
  { cmd: "/clear",    desc: "clear screen" },
  { cmd: "/save",     desc: "force-save current chat" },
  { cmd: "/summary",  desc: "AI summarizes the chat so far" },
  { cmd: "/model",    desc: "switch model for subsequent turns" },
  { cmd: "/system",   desc: "set/override system prompt" },
  { cmd: "/branch",   desc: "branch the chat at current point" },
  { cmd: "/title",    desc: "rename the chat" },
  { cmd: "/history",  desc: "message count + tokens estimate" },
  { cmd: "/context",  desc: "show DEVBUDDY.md path" },
  { cmd: "/reset",    desc: "clear conversation history (keeps chat)" },
  { cmd: "/agents",   desc: "list available sub-agent models" },
  { cmd: "/cost",     desc: "token usage — measured per request (v1.5.0)" },
  { cmd: "/thinking", desc: "toggle thinking mode (step-by-step reasoning)" },
  { cmd: "/mode",     desc: "show current mode" },
];

function fileCompletions(partial) {
  if (!partial.includes("/")) {
    try {
      const entries = readdirSync(process.cwd(), { withFileTypes: true });
      const matches = entries
        .filter((e) => e.name.startsWith(partial))
        .slice(0, 8)
        .map((e) => e.isDirectory() ? e.name + "/" : e.name);
      if (matches.length === 1) return matches[0];
      if (matches.length > 1) return _commonPrefix(matches).slice(partial.length);
    } catch {}
    return null;
  }
  try {
    const dir = dirname(partial);
    const filePart = basename(partial);
    const fullDir = resolve(process.cwd(), dir);
    if (!existsSync(fullDir)) return null;
    const entries = readdirSync(fullDir, { withFileTypes: true });
    const matches = entries
      .filter((e) => e.name.startsWith(filePart))
      .slice(0, 8)
      .map((e) => (dir === "." ? "" : dir + "/") + (e.isDirectory() ? e.name + "/" : e.name));
    if (matches.length === 1) return matches[0].slice(partial.length);
    if (matches.length > 1) {
      const cp = _commonPrefix(matches);
      if (cp.length > partial.length) return cp.slice(partial.length);
    }
  } catch {}
  return null;
}

function _commonPrefix(strings) {
  if (strings.length === 0) return "";
  let prefix = strings[0];
  for (const s of strings) {
    while (!s.startsWith(prefix)) {
      prefix = prefix.slice(0, -1);
      if (!prefix) return "";
    }
  }
  return prefix;
}

function slashCompletion(partial, commands = SLASH_COMMANDS) {
  const matches = commands.filter((c) => c.cmd.startsWith(partial));
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0].cmd.slice(partial.length);
  const cps = matches.map((m) => m.cmd);
  const cp = _commonPrefix(cps);
  if (cp.length > partial.length) return cp.slice(partial.length);
  return null;
}

function historyCompletion(partial, history) {
  if (!partial || !history || history.length === 0) return null;
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (typeof h === "string" && h.startsWith(partial) && h.length > partial.length) {
      return h.slice(partial.length);
    }
  }
  return null;
}

export function suggestFor(input, history = [], commands = SLASH_COMMANDS) {
  if (!input) return null;
  if (input.startsWith("/")) return slashCompletion(input, commands);
  if (/^\.?\.\//.test(input) || input.includes("/")) {
    const fc = fileCompletions(input);
    if (fc) return fc;
  }
  if (/^[\w.-]+$/.test(input)) {
    try {
      const entries = readdirSync(process.cwd(), { withFileTypes: true });
      const match = entries.find((e) => e.name.startsWith(input) && e.name !== input);
      if (match) {
        return match.name.slice(input.length) + (match.isDirectory() ? "/" : " ");
      }
    } catch {}
  }
  const hc = historyCompletion(input, history);
  if (hc) return hc;
  return null;
}

// --- Key-aware readline with inline suggestion display ---

// Shared line buffer for piped (non-TTY) input. Chunks can contain several
// lines at once; extra lines queue up for the next read instead of being
// dropped, and EOF resolves the pending read with null (no hang).
const _lineQueue = [];
let _pendingBuf = "";
let _stdinEnded = false;
let _stdinAttached = false;
let _currentResolve = null;

function _deliver(line) {
  if (_currentResolve) {
    const r = _currentResolve;
    _currentResolve = null;
    r(line);
  } else if (line !== null) {
    _lineQueue.push(line);
  }
}

function _attachStdin() {
  if (_stdinAttached) return;
  _stdinAttached = true;
  process.stdin.on("data", (chunk) => {
    _pendingBuf += chunk.toString();
    let nl;
    while ((nl = _pendingBuf.indexOf("\n")) !== -1) {
      const line = _pendingBuf.slice(0, nl).replace(/\r$/, "");
      _pendingBuf = _pendingBuf.slice(nl + 1);
      _deliver(line);
    }
  });
  process.stdin.on("end", () => {
    _stdinEnded = true;
    if (_pendingBuf.length > 0) {
      const line = _pendingBuf.replace(/\r$/, "");
      _pendingBuf = "";
      _deliver(line);
    }
    _deliver(null);
    process.stdin.pause();
  });
  process.stdin.resume();
}

export function readlineWithSuggest(promptText, history = [], { commands = SLASH_COMMANDS } = {}) {
  return new Promise((resolve) => {
    const isTTY = process.stdin.isTTY && process.stdout.isTTY && !process.env.NO_COLOR;

    // Non-TTY (piped) fallback: line-based read from the shared buffer.
    if (!isTTY) {
      process.stdout.write(promptText);
      _attachStdin();
      if (_lineQueue.length > 0) { resolve(_lineQueue.shift()); return; }
      if (_stdinEnded) { resolve(null); return; }
      _currentResolve = resolve;
      return;
    }

    // TTY path: raw mode with inline suggestions.
    try { process.stdin.setRawMode(true); } catch {}
    process.stdout.write(promptText);

    let buf = "";
    let suggestion = "";
    // History navigation state (↑/↓). -1 = editing the live draft.
    let histIdx = -1;
    let draft = "";

    function render() {
      process.stdout.write("\r\x1b[K");
      process.stdout.write(promptText);
      process.stdout.write(buf);
      if (suggestion) {
        process.stdout.write("\x1b[2m" + suggestion + "\x1b[22m");
        process.stdout.write("\x1b[" + suggestion.length + "D");
      }
    }

    function recomputeSuggestion() {
      suggestion = suggestFor(buf, history, commands) || "";
    }

    function acceptSuggestion() {
      if (suggestion) {
        buf += suggestion;
        suggestion = "";
        render();
      }
    }

    function finish(result) {
      try { process.stdin.setRawMode(false); } catch {}
      process.stdin.removeListener("data", onData);
      process.stdin.pause();
      process.stdout.write("\n");
      resolve(result);
    }

    // Walk history: dir = -1 (↑, older) or +1 (↓, newer).
    function navigateHistory(dir) {
      if (!history || history.length === 0) return;
      if (histIdx === -1) {
        if (dir !== -1) return; // ↓ on the live draft does nothing
        draft = buf;
        histIdx = history.length - 1;
      } else {
        histIdx += dir;
      }
      if (histIdx >= history.length) {
        histIdx = -1;
        buf = draft;
      } else if (histIdx < 0) {
        histIdx = 0;
        buf = String(history[0] ?? "");
      } else {
        buf = String(history[histIdx] ?? "");
      }
      suggestion = "";
      render();
    }

    function onData(chunk) {
      const data = chunk.toString();
      if (data === "\r" || data === "\n") { finish(buf); return; }
      if (data === "\u0003") {
        // Ctrl-C: clear the line first (fish/bash behavior). On an empty
        // line, exit gracefully — the REPL saves the chat before leaving.
        if (buf.length > 0) {
          buf = "";
          suggestion = "";
          histIdx = -1;
          draft = "";
          render();
          return;
        }
        finish(null);
        return;
      }
      if (data === "\u0004") {
        if (buf === "") { finish(null); return; }
        return;
      }
      if (data === "\t" || data === "\x1b[C") { acceptSuggestion(); return; }
      if (data === "\x1b[D") return;
      if (data === "\x1b[A") { navigateHistory(-1); return; }
      if (data === "\x1b[B") { navigateHistory(1); return; }
      if (data === "\u007f" || data === "\b") {
        if (buf.length > 0) {
          buf = buf.slice(0, -1);
          histIdx = -1;
          recomputeSuggestion();
          render();
        }
        return;
      }
      if (data === "\u0015") { buf = ""; suggestion = ""; histIdx = -1; render(); return; }
      if (data === "\u000c") { process.stdout.write("\x1b[2J\x1b[H"); render(); return; }
      if (data.startsWith("\x1b")) return;
      if (data.length === 1 && data >= " " && data <= "~") {
        buf += data;
        histIdx = -1;
        recomputeSuggestion();
        render();
        return;
      }
      if (!data.startsWith("\x1b") && /^[\x20-\x7e\u00a0-\uffff]+$/.test(data)) {
        buf += data;
        histIdx = -1;
        recomputeSuggestion();
        render();
      }
    }

    process.stdin.resume();
    process.stdin.on("data", onData);
  });
}
