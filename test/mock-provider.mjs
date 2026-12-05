// Standalone mock OpenAI-compatible provider for the smoke tests.
// Runs in its OWN process so the test runner can use spawnSync without
// blocking the server's event loop.
//
// Routes:
//   POST /a/chat/completions  → replies "mock-a:<key>:<model>:<prompt>"
//   POST /b/chat/completions  → replies "mock-b:<key>:<model>:<prompt>"
//   POST /bad/chat/completions→ HTTP 400 with a detailed error body
//   GET  /*/models            → [{ id: "model-seen-<key>" }]
//
// v1.5.0 tool-calling routes:
//   POST /t/chat/completions      → native OpenAI tool_calls: write_file, then finish
//   POST /ant/v1/messages         → native Anthropic tool_use: write_file, then finish
//   POST /badtools/chat/completions → 400 on `tools`; plain requests get TOOL: text
//   POST /loop/chat/completions   → always a read_file tool call (max-steps test)
//
// All successful responses carry a `usage` block; streams end with a final
// usage chunk (stream_options.include_usage) so token tracking is testable.
//
// Prints PORT=<port> on stdout once listening.

import http from "node:http";

const USAGE = { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 };

function json(res, obj, status = 200) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(obj));
}

function sseReply(res, reply, usage = USAGE) {
  res.setHeader("content-type", "text/event-stream");
  for (const piece of reply.match(/.{1,7}/gs) || []) {
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
  }
  // Final usage chunk: empty choices + usage (OpenAI include_usage shape).
  res.write(`data: ${JSON.stringify({ choices: [], usage })}\n\n`);
  res.write("data: [DONE]\n\n");
  res.end();
}

const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => { body += c; });
  req.on("end", () => {
    const url = new URL(req.url, "http://localhost");
    const tag = "mock-" + url.pathname.split("/")[1]; // mock-a | mock-b | ...
    const auth = (req.headers.authorization || "").replace(/^Bearer /, "") || "(none)";

    if (url.pathname.endsWith("/models")) {
      json(res, { data: [{ id: `model-seen-${auth}` }] });
      return;
    }
    if (tag === "mock-bad") {
      json(res, { error: { message: "boom detail from mock" } }, 400);
      return;
    }

    let parsed = {};
    try { parsed = JSON.parse(body); } catch {}
    const messages = parsed.messages || [];

    // --- native OpenAI tool-calling flow ---------------------------------
    if (tag === "mock-t") {
      const sawToolResult = messages.some((m) => m.role === "tool");
      if (!sawToolResult) {
        json(res, {
          choices: [{ message: { role: "assistant", content: null, tool_calls: [{
            id: "call_1", type: "function",
            function: { name: "write_file", arguments: JSON.stringify({ path: "agent-marker.txt", content: "native-tool-ok" }) },
          }] } }],
          usage: USAGE,
        });
      } else {
        json(res, {
          choices: [{ message: { role: "assistant", content: null, tool_calls: [{
            id: "call_2", type: "function",
            function: { name: "finish", arguments: JSON.stringify({ summary: "native run complete" }) },
          }] } }],
          usage: USAGE,
        });
      }
      return;
    }

    // --- native Anthropic tool-calling flow -------------------------------
    if (tag === "mock-ant") {
      const sawToolResult = messages.some((m) => Array.isArray(m.content) && m.content.some((b) => b.type === "tool_result"));
      if (!sawToolResult) {
        json(res, {
          content: [{ type: "tool_use", id: "tu_1", name: "write_file", input: { path: "ant-marker.txt", content: "anthropic-tool-ok" } }],
          usage: { input_tokens: 21, output_tokens: 9 },
        });
      } else {
        json(res, {
          content: [{ type: "tool_use", id: "tu_2", name: "finish", input: { summary: "anthropic run complete" } }],
          usage: { input_tokens: 21, output_tokens: 9 },
        });
      }
      return;
    }

    // --- server that rejects `tools` → text-protocol fallback -------------
    if (tag === "mock-badtools") {
      if (parsed.tools) {
        json(res, { error: { message: "tools not supported by this model" } }, 400);
        return;
      }
      const sawToolResult = messages.some((m) => m.role === "user" && String(m.content).includes("Tool write_file result"));
      const reply = sawToolResult
        ? `TOOL: finish\n${JSON.stringify({ summary: "fallback run complete" })}\nEND_TOOL`
        : `TOOL: write_file\n${JSON.stringify({ path: "fallback-marker.txt", content: "text-tool-ok" })}\nEND_TOOL`;
      if (parsed.stream) sseReply(res, reply);
      else json(res, { choices: [{ message: { content: reply } }], usage: USAGE });
      return;
    }

    // --- infinite loop (max-steps test) -----------------------------------
    if (tag === "mock-loop") {
      json(res, {
        choices: [{ message: { role: "assistant", content: null, tool_calls: [{
          id: `call_${Date.now()}`, type: "function",
          function: { name: "read_file", arguments: JSON.stringify({ path: "loop.txt" }) },
        }] } }],
        usage: USAGE,
      });
      return;
    }

    // --- plain echo routes -------------------------------------------------
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    const prompt = lastUser ? String(lastUser.content).slice(0, 400) : "";
    const reply = `${tag}:${auth}:${parsed.model || "?"}:${prompt}`;

    if (parsed.stream) {
      sseReply(res, reply);
    } else {
      json(res, { choices: [{ message: { content: reply } }], usage: USAGE });
    }
  });
});

server.listen(0, "127.0.0.1", () => {
  console.log(`PORT=${server.address().port}`);
});
