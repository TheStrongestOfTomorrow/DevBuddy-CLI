// Real token-usage tracking — v1.5.0.
//
// Before v1.5.0 `/cost` guessed everything as chars/4. Now every provider
// response reports its `usage` block here: measured tokens when the API
// returns them, clearly-flagged estimates when it doesn't (e.g. streams
// from servers that ignore stream_options.include_usage).
//
// Two levels:
//   - session totals: in-memory, per CLI process (what `/cost` shows)
//   - lifetime aggregate: ~/.devbuddy/usage.json, per provider/model
//     (what `devbuddy usage` shows). No prompts or replies are stored —
//     only counters.

import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { APP_DIR } from "../ui.js";
import { debugLog } from "../debug.js";

const USAGE_FILE = join(APP_DIR, "usage.json");

const _session = {
  requests: 0,
  inputTokens: 0,
  outputTokens: 0,
  estimatedRequests: 0,
  byProvider: {}, // { id: { requests, inputTokens, outputTokens } }
};

export function estimateTokens(text) {
  if (!text) return 0;
  const str = typeof text === "string" ? text : JSON.stringify(text);
  return Math.ceil(str.length / 4);
}

function emptyAggregate() {
  return { total: { requests: 0, inputTokens: 0, outputTokens: 0, estimatedRequests: 0 }, byModel: {}, updatedAt: null };
}

export function getAggregateUsage() {
  try {
    if (!existsSync(USAGE_FILE)) return emptyAggregate();
    const parsed = JSON.parse(readFileSync(USAGE_FILE, "utf8"));
    return { ...emptyAggregate(), ...parsed };
  } catch (e) {
    debugLog("usage aggregate unreadable (starting fresh)", e);
    return emptyAggregate();
  }
}

/**
 * Record one API request.
 * @param {object} u
 * @param {string} u.provider  provider id
 * @param {string} u.model     model id
 * @param {number} [u.inputTokens]   measured prompt tokens (API usage block)
 * @param {number} [u.outputTokens]  measured completion tokens
 * @param {string|object} [u.inputText]  fallback for estimation
 * @param {string|object} [u.outputText] fallback for estimation
 */
export function recordUsage({ provider, model, inputTokens, outputTokens, inputText, outputText }) {
  const estimated = !(Number.isFinite(inputTokens) && Number.isFinite(outputTokens));
  const inTok = Number.isFinite(inputTokens) ? inputTokens : estimateTokens(inputText);
  const outTok = Number.isFinite(outputTokens) ? outputTokens : estimateTokens(outputText);
  const pid = provider || "unknown";
  const mid = model || "unknown";

  _session.requests++;
  _session.inputTokens += inTok;
  _session.outputTokens += outTok;
  if (estimated) _session.estimatedRequests++;
  if (!_session.byProvider[pid]) _session.byProvider[pid] = { requests: 0, inputTokens: 0, outputTokens: 0 };
  _session.byProvider[pid].requests++;
  _session.byProvider[pid].inputTokens += inTok;
  _session.byProvider[pid].outputTokens += outTok;

  try {
    if (!existsSync(APP_DIR)) mkdirSync(APP_DIR, { recursive: true });
    const agg = getAggregateUsage();
    agg.total.requests++;
    agg.total.inputTokens += inTok;
    agg.total.outputTokens += outTok;
    if (estimated) agg.total.estimatedRequests++;
    const key = `${pid}/${mid}`;
    if (!agg.byModel[key]) agg.byModel[key] = { provider: pid, model: mid, requests: 0, inputTokens: 0, outputTokens: 0, estimatedRequests: 0 };
    const row = agg.byModel[key];
    row.requests++;
    row.inputTokens += inTok;
    row.outputTokens += outTok;
    if (estimated) row.estimatedRequests++;
    agg.updatedAt = new Date().toISOString();
    writeFileSync(USAGE_FILE, JSON.stringify(agg, null, 2));
  } catch (e) {
    // Usage tracking must never break a chat reply.
    debugLog("usage persist failed", e);
  }

  return { inputTokens: inTok, outputTokens: outTok, estimated };
}

export function getSessionUsage() {
  return JSON.parse(JSON.stringify(_session));
}

export function resetUsage() {
  try {
    if (existsSync(USAGE_FILE)) rmSync(USAGE_FILE);
  } catch (e) {
    debugLog("usage reset failed", e);
  }
  _session.requests = 0;
  _session.inputTokens = 0;
  _session.outputTokens = 0;
  _session.estimatedRequests = 0;
  _session.byProvider = {};
}
