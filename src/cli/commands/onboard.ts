import type { Command } from "commander";
import fs from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { getConfigPath } from "../../config/load.js";

function question(prompt: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(prompt, (ans) => {
      rl.close();
      resolve(ans.trim());
    });
  });
}

export function registerOnboard(program: Command) {
  program
    .command("onboard")
    .description("Create default config if missing; --interactive prompts for API key, port")
    .option("-c, --config <path>", "Config file path")
    .option("-i, --interactive", "Interactive prompts for API key and port")
    .action(async (opts: { config?: string; interactive?: boolean }) => {
      const configPath = getConfigPath(opts.config);
      try {
        await fs.access(configPath);
        console.log("Config already exists:", configPath);
        if (opts.interactive) {
          const update = await question("Overwrite with defaults? (y/N): ");
          if (update.toLowerCase() !== "y") return;
        } else return;
      } catch {
        // missing, create
      }
      let port = 8765;
      let apiKey: string | null = null;
      let wsToken: string | null = null;
      let webhookToken: string | null = null;
      if (opts.interactive) {
        const portStr = await question(`Gateway port [${port}]: `);
        if (portStr) port = parseInt(portStr, 10) || port;
        const key = await question("OpenAI API key (or press Enter to set via OPENAI_API_KEY later): ");
        if (key) apiKey = key;
        const ws = await question("WS token (recommended for non-local bindHost, Enter to skip): ");
        if (ws) wsToken = ws;
        const webhook = await question(
          "Webhook token (recommended for non-local bindHost, Enter to skip): ",
        );
        if (webhook) webhookToken = webhook;
      }
      const dir = path.dirname(configPath);
      await fs.mkdir(dir, { recursive: true });
      const defaultConfig = {
        gateway: { port, bindHost: "127.0.0.1", wsToken, webhookToken },
        agents: { list: [{ id: "main" }], defaultId: "main", bindings: [] },
        channels: {},
        session: {
          dmScope: "per-channel-peer",
          dmPolicy: "pairing",
          groupPolicy: "open",
          maxMessagesPerSession: 50,
          maxTokensPerSession: 16000,
          pairingStorePath: path.join(process.cwd(), "state", "pairing.json"),
          pairingCodeTtlSec: 900,
        },
        model: { provider: "openai", apiKey, baseUrl: null },
      };
      await fs.writeFile(configPath, JSON.stringify(defaultConfig, null, 2));
      console.log("Created", configPath);
      console.log(
        "Security note: if you bind gateway to a non-local host, set gateway.wsToken and gateway.webhookToken.",
      );
      console.log("Next: run 'openbot gateway' to start");
    });
}
