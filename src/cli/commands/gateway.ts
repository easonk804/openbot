import type { Command } from "commander";
import { startGateway } from "../../gateway/index.js";

export function registerGateway(program: Command) {
  program
    .command("gateway")
    .description("Start the gateway (WS + HTTP, WebChat)")
    .option("-c, --config <path>", "Config file path")
    .action(async (opts: { config?: string }) => {
      const stop = await startGateway(opts.config);
      process.on("SIGINT", () => {
        stop().then(() => process.exit(0));
      });
      process.on("SIGTERM", () => {
        stop().then(() => process.exit(0));
      });
    });
}
