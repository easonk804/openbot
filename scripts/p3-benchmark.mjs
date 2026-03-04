import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { createServer } from "node:http";

import { appendMessages, getRecentMessages } from "../dist/session/store.js";
import { runInSessionQueue } from "../dist/session/run-queue.js";
import {
  pickGoogleChatText,
  pickMatrixText,
  pickSignalText,
  pickTeamsText,
  pickWhatsAppText,
} from "../dist/gateway/webhooks.js";
import {
  sessionsHistoryTool,
  sessionsListTool,
  sessionsSendTool,
} from "../dist/tools/sessions.js";
import { skillsTool } from "../dist/tools/skills.js";
import { browserTool } from "../dist/tools/browser.js";

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length) - 1));
  return sorted[idx];
}

function summarize(name, msLatencies, startedAt, endedAt, errors = 0) {
  const durationMs = Math.max(endedAt - startedAt, 1);
  const count = msLatencies.length;
  return {
    name,
    count,
    errors,
    avgMs: Number((msLatencies.reduce((s, x) => s + x, 0) / Math.max(count, 1)).toFixed(3)),
    p95Ms: Number(percentile(msLatencies, 0.95).toFixed(3)),
    p99Ms: Number(percentile(msLatencies, 0.99).toFixed(3)),
    throughputPerSec: Number(((count * 1000) / durationMs).toFixed(3)),
    durationMs: Number(durationMs.toFixed(3)),
  };
}

async function benchSessionStore() {
  const sessionsDir = await fs.mkdtemp(path.join(os.tmpdir(), "openbot-p3-session-"));
  const opts = { sessionsDir, maxMessages: 100, maxTokensPerSession: 5000 };
  const key = "agent:main:p3";
  const latencies = [];
  let errors = 0;
  const startedAt = performance.now();
  try {
    for (let i = 0; i < 240; i++) {
      const t0 = performance.now();
      await appendMessages(key, [{ role: "user", content: `message-${i}`, timestamp: Date.now() }], 100, opts);
      await getRecentMessages(key, 50, opts);
      const t1 = performance.now();
      latencies.push(t1 - t0);
    }
  } catch {
    errors++;
  } finally {
    await fs.rm(sessionsDir, { recursive: true, force: true });
  }
  const endedAt = performance.now();
  return summarize("session_store_append_get", latencies, startedAt, endedAt, errors);
}

async function benchRunQueue() {
  const latencies = [];
  let errors = 0;
  const startedAt = performance.now();
  try {
    const tasks = [];
    for (let i = 0; i < 300; i++) {
      const enqueuedAt = performance.now();
      tasks.push(
        runInSessionQueue("agent:main:p3-queue", async () => {
          const doneAt = performance.now();
          latencies.push(doneAt - enqueuedAt);
        }),
      );
    }
    await Promise.all(tasks);
  } catch {
    errors++;
  }
  const endedAt = performance.now();
  return summarize("run_queue_same_session", latencies, startedAt, endedAt, errors);
}

async function benchWebhookParsers() {
  const waPayload = {
    entry: [{ changes: [{ value: { messages: [{ from: "1", id: "a", timestamp: "1700000000", type: "text", text: { body: "hello" } }] } }] }],
  };
  const gcPayload = {
    space: { name: "spaces/1", type: "ROOM" },
    message: { name: "m/1", sender: { name: "users/1" }, text: "hello" },
  };
  const teamsPayload = {
    id: "t-1",
    text: "hello",
    from: { id: "u1" },
    conversation: { id: "c1", conversationType: "personal" },
  };
  const matrixPayload = {
    event_id: "$e1",
    room_id: "!room:example",
    content: { body: "hello" },
    is_direct: false,
  };
  const signalPayload = {
    envelope: {
      source: "+123",
      timestamp: 1700000000,
      dataMessage: { message: "hello" },
    },
  };

  const latencies = [];
  let errors = 0;
  const startedAt = performance.now();
  try {
    for (let i = 0; i < 1200; i++) {
      const t0 = performance.now();
      pickWhatsAppText(waPayload);
      pickGoogleChatText(gcPayload);
      pickTeamsText(teamsPayload);
      pickMatrixText(matrixPayload);
      pickSignalText(signalPayload);
      const t1 = performance.now();
      latencies.push(t1 - t0);
    }
  } catch {
    errors++;
  }
  const endedAt = performance.now();
  return summarize("webhook_parser_batch", latencies, startedAt, endedAt, errors);
}

async function benchTools() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "openbot-p3-tools-"));
  const sessionsDir = path.join(root, "sessions");
  const skillsDir = path.join(root, "skills");
  const statePath = path.join(root, "state", "skills-enabled.json");
  await fs.mkdir(skillsDir, { recursive: true });
  await fs.writeFile(path.join(skillsDir, "hello.md"), "Skill: keep responses concise.", "utf-8");
  await appendMessages("agent:main:alpha", [{ role: "user", content: "hi" }], 50, { sessionsDir });

  const latencies = [];
  let errors = 0;

  let server;
  let baseUrl = "";
  server = createServer((_, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<html><body><h1 class='title'>Demo</h1><a href='/a'>A</a></body></html>");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("bench server not listening");
  baseUrl = `http://127.0.0.1:${addr.port}`;

  const startedAt = performance.now();
  try {
    for (let i = 0; i < 80; i++) {
      const t0 = performance.now();
      await sessionsListTool.handler({ sessionKey: "agent:main:p3" }, { sessionsDir, limit: 20 });
      await sessionsHistoryTool.handler(
        { sessionKey: "agent:main:p3" },
        { sessionKey: "agent:main:alpha", sessionsDir, limit: 20 },
      );
      await sessionsSendTool.handler(
        {
          sessionKey: "agent:main:p3",
          scheduleAgentRun: async () => {},
        },
        { sessionKey: "agent:main:alpha", message: "ping" },
      );
      await skillsTool.handler({ sessionKey: "agent:main:p3" }, { action: "list", skillsDir, statePath });
      await skillsTool.handler(
        { sessionKey: "agent:main:p3" },
        { action: "enable", name: "hello", skillsDir, statePath },
      );
      await skillsTool.handler(
        { sessionKey: "agent:main:p3" },
        { action: "run", name: "hello", input: "demo", skillsDir, statePath },
      );
      await browserTool.handler({ sessionKey: "agent:main:p3" }, { action: "head", url: baseUrl });
      await browserTool.handler({ sessionKey: "agent:main:p3" }, { action: "links", url: baseUrl });
      await browserTool.handler(
        { sessionKey: "agent:main:p3" },
        { action: "select", url: baseUrl, selector: ".title" },
      );
      const t1 = performance.now();
      latencies.push(t1 - t0);
    }
  } catch {
    errors++;
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await fs.rm(root, { recursive: true, force: true });
  }
  const endedAt = performance.now();
  return summarize("tools_mixed_batch", latencies, startedAt, endedAt, errors);
}

async function main() {
  const startedAt = performance.now();
  const sections = [];
  sections.push(await benchSessionStore());
  sections.push(await benchRunQueue());
  sections.push(await benchWebhookParsers());
  sections.push(await benchTools());

  const endedAt = performance.now();
  const result = {
    generatedAt: new Date().toISOString(),
    totalDurationMs: Number((endedAt - startedAt).toFixed(3)),
    sections,
  };

  const reportPath = path.join(process.cwd(), "执行路径", "p3-benchmark-results.json");
  await fs.writeFile(reportPath, JSON.stringify(result, null, 2), "utf-8");

  console.log("P3 benchmark completed:");
  for (const row of sections) {
    console.log(
      `${row.name}: count=${row.count}, err=${row.errors}, avg=${row.avgMs}ms, p95=${row.p95Ms}ms, throughput=${row.throughputPerSec}/s`,
    );
  }
  console.log(`Saved: ${reportPath}`);
}

main().catch((err) => {
  console.error("P3 benchmark failed", err);
  process.exitCode = 1;
});
