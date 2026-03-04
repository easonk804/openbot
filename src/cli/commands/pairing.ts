import type { Command } from "commander";
import path from "node:path";
import { loadConfig } from "../../config/load.js";
import {
  approvePairCode,
  getPairingStats,
  listPendingPairCodes,
} from "../../security/pairing.js";

export function registerPairing(program: Command) {
  const pairing = program
    .command("pairing")
    .description("Manage DM pairing approvals");

  pairing
    .command("list")
    .description("List pending pairing requests")
    .argument("[channelId]", "Optional channel id filter")
    .option("-c, --config <path>", "Config file path")
    .option("--json", "Print as json", false)
    .action(
      async (
        channelId: string | undefined,
        opts: { config?: string; json?: boolean },
      ) => {
        const cfg = await loadConfig(opts.config);
        const storePath =
          cfg.session?.pairingStorePath ?? path.join(process.cwd(), "state", "pairing.json");
        const pending = await listPendingPairCodes({ storePath, channelId });
        if (opts.json) {
          console.log(JSON.stringify({ channelId: channelId ?? null, pending }, null, 2));
          return;
        }
        if (pending.length === 0) {
          console.log("No pending pairing requests.");
          return;
        }
        for (const item of pending) {
          console.log(
            `${item.channelId}\t${item.code}\t${item.peer}\t${new Date(item.createdAt).toISOString()}`,
          );
        }
      },
    );

  pairing
    .command("approve")
    .description("Approve a pending DM by pairing code")
    .argument("<channelId>", "Channel id")
    .argument("<code>", "Pairing code")
    .option("-c, --config <path>", "Config file path")
    .option("--notify", "Print follow-up notify hint", false)
    .action(async (channelId: string, code: string, opts: { config?: string; notify?: boolean }) => {
      const cfg = await loadConfig(opts.config);
      const storePath =
        cfg.session?.pairingStorePath ?? path.join(process.cwd(), "state", "pairing.json");
      const result = await approvePairCode({ storePath, channelId, code });
      if (!result.ok) {
        console.error(`Approve failed: ${result.reason ?? "unknown"}`);
        process.exitCode = 1;
        return;
      }
      console.log(`Approved ${result.peer} on channel ${channelId}`);
      if (opts.notify) {
        console.log(
          `Notify hint: send a welcome message to ${result.peer} on ${channelId} (channel-side notify hook can be added later).`,
        );
      }
    });

  pairing
    .command("stats")
    .description("Show pairing store stats")
    .option("-c, --config <path>", "Config file path")
    .action(async (opts: { config?: string }) => {
      const cfg = await loadConfig(opts.config);
      const storePath =
        cfg.session?.pairingStorePath ?? path.join(process.cwd(), "state", "pairing.json");
      const stats = await getPairingStats(storePath);
      console.log(JSON.stringify(stats, null, 2));
    });
}
