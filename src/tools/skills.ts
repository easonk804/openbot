import fs from "node:fs/promises";
import path from "node:path";
import type { ToolDef } from "./index.js";

type SkillsState = {
  enabled: string[];
};

const DEFAULT_STATE: SkillsState = { enabled: [] };
const DEFAULT_SKILLS_DIR = path.join(process.cwd(), "skills");
const DEFAULT_STATE_PATH = path.join(process.cwd(), "state", "skills-enabled.json");

function normalizeSkillName(name: string): string {
  return name.trim().toLowerCase();
}

function resolveSkillsDir(params: Record<string, unknown>): string {
  const value = params.skillsDir;
  return typeof value === "string" && value.trim() ? path.resolve(value.trim()) : DEFAULT_SKILLS_DIR;
}

function resolveStatePath(params: Record<string, unknown>): string {
  const value = params.statePath;
  return typeof value === "string" && value.trim() ? path.resolve(value.trim()) : DEFAULT_STATE_PATH;
}

async function listAvailableSkills(skillsDir: string): Promise<string[]> {
  await fs.mkdir(skillsDir, { recursive: true });
  const entries = await fs.readdir(skillsDir, { withFileTypes: true }).catch(() => []);
  const names = entries
    .filter((entry) => entry.isFile() && /\.(md|txt|skill)$/i.test(entry.name))
    .map((entry) => normalizeSkillName(entry.name.replace(/\.(md|txt|skill)$/i, "")))
    .filter(Boolean);
  return Array.from(new Set(names)).sort();
}

async function readSkillContent(skillsDir: string, skillName: string): Promise<string | null> {
  const candidates = [
    path.join(skillsDir, `${skillName}.md`),
    path.join(skillsDir, `${skillName}.txt`),
    path.join(skillsDir, `${skillName}.skill`),
  ];
  for (const filePath of candidates) {
    const raw = await fs.readFile(filePath, "utf-8").catch(() => "");
    if (raw.trim()) return raw;
  }
  return null;
}

async function readState(statePath: string): Promise<SkillsState> {
  const raw = await fs.readFile(statePath, "utf-8").catch(() => "");
  if (!raw.trim()) return structuredClone(DEFAULT_STATE);
  try {
    const parsed = JSON.parse(raw) as Partial<SkillsState>;
    const enabled = Array.isArray(parsed.enabled)
      ? parsed.enabled.map((x) => normalizeSkillName(String(x))).filter(Boolean)
      : [];
    return { enabled: Array.from(new Set(enabled)) };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

async function saveState(statePath: string, state: SkillsState): Promise<void> {
  await fs.mkdir(path.dirname(statePath), { recursive: true });
  await fs.writeFile(statePath, JSON.stringify(state, null, 2), "utf-8");
}

export const skillsTool: ToolDef = {
  name: "skills",
  schema: {
    name: "skills",
    description: "Manage local skills: list, enable, disable, and run a skill",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["list", "enable", "disable", "run"],
          description: "Operation to perform",
        },
        name: { type: "string", description: "Skill name for enable/disable/run" },
        input: { type: "string", description: "Optional input text for run" },
        skillsDir: { type: "string", description: "Optional override for skills directory" },
        statePath: { type: "string", description: "Optional override for state file path" },
      },
    },
  },
  async handler(_ctx, params) {
    const action = String(params.action ?? "list").trim().toLowerCase();
    const skillsDir = resolveSkillsDir(params);
    const statePath = resolveStatePath(params);
    const state = await readState(statePath);
    const available = await listAvailableSkills(skillsDir);

    if (action === "list") {
      return {
        available,
        enabled: state.enabled.filter((name) => available.includes(name)),
      };
    }

    const name = normalizeSkillName(String(params.name ?? ""));
    if (!name) {
      return { error: "name is required for this action" };
    }

    if (action === "enable") {
      if (!available.includes(name)) {
        return { error: `skill not found: ${name}` };
      }
      const next = Array.from(new Set([...state.enabled, name])).sort();
      await saveState(statePath, { enabled: next });
      return { ok: true, action: "enable", name, enabled: next };
    }

    if (action === "disable") {
      const next = state.enabled.filter((x) => x !== name);
      await saveState(statePath, { enabled: next });
      return { ok: true, action: "disable", name, enabled: next };
    }

    if (action === "run") {
      if (!state.enabled.includes(name)) {
        return { error: `skill is not enabled: ${name}` };
      }
      const content = await readSkillContent(skillsDir, name);
      if (!content) {
        return { error: `skill content not found: ${name}` };
      }
      const input = String(params.input ?? "").trim();
      return {
        ok: true,
        action: "run",
        name,
        output: input ? `${content.trim()}\n\nInput:\n${input}` : content.trim(),
      };
    }

    return { error: "action must be list, enable, disable, or run" };
  },
};
