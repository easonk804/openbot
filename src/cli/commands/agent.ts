import type { Command } from "commander";
import WebSocket from "ws";

export function registerAgent(program: Command) {
  program
    .command("agent")
    .description("Send a message to the agent via WS and stream reply")
    .option("-m, --message <text>", "Message to send")
    .option("--url <url>", "Gateway WS URL", "ws://127.0.0.1:8765/ws")
    .option("--token <token>", "WS token if configured")
    .action(async (opts: { message?: string; url?: string; token?: string }) => {
      const message = opts.message ?? "";
      if (!message) {
        console.error("Usage: openbot agent --message <text>");
        process.exit(1);
      }
      const url = opts.url!;
      const ws = new WebSocket(url + (opts.token ? `?token=${encodeURIComponent(opts.token)}` : ""));
      await new Promise<void>((resolve, reject) => {
        ws.on("open", resolve);
        ws.on("error", reject);
      });
      ws.send(JSON.stringify({ type: "connect", clientId: "cli-" + Date.now(), token: opts.token }));
      await new Promise<void>((res) => {
        ws.on("message", (data) => {
          const msg = JSON.parse(data.toString());
          if (msg.type === "res" && msg.id === "-") {
            if (!msg.ok) {
              console.error(msg.error);
              process.exit(1);
            }
            res();
          }
        });
      });
      const id = "req-1";
      ws.send(JSON.stringify({ type: "req", id, method: "agent", params: { message } }));
      ws.on("message", (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === "event" && msg.event === "agentChunk" && msg.payload?.text) {
          process.stdout.write(msg.payload.text);
        }
        if (msg.type === "res" && msg.id === id) {
          if (msg.ok && msg.result?.text) process.stdout.write("\n");
          else if (!msg.ok) console.error("\nError:", msg.error);
          ws.close();
        }
      });
    });
}
