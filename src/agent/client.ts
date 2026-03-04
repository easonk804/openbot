/**
 * Agent client: call external Agent (HTTP), support tools + tool-call loop. Execution doc §4.5.
 */

import type { SessionMessage } from "../session/store.js";
import type { ToolContext } from "../tools/index.js";
import { toolsToOpenAI, invokeTool } from "../tools/invoke.js";

export type AgentInput = {
  session: { id: string; messages: SessionMessage[] };
  tools?: unknown[];
  config?: Record<string, unknown>;
};

export type AgentChunk = { type: "agentChunk"; text?: string; delta?: string };

export type AgentDone = {
  type: "agentDone";
  text?: string;
  toolCalls?: Array<{ id?: string; name: string; arguments?: string }>;
};

export type AgentOutputEvent = AgentChunk | AgentDone;

export type ToolInvoker = (
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext,
) => Promise<unknown>;

export type AgentClient = {
  run(
    input: AgentInput,
    onChunk: (chunk: AgentChunk) => void,
    onDone: (done: AgentDone) => void,
    toolContext?: ToolContext,
    toolInvoker?: ToolInvoker,
  ): Promise<void>;
};

type OpenAIMessage =
  | { role: "user" | "assistant" | "system"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }> }
  | { role: "tool"; tool_call_id: string; content: string };

/**
 * HTTP agent client with tool-call loop.
 */
export function createHttpAgentClient(params: {
  baseUrl?: string | null;
  apiKey?: string | null;
  model?: string;
}) {
  const baseUrl = (params.baseUrl ?? "https://api.openai.com/v1").replace(/\/$/, "");
  const apiKey = params.apiKey ?? process.env.OPENAI_API_KEY ?? "";
  const model = params.model ?? "gpt-4o-mini";

  return {
    async run(
      input: AgentInput,
      onChunk: (chunk: AgentChunk) => void,
      onDone: (done: AgentDone) => void,
      toolContext?: ToolContext,
      toolInvoker?: ToolInvoker,
    ): Promise<void> {
      const { getToolsForAgent } = await import("../tools/invoke.js");
      const toolDefs = getToolsForAgent();
      const tools = toolsToOpenAI(toolDefs);
      const ctx = toolContext ?? { sessionKey: input.session.id };
      const invoker = toolInvoker ?? (async (n, a) => invokeTool(n, a, ctx));

      let messages: OpenAIMessage[] = input.session.messages.map((m) => ({
        role: m.role as "user" | "assistant" | "system",
        content: (m as { content: string }).content,
      }));

      const maxToolRounds = 5;
      for (let round = 0; round < maxToolRounds; round++) {
        const body: Record<string, unknown> = {
          model,
          messages,
          stream: true,
        };
        if (tools.length > 0) body.tools = tools;

        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          const err = await res.text();
          throw new Error(`Agent HTTP ${res.status}: ${err}`);
        }

        const reader = res.body?.getReader();
        if (!reader) throw new Error("No response body");

        const dec = new TextDecoder();
        let buffer = "";
        let fullText = "";
        const toolCallsAcc = new Map<number, { id: string; name: string; args: string }>();

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += dec.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            const trimmed = line.replace(/^data: /, "").trim();
            if (trimmed === "[DONE]" || !trimmed) continue;
            try {
              const data = JSON.parse(trimmed) as {
                choices?: Array<{
                  delta?: { content?: string; tool_calls?: Array<{ index: number; id?: string; function?: { name?: string; arguments?: string } }> };
                  finish_reason?: string;
                }>;
              };
              const choice = data.choices?.[0];
              if (!choice) continue;
              const delta = choice.delta;
              if (delta?.content) {
                fullText += delta.content;
                onChunk({ type: "agentChunk", text: delta.content, delta: delta.content });
              }
              for (const tc of delta?.tool_calls ?? []) {
                const idx = tc.index;
                const acc = toolCallsAcc.get(idx) ?? { id: tc.id ?? `call_${idx}`, name: "", args: "" };
                if (tc.id) acc.id = tc.id;
                if (tc.function?.name) acc.name = tc.function.name;
                if (tc.function?.arguments) acc.args += tc.function.arguments;
                toolCallsAcc.set(idx, acc);
              }
            } catch {
              /* ignore */
            }
          }
        }

        const toolCalls = Array.from(toolCallsAcc.entries())
          .sort(([a], [b]) => a - b)
          .map(([, v]) => v)
          .filter((v) => v.name);

        if (toolCalls.length === 0) {
          onDone({ type: "agentDone", text: fullText });
          return;
        }

        messages.push({
          role: "assistant",
          content: fullText || null,
          tool_calls: toolCalls.map((t) => ({
            id: t.id,
            function: { name: t.name, arguments: t.args },
          })),
        });

        for (const tc of toolCalls) {
          let args: Record<string, unknown> = {};
          try {
            if (tc.args) args = JSON.parse(tc.args) as Record<string, unknown>;
          } catch {
            args = { raw: tc.args };
          }
          const result = await invoker(tc.name, args, ctx);
          messages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: JSON.stringify(result),
          });
        }
      }
      onDone({ type: "agentDone", text: "(max tool rounds reached)" });
    },
  } satisfies { run: AgentClient["run"] };
}
