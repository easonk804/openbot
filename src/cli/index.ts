/**
 * CLI entry (execution doc §4.6): gateway, agent, send, config, onboard, doctor.
 */

import { Command } from "commander";
import { registerGateway } from "./commands/gateway.js";
import { registerAgent } from "./commands/agent.js";
import { registerSend } from "./commands/send.js";
import { registerConfig } from "./commands/config.js";
import { registerOnboard } from "./commands/onboard.js";
import { registerDoctor } from "./commands/doctor.js";
import { registerPairing } from "./commands/pairing.js";

const program = new Command();

program.name("openbot").description("OpenClaw distilled — gateway + multi-channel assistant").version("0.1.0");

registerGateway(program);
registerAgent(program);
registerSend(program);
registerConfig(program);
registerOnboard(program);
registerDoctor(program);
registerPairing(program);

program.parse();
