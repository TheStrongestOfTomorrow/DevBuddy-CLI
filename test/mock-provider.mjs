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
// Prints PORT=<port> on stdout once listening.

import http from "node:http";

const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => { body += c; });
  req.on("end", () => {
    const url = new URL(req.url, "http://localhost");
    const tag = "mock-" + url.pathname.split("/")[1]; // mock-a | mock-b | mock-bad
    const auth = (req.headers.authorization || "").replace(/^Bearer /, "") || "(none)";

    if (url.pathname.endsWith("/models")) {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ data: [{ id: `model-seen-${auth}` }] }));
      return;
    }
    if (tag === "mock-bad") {
      res.statusCode = 400;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ error: { message: "boom detail from mock" } }));
      return;
    }
    let parsed = {};
    try { parsed = JSON.parse(body); } catch {}
    const lastUser = [...(parsed.messages || [])].reverse().find((m) => m.role === "user");
    const prompt = lastUser ? String(lastUser.content).slice(0, 400) : "";
    const reply = `${tag}:${auth}:${parsed.model || "?"}:${prompt}`;

    if (parsed.stream) {
      res.setHeader("content-type", "text/event-stream");
      for (const piece of reply.match(/.{1,7}/gs) || []) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: piece } }] })}\n\n`);
      }
      res.write("data: [DONE]\n\n");
      res.end();
    } else {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ choices: [{ message: { content: reply } }] }));
    }
  });
});

server.listen(0, "127.0.0.1", () => {
  console.log(`PORT=${server.address().port}`);
});
