import type { Command } from "commander";
import { loadConfig } from "../../config/load.js";
import { getConfigPath } from "../../config/load.js";
import fs from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { getPairingStats } from "../../security/pairing.js";
import { assessChannelConfig } from "../../channels/config-check.js";

export function registerDoctor(program: Command) {
  program
    .command("doctor")
    .description("Check config, port, channels, and model connectivity")
    .option("-c, --config <path>", "Config file path")
    .option("--skip-model", "Skip model API connectivity check")
    .action(async (opts: { config?: string; skipModel?: boolean }) => {
      const configPath = getConfigPath(opts.config);
      console.log("Config path:", configPath);

      try {
        await fs.access(configPath);
        console.log("Config file: OK");
      } catch {
        console.log("Config file: MISSING (run: openbot onboard)");
        return;
      }

      const cfg = await loadConfig(opts.config);
      const port = cfg.gateway?.port ?? 8765;
      console.log("Gateway port:", port);

      const inUse = await new Promise<boolean>((resolve) => {
        const s = createServer();
        s.once("error", () => resolve(true));
        s.once("listening", () => {
          s.close(() => resolve(false));
        });
        s.listen(port, "127.0.0.1");
      });
      console.log("Port", port, inUse ? ": IN USE" : ": available");

      const channels = cfg.channels ?? {};
      for (const [id, ch] of Object.entries(channels)) {
        const check = assessChannelConfig(id, (ch as Record<string, unknown>) ?? {});
        console.log("Channel", id, check.configured ? ": configured" : `: ${check.reason}`);
      }
      if (Object.keys(channels).length === 0) {
        console.log(
          "Channels: none configured (add telegram/slack/discord/whatsapp/googlechat/teams/matrix/signal/line/feishu to config)",
        );
      }

      const apiKey = cfg.model?.apiKey ?? process.env.OPENAI_API_KEY;
      if (apiKey) {
        console.log("Model API key: set");
        if (!opts.skipModel) {
          const baseUrl = (cfg.model?.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");
          try {
            const res = await fetch(`${baseUrl}/models`, {
              headers: { Authorization: `Bearer ${apiKey}` },
              signal: AbortSignal.timeout(5000),
            });
            if (res.ok) {
              console.log("Model connectivity: OK");
            } else {
              console.log("Model connectivity: HTTP", res.status);
            }
          } catch (err) {
            console.log("Model connectivity: failed", (err as Error).message);
          }
        }
      } else {
        console.log("Model API key: not set (model.apiKey or OPENAI_API_KEY)");
      }

      const pairingStorePath =
        cfg.session?.pairingStorePath ?? path.join(process.cwd(), "state", "pairing.json");
      const pairingStats = await getPairingStats(pairingStorePath);
      console.log(
        `Pairing store: pending=${pairingStats.pending}, approved=${pairingStats.approved}`,
      );

      console.log("Doctor done.");
    });
}
