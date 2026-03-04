import type { Command } from "commander";
import fs from "node:fs/promises";
import path from "node:path";
import JSON5 from "json5";
import { getConfigPath } from "../../config/load.js";

export function registerConfig(program: Command) {
  program
    .command("config")
    .description("View or set config keys")
    .option("-c, --config <path>", "Config file path")
    .option("--get <key>", "Get key (e.g. gateway.port)")
    .option("--set <key>=<value>", "Set key (JSON value)")
    .action(async (opts: { config?: string; get?: string; set?: string }) => {
      const configPath = getConfigPath(opts.config);
      const raw = await fs.readFile(configPath, "utf-8").catch(() => "{}");
      const cfg = JSON5.parse(raw) as Record<string, unknown>;

      if (opts.get) {
        const keys = opts.get.split(".");
        let v: unknown = cfg;
        for (const k of keys) {
          v = (v as Record<string, unknown>)?.[k];
        }
        console.log(JSON.stringify(v, null, 2));
        return;
      }
      if (opts.set) {
        const [key, ...rest] = opts.set.split("=");
        const valueStr = rest.join("=").trim();
        const value = valueStr.startsWith("{") ? JSON5.parse(valueStr) : valueStr;
        const keys = key!.trim().split(".");
        let target: Record<string, unknown> = cfg;
        for (let i = 0; i < keys.length - 1; i++) {
          const k = keys[i]!;
          if (!(k in target) || typeof target[k] !== "object") {
            target[k] = {};
          }
          target = target[k] as Record<string, unknown>;
        }
        target[keys[keys.length - 1]!] = value;
        await fs.writeFile(configPath, JSON.stringify(cfg, null, 2));
        console.log("Updated", key);
        return;
      }
      console.log(JSON.stringify(cfg, null, 2));
    });
}
