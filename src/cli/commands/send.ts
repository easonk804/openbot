import type { Command } from "commander";
import { loadConfig } from "../../config/load.js";
import { resolveRoute } from "../../session/router.js";
import { appendMessages } from "../../session/store.js";

export function registerSend(program: Command) {
  program
    .command("send")
    .description("Simulate a channel message (for testing route + session)")
    .option("-c, --config <path>", "Config file path")
    .option("--channel <id>", "Channel id", "webchat")
    .option("--peer <id>", "Peer id", "test-peer")
    .option("-m, --message <text>", "Message body", "Hello")
    .action(async (opts: { config?: string; channel?: string; peer?: string; message?: string }) => {
      const cfg = await loadConfig(opts.config);
      const route = resolveRoute(cfg, {
        channelId: opts.channel!,
        peer: { kind: "dm", id: opts.peer! },
      });
      const maxMessages = cfg.session?.maxMessagesPerSession ?? 50;
      await appendMessages(
        route.sessionKey,
        [{ role: "user", content: opts.message ?? "Hello", timestamp: Date.now() }],
        maxMessages,
        { maxMessages, maxTokensPerSession: cfg.session?.maxTokensPerSession },
      );
      console.log("Route:", route.agentId, route.sessionKey, route.matchedBy);
      console.log("Message appended to session:", route.sessionKey);
    });
}
