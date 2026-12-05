// Tiny debug logger — v1.5.0.
// Silent `catch {}` blocks used to swallow real failures with zero trace.
// They now call debugLog(), which stays quiet by default but prints the
// swallowed error when DEVBUDDY_DEBUG=1 (or "true") is set.

export function debugLog(context, err) {
  const flag = process.env.DEVBUDDY_DEBUG;
  if (!flag || flag === "0" || flag === "false") return;
  const msg = err instanceof Error ? (err.stack || err.message) : String(err ?? "");
  process.stderr.write(`[devbuddy:debug] ${context}${msg ? `: ${msg}` : ""}\n`);
}
