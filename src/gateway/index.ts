/**
 * Gateway: single process, HTTP + WS, /ws and static WebChat (execution doc §4.1).
 */

import { createServer } from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { WebSocketServer } from "ws";
import { loadConfig } from "../config/load.js";
import type { OpenBotConfig } from "../config/types.js";
import { resolveRoute } from "../session/router.js";
import { appendMessages, getRecentMessages } from "../session/store.js";
import type { SessionMessage } from "../session/store.js";
import { createHttpAgentClient } from "../agent/client.js";
import { createWebChatAdapter } from "../channels/webchat.js";
import { createChannelManager } from "../channels/manager.js";
import {
  loadChannelAdapterFromRegistry,
  registerBuiltinChannelAdapterLoaders,
} from "../channels/registry.js";
import { registerTool } from "../tools/index.js";
import { sessionTool } from "../tools/session.js";
import { browserTool } from "../tools/browser.js";
import { cronTool } from "../tools/cron.js";
import { runTool } from "../tools/run.js";
import { sessionsTools } from "../tools/sessions.js";
import { skillsTool } from "../tools/skills.js";
import { configureSearchTool, searchTool } from "../tools/search.js";
import { configureHttpTool, httpTool } from "../tools/http.js";
import {
  handleWebhookIngress,
  registerBuiltinWebhookHandlers,
} from "./webhooks.js";
import { handlePanelApi } from "./panel.js";
import { runInSessionQueue } from "../session/run-queue.js";

registerTool(sessionTool);
registerTool(browserTool);
registerTool(cronTool);
registerTool(runTool);
registerTool(skillsTool);
registerTool(searchTool);
registerTool(httpTool);
for (const tool of sessionsTools) {
  registerTool(tool);
}

// --- WS protocol types (doc §4.1) ---
type WsConnect = { type: "connect"; token?: string; clientRole?: string; clientId?: string };
type WsReq = { type: "req"; id: string; method: string; params?: Record<string, unknown> };
type WsRes = { type: "res"; id: string; ok: boolean; result?: unknown; error?: string };
type WsEvent = { type: "event"; event: string; payload?: unknown };

function isLocal(remote: string): boolean {
  return remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
}

function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return (
    normalized === "127.0.0.1" ||
    normalized === "::1" ||
    normalized === "localhost" ||
    normalized === "::ffff:127.0.0.1"
  );
}

function contentTypeByPath(filePath: string): string {
  if (filePath.endsWith(".html")) return "text/html; charset=utf-8";
  if (filePath.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (filePath.endsWith(".css")) return "text/css; charset=utf-8";
  if (filePath.endsWith(".json")) return "application/json; charset=utf-8";
  if (filePath.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

async function serveWebAsset(
  res: import("node:http").ServerResponse<import("node:http").IncomingMessage>,
  webRoot: string,
  assetPath: string,
): Promise<boolean> {
  const clean = assetPath.replace(/^\/+/, "");
  if (!clean) return false;
  const normalized = path.posix.normalize(clean);
  if (normalized.startsWith("..")) return false;

  const root = path.resolve(webRoot);
  const filePath = path.resolve(path.join(root, normalized));
  const relative = path.relative(root, filePath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    return false;
  }

  const data = await fs.readFile(filePath).catch(() => null);
  if (!data) return false;

  res.writeHead(200, { "Content-Type": contentTypeByPath(filePath) });
  res.end(data);
  return true;
}

export async function startGateway(configPath?: string): Promise<() => Promise<void>> {
  const cfg = await loadConfig(configPath);
  configureSearchTool(cfg.tools?.search ?? null);
  configureHttpTool(cfg.tools?.http ?? null);
  const port = cfg.gateway?.port ?? 8765;
  const bindHost = cfg.gateway?.bindHost ?? "127.0.0.1";
  const wsToken = cfg.gateway?.wsToken ?? null;
  const webhookToken =
    cfg.gateway?.webhookToken ?? cfg.gateway?.wsToken ?? process.env.OPENBOT_WEBHOOK_TOKEN ?? null;

  if (!isLoopbackHost(bindHost) && !wsToken) {
    console.warn(
      "[security] gateway.wsToken is not set while bindHost is non-local. Remote /ws clients will not be authenticated.",
    );
  }
  if (!isLoopbackHost(bindHost) && !webhookToken) {
    console.warn(
      "[security] webhook token is not set while bindHost is non-local. Configure gateway.webhookToken (or wsToken / OPENBOT_WEBHOOK_TOKEN).",
    );
  }

  const agentClient = createHttpAgentClient({
    baseUrl: cfg.model?.baseUrl ?? undefined,
    apiKey: cfg.model?.apiKey ?? undefined,
    model: "gpt-4o-mini",
  });

  registerBuiltinChannelAdapterLoaders();
  registerBuiltinWebhookHandlers();

  const webchat = createWebChatAdapter();

  const channelManager = await createChannelManager(cfg, loadChannelAdapterFromRegistry);
  await channelManager.start({ cfg, agentClient });
  await webchat.start({
    config: {},
    onInbound: () => undefined,
  });

  const sessionOpts = {
    maxMessages: cfg.session?.maxMessagesPerSession ?? 50,
    maxTokensPerSession: cfg.session?.maxTokensPerSession,
  };

  const runAgentForSession = async (
    sessionKey: string,
    message: string,
    callbacks?: { onChunk?: (text: string) => void },
  ): Promise<string> => {
    return await runInSessionQueue(sessionKey, async () => {
      const currentKey = sessionKey.trim().toLowerCase();
      const scheduleAgentRun = async (targetSessionKey: string, msg: string) => {
        const runOnce = async () => {
          await appendMessages(
            targetSessionKey,
            [{ role: "user", content: msg, timestamp: Date.now() }],
            sessionOpts.maxMessages,
            sessionOpts,
          );
          const msgs = await getRecentMessages(
            targetSessionKey,
            sessionOpts.maxMessages,
            sessionOpts,
          );
          await agentClient.run(
            { session: { id: targetSessionKey, messages: msgs } },
            () => {},
            async (done) => {
              if (done.text) {
                await appendMessages(
                  targetSessionKey,
                  [{ role: "assistant", content: done.text, timestamp: Date.now() }],
                  sessionOpts.maxMessages,
                  sessionOpts,
                );
              }
            },
            { sessionKey: targetSessionKey, scheduleAgentRun },
          );
        };

        const targetKey = targetSessionKey.trim().toLowerCase();
        if (targetKey === currentKey) {
          await runOnce();
          return;
        }
        await runInSessionQueue(targetSessionKey, runOnce);
      };

      await appendMessages(
        sessionKey,
        [{ role: "user", content: message, timestamp: Date.now() }],
        sessionOpts.maxMessages,
        sessionOpts,
      );
      const messages = await getRecentMessages(sessionKey, sessionOpts.maxMessages, sessionOpts);
      let finalText = "";
      await agentClient.run(
        { session: { id: sessionKey, messages } },
        (chunk) => {
          if (chunk.text) {
            finalText += chunk.text;
            callbacks?.onChunk?.(chunk.text);
          }
        },
        async (done) => {
          if (done.text) {
            finalText = done.text;
            await appendMessages(
              sessionKey,
              [{ role: "assistant", content: done.text, timestamp: Date.now() }],
              sessionOpts.maxMessages,
              sessionOpts,
            );
          }
        },
        { sessionKey, scheduleAgentRun },
      );

      return finalText;
    });
  };

  const httpServer = createServer(async (req, res) => {
    const url = req.url ?? "/";
    const pathname = url.split("?")[0];

    if (pathname === "/ws") {
      res.writeHead(400, { "Content-Type": "text/plain" });
      res.end("Use WebSocket to connect to /ws");
      return;
    }

    if (pathname.startsWith("/webhook/")) {
      const handled = await handleWebhookIngress({
        pathname,
        req,
        res,
        cfg,
        onAutomationTrigger: async ({ sessionKey, message }) => {
          try {
            const text = await runAgentForSession(sessionKey, message);
            return { ok: true, text };
          } catch (err) {
            return { ok: false, error: String(err) };
          }
        },
      });
      if (handled) return;
    }

    const panelHandled = await handlePanelApi({
      pathname,
      req,
      res,
      ctx: { cfg, runAgentForSession },
    });
    if (panelHandled) return;

    if (pathname === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, gateway: "openbot", port }));
      return;
    }

    const webRoot = path.join(process.cwd(), "web");
    if (pathname === "/" || pathname === "/panel" || pathname === "/panel/") {
      const ok = await serveWebAsset(res, webRoot, "panel.html");
      if (ok) return;
    }

    if (pathname === "/chat" || pathname === "/web" || pathname === "/index.html") {
      const ok = await serveWebAsset(res, webRoot, "index.html");
      if (ok) return;
    }

    if (pathname === "/panel.js" || pathname === "/app.js" || pathname === "/styles.css") {
      const ok = await serveWebAsset(res, webRoot, pathname.slice(1));
      if (ok) return;
    }

    if (pathname.startsWith("/web/")) {
      const ok = await serveWebAsset(res, webRoot, pathname.slice("/web/".length));
      if (ok) return;
    }

    res.writeHead(404);
    res.end("Not found");
  });

  const wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "", `http://${request.headers.host}`);
    if (url.pathname !== "/ws") {
      socket.destroy();
      return;
    }
    const remote = (socket as { remoteAddress?: string }).remoteAddress ?? "";
    if (wsToken && !isLocal(remote)) {
      const token = request.headers["authorization"]?.replace(/^Bearer\s+/i, "") ?? new URL(request.url ?? "", "http://x").searchParams.get("token");
      if (token !== wsToken) {
        socket.destroy();
        return;
      }
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit("connection", ws, request);
    });
  });

  const clientEntries = new Map<import("ws").WebSocket, { clientId?: string }>();

  wss.on("connection", (ws, req) => {
    const remote = (req.socket as { remoteAddress?: string }).remoteAddress ?? "";
    let authenticated = false;
    let clientId: string | undefined;

    function send(msg: WsRes | WsEvent) {
      if (ws.readyState === 1) ws.send(JSON.stringify(msg));
    }

    ws.on("message", (data) => {
      try {
        const raw = JSON.parse(data.toString()) as WsConnect | WsReq;
        if (raw.type === "connect") {
          const token = (raw as WsConnect).token;
          if (wsToken && !isLocal(remote) && token !== wsToken) {
            send({ type: "res", id: "-", ok: false, error: "Unauthorized" });
            return;
          }
          authenticated = true;
          clientId = (raw as WsConnect).clientId ?? `client-${Date.now()}`;
          clientEntries.set(ws, { clientId });
          send({ type: "res", id: "-", ok: true, result: { clientId } });
          return;
        }

        if (raw.type === "req" && authenticated) {
          const { id, method, params = {} } = raw as WsReq;
          (async () => {
            try {
              if (method === "health") {
                send({ type: "res", id, ok: true, result: { ok: true } });
                return;
              }
              if (method === "agent") {
                const message = (params.message as string) ?? "";
                const route = resolveRoute(cfg, {
                  channelId: "webchat",
                  peer: { kind: "dm", id: clientId ?? "web" },
                });
                const sk = (params.sessionKey as string) || route.sessionKey;
                const text = await runAgentForSession(sk, message, {
                  onChunk: (chunkText) => {
                    send({ type: "event", event: "agentChunk", payload: { text: chunkText } });
                  },
                });
                send({ type: "event", event: "agentDone", payload: { text } });
                send({ type: "res", id, ok: true, result: { text } });
                return;
              }
              send({ type: "res", id, ok: false, error: `Unknown method: ${method}` });
            } catch (err) {
              send({ type: "res", id, ok: false, error: String(err) });
            }
          })();
        }
      } catch {
        send({ type: "res", id: "-", ok: false, error: "Invalid JSON" });
      }
    });

    ws.on("close", () => {
      clientEntries.delete(ws);
    });
  });

  await new Promise<void>((resolve, reject) => {
    httpServer.listen(port, bindHost, () => resolve());
    httpServer.once("error", reject);
  });

  console.log(`Gateway listening on http://${bindHost}:${port} (WS /ws)`);

  return async () => {
    await channelManager.stop();
    wss.close();
    httpServer.close();
  };
}
