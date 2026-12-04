// Modern, refined UI helpers — sleek CLI styling, subtle accents, clear hierarchy.
// Inspired by ripgrep, bat, and modern developer CLIs.
//
// v1.4.0: themes are actually applied now (dark | light | auto), boxes are
// width-aware (ANSI-safe padding/truncation), and the spinner shows elapsed
// time + can be stopped cleanly the moment streaming output begins.

import chalk from "chalk";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const APP_DIR = join(homedir(), ".devbuddy");
export const CONFIG_FILE = join(APP_DIR, "config.json");
export const TODOS_FILE = join(APP_DIR, "todos.json");

// --- Theme palettes ---------------------------------------------------------
// `theme` is a live object — applyTheme() swaps its members in place so every
// module that already imported `ui.theme` picks the new palette up instantly.

const PALETTES = {
  dark: {
    title: chalk.bold.cyan,
    heading: chalk.bold.white,
    muted: chalk.dim.gray,
    ok: chalk.green,
    warn: chalk.yellow,
    err: chalk.red,
    accent: chalk.cyan,
    badge: chalk.bgCyan.black.bold,
    key: chalk.dim.cyan,
    value: chalk.white,
    bullet: chalk.cyan("•"),
    arrow: chalk.dim("→"),
    border: chalk.dim.cyan,
  },
  light: {
    // Darker, saturated variants that stay readable on light backgrounds.
    title: chalk.bold.hex("#0e7490"),
    heading: chalk.bold.hex("#111827"),
    muted: chalk.hex("#6b7280"),
    ok: chalk.hex("#15803d"),
    warn: chalk.hex("#b45309"),
    err: chalk.hex("#b91c1c"),
    accent: chalk.hex("#0369a1"),
    badge: chalk.bgHex("#0e7490").white.bold,
    key: chalk.hex("#0e7490"),
    value: chalk.hex("#1f2937"),
    bullet: chalk.hex("#0e7490")("•"),
    arrow: chalk.hex("#6b7280")("→"),
    border: chalk.hex("#94a3b8"),
  },
};

const theme = { ...PALETTES.dark };
export { theme };

let _themeName = "dark";       // what the user asked for ('dark'|'light'|'auto')
let _resolvedTheme = "dark";   // what is actually rendered

export function getThemeName() { return _themeName; }
export function getResolvedTheme() { return _resolvedTheme; }

// 'auto' → guess the terminal background from COLORFGBG ("fg;bg").
// Low bg numbers (0–6, 8) mean a dark background; 7/15 mean light.
function detectAutoTheme() {
  const fgBg = process.env.COLORFGBG;
  if (fgBg) {
    const parts = fgBg.split(";");
    const bg = parseInt(parts[parts.length - 1], 10);
    if (!Number.isNaN(bg)) {
      return bg === 7 || bg === 15 ? "light" : "dark";
    }
  }
  return "dark";
}

// Apply a palette by name. Unknown names fall back to dark.
// Reads no config itself — callers pass the configured value (or call
// applyThemeFromConfig() which reads ~/.devbuddy/config.json directly,
// avoiding a circular import with store.js).
export function applyTheme(name) {
  _themeName = ["dark", "light", "auto"].includes(name) ? name : "dark";
  _resolvedTheme = _themeName === "auto" ? detectAutoTheme() : _themeName;
  const palette = PALETTES[_resolvedTheme] || PALETTES.dark;
  for (const k of Object.keys(palette)) theme[k] = palette[k];
  return _resolvedTheme;
}

export function applyThemeFromConfig() {
  try {
    const cfg = JSON.parse(readFileSync(CONFIG_FILE, "utf8"));
    return applyTheme(cfg.theme || "dark");
  } catch {
    return applyTheme("dark");
  }
}

// --- Color control ----------------------------------------------------------

const _initialChalkLevel = chalk.level;
let colorEnabled = process.stdout.isTTY && !process.env.NO_COLOR;

export function setColorEnabled(on) {
  colorEnabled = !!on;
  // v1.4.0 fix: re-enabling color restores the detected level instead of
  // leaving chalk stuck at 0 after a --no-color run.
  chalk.level = on ? _initialChalkLevel : 0;
}

export function isColorEnabled() { return colorEnabled; }

// --- ANSI-aware text helpers -------------------------------------------------

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1b\[[0-9;]*m/g;

export function stripAnsi(s) {
  return String(s).replace(ANSI_RE, "");
}

export function displayWidth(s) {
  return stripAnsi(s).length;
}

// Pad to a display width, ignoring ANSI escapes (chalk colors don't count).
export function padDisplay(s, width) {
  const pad = Math.max(0, width - displayWidth(s));
  return String(s) + " ".repeat(pad);
}

// Truncate to a display width, keeping ANSI escapes intact.
export function truncateDisplay(s, width) {
  const str = String(s);
  if (displayWidth(str) <= width) return str;
  if (width <= 1) return "…".slice(0, width);
  let out = "";
  let visible = 0;
  let i = 0;
  while (i < str.length && visible < width - 1) {
    if (str[i] === "\x1b") {
      const m = /^\x1b\[[0-9;]*m/.exec(str.slice(i));
      if (m) { out += m[0]; i += m[0].length; continue; }
    }
    out += str[i];
    visible++;
    i++;
  }
  // Reset styling so the ellipsis + border don't inherit a dangling color.
  return out + "\x1b[0m…";
}

// --- Visual Primitives -------------------------------------------------------

export function hr(char = "─", len = 60) {
  // v1.4.0 fix: rules still print (plain) when color is off — they used to
  // silently vanish in NO_COLOR / piped output.
  const cols = process.stdout.columns || len;
  const line = char.repeat(Math.max(1, Math.min(cols, len)));
  console.log(colorEnabled ? theme.muted(line) : line);
}

// Width-aware rounded box. `lines` may contain ANSI styling; padding and
// truncation are computed on the visible text so borders always line up.
export function box(lines, { title: titleText = "", width } = {}) {
  const cols = process.stdout.columns || 72;
  const w = Math.max(24, Math.min(width || 72, cols));
  const inner = w - 4; // "│ " + content + " │"
  const border = (s) => (colorEnabled ? theme.border(s) : s);

  let top;
  if (titleText) {
    const t = truncateDisplay(` ${titleText} `, Math.max(0, inner - 2));
    const used = displayWidth(t);
    top = border("╭─") + (colorEnabled ? theme.title(t) : t) +
      border("─".repeat(Math.max(0, w - 3 - used)) + "╮");
  } else {
    top = border("╭" + "─".repeat(w - 2) + "╮");
  }

  const out = [top];
  for (const line of lines) {
    const content = truncateDisplay(line, inner);
    out.push(border("│ ") + padDisplay(content, inner) + border(" │"));
  }
  out.push(border("╰" + "─".repeat(w - 2) + "╯"));
  for (const l of out) console.log(l);
}

export function banner(titleText, subtitleText = "") {
  blank();
  const lines = [titleText];
  if (subtitleText) lines.push(theme.muted(subtitleText));
  box(lines, { width: 64 });
  blank();
}

export function title(text) {
  console.log(theme.title(text));
}

export function heading(text) {
  console.log(theme.heading(text));
}

export function muted(text) {
  console.log(theme.muted(text));
}

export function ok(text) {
  console.log(theme.ok("✓ ") + text);
}

export function warn(text) {
  console.log(theme.warn("⚠ ") + text);
}

export function error(text) {
  console.error(theme.err("✗ error: ") + text);
}

export function kv(k, v) {
  console.log(`  ${theme.key(padDisplay(k, 18))} ${theme.arrow} ${theme.value(v)}`);
}

export function bullet(text) {
  console.log(`  ${theme.bullet} ${text}`);
}

export function blank() {
  console.log();
}

export function body(text) {
  const out = (text || "").trim();
  if (out) console.log(out);
}

// --- Spinner ------------------------------------------------------------------

export class Spinner {
  constructor(text = "") {
    this.text = text;
    this._frames = ["⠋","⠙","⠹","⠸","⠼","⠴","⠦","⠧","⠇","⠏"];
    this._i = 0;
    this._timer = null;
    this._startedAt = 0;
    this._tty = false;
  }

  start() {
    if (this._timer) return this;
    this._startedAt = Date.now();
    if (!colorEnabled || !process.stdout.isTTY) {
      if (this.text) process.stdout.write(`${this.text}...\n`);
      return this;
    }
    this._tty = true;
    this._timer = setInterval(() => {
      const f = this._frames[this._i % this._frames.length];
      this._i++;
      const secs = (Date.now() - this._startedAt) / 1000;
      const elapsed = secs >= 1 ? ` ${secs.toFixed(1)}s` : "";
      process.stdout.write(`\r\x1b[K${chalk.cyan(f)} ${chalk.dim(this.text + "…")}${chalk.dim(elapsed)}  `);
    }, 80);
    return this;
  }

  update(text) {
    this.text = text;
    return this;
  }

  // Stop and clear the spinner line. Safe to call multiple times; safe to
  // call before streaming output begins (the REPL stops it on first token).
  stop(finalText = "") {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
      process.stdout.write("\r\x1b[K");
    }
    if (finalText) console.log(finalText);
    return this;
  }

  succeed(text) { this.stop(text ? theme.ok(text) : ""); }
  fail(text)    { this.stop(text ? theme.err(text) : ""); }
}

export function printJson(obj) {
  console.log(JSON.stringify(obj, null, 2));
}

export function getVersion() {
  try {
    const pkg = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8")
    );
    return pkg.version;
  } catch {
    return "0.0.0";
  }
}
