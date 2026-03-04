/**
 * Browser tool: fetch URL and extract main content (fetch + Readability). Execution doc §4.5.
 * Enhanced with retry strategy and pagination support.
 */

import type { ToolDef } from "./index.js";

type FetchOptions = {
  retries?: number;
  timeoutMs?: number;
  retryDelayMs?: number;
};

async function fetchWithRetry(
  url: string,
  options: FetchOptions = {},
): Promise<{ ok: boolean; status?: number; error?: string; text?: string; headers?: Headers }> {
  const retries = Math.min(Math.max(options.retries ?? 2, 0), 5);
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 15_000, 5_000), 60_000);
  const retryDelayMs = Math.min(Math.max(options.retryDelayMs ?? 500, 100), 5_000);

  let lastError = "";
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "OpenBot/1.0" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        return { ok: true, status: res.status, text: await res.text(), headers: res.headers };
      }
      // For 4xx errors, don't retry
      if (res.status >= 400 && res.status < 500) {
        return { ok: false, status: res.status, error: `HTTP ${res.status}` };
      }
      // For 5xx or other errors, retry
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = String((err as Error).message || err);
    }
    if (i < retries) {
      await new Promise((r) => setTimeout(r, retryDelayMs * (i + 1)));
    }
  }
  return { ok: false, error: lastError };
}

export const browserTool: ToolDef = {
  name: "browser",
  schema: {
    name: "browser",
    description: "Fetch and operate on a page (read, links, select, head, paginate)",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["read", "links", "select", "head", "paginate"],
          description: "Operation to perform",
        },
        url: { type: "string", description: "URL to fetch" },
        selector: { type: "string", description: "CSS selector (for select/paginate action)" },
        limit: { type: "number", description: "Result limit (max 200)" },
        page: { type: "number", description: "Page number for pagination (1-based)" },
        retries: { type: "number", description: "Retry attempts (0-5, default 2)" },
      },
      required: ["url"],
    },
  },
  async handler(_ctx, params) {
    const action = String(params.action ?? "read").trim().toLowerCase();
    const url = String(params.url ?? "").trim();
    if (!url || !url.startsWith("http")) {
      return { error: "Invalid URL" };
    }
    const retries = Math.min(Math.max(Number(params.retries) || 2, 0), 5);
    const res = await fetchWithRetry(url, { retries });
    if (!res.ok) return { error: res.error ?? "Fetch failed" };
    if (action === "head") {
      return {
        action,
        url,
        status: res.status,
        contentType: res.headers?.get("content-type") ?? "",
      };
    }

    const html = res.text ?? "";
    const { parseHTML } = await import("linkedom");
    const { document } = parseHTML(html);
    const limit = Math.min(Math.max(Number(params.limit) || 20, 1), 200);

    if (action === "links") {
      const anchors = Array.from(document.querySelectorAll("a"));
      return {
        action,
        url,
        links: anchors.slice(0, limit).map((a) => ({
          href: a.getAttribute("href") ?? "",
          text: (a.textContent ?? "").trim(),
        })),
      };
    }

    if (action === "select") {
      const selector = String(params.selector ?? "").trim();
      if (!selector) return { error: "selector is required for select action" };
      const nodes = Array.from(document.querySelectorAll(selector));
      return {
        action,
        url,
        selector,
        matches: nodes.slice(0, limit).map((n) => (n.textContent ?? "").trim()).filter(Boolean),
      };
    }

    if (action === "paginate") {
      const selector = String(params.selector ?? "").trim();
      if (!selector) return { error: "selector is required for paginate action" };
      const page = Math.min(Math.max(Number(params.page) || 1, 1), 100);
      const nodes = Array.from(document.querySelectorAll(selector));
      const pageSize = limit;
      const startIndex = (page - 1) * pageSize;
      const paginated = nodes.slice(startIndex, startIndex + pageSize);
      return {
        action,
        url,
        selector,
        page,
        pageSize,
        total: nodes.length,
        matches: paginated.map((n) => (n.textContent ?? "").trim()).filter(Boolean),
        hasMore: startIndex + pageSize < nodes.length,
      };
    }

    const { Readability } = await import("@mozilla/readability");
    const reader = new Readability(document);
    const article = reader.parse();
    return {
      action: "read",
      url,
      title: article?.title ?? "",
      text: article?.textContent?.slice(0, 8000) ?? "",
    };
  },
};
