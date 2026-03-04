import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { browserTool } from "./browser.js";

let server: Server;
let baseUrl = "";

beforeAll(async () => {
  server = createServer((_, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`
      <html>
        <head><title>Test Page</title></head>
        <body>
          <h1 class="title">Hello Browser</h1>
          <a href="https://example.com/a">A Link</a>
          <a href="/relative">Relative</a>
          <p class="desc">Paragraph text</p>
          <ul class="items">
            <li>Item 1</li>
            <li>Item 2</li>
            <li>Item 3</li>
            <li>Item 4</li>
            <li>Item 5</li>
          </ul>
        </body>
      </html>
    `);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("server not listening");
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

describe("browser tool", () => {
  it("returns links in links action", async () => {
    const result = (await browserTool.handler(
      { sessionKey: "agent:main:test" },
      { action: "links", url: baseUrl, limit: 5 },
    )) as { links: Array<{ href: string; text: string }> };

    expect(result.links.length).toBeGreaterThanOrEqual(2);
    expect(result.links[0]?.href).toContain("example.com");
  });

  it("returns selector text in select action", async () => {
    const result = (await browserTool.handler(
      { sessionKey: "agent:main:test" },
      { action: "select", url: baseUrl, selector: ".title" },
    )) as { matches: string[] };

    expect(result.matches[0]).toBe("Hello Browser");
  });

  it("returns metadata in head action", async () => {
    const result = (await browserTool.handler(
      { sessionKey: "agent:main:test" },
      { action: "head", url: baseUrl },
    )) as { status: number; contentType: string };

    expect(result.status).toBe(200);
    expect(result.contentType).toContain("text/html");
  });

  it("returns paginated results in paginate action", async () => {
    const result = (await browserTool.handler(
      { sessionKey: "agent:main:test" },
      { action: "paginate", url: baseUrl, selector: "ul.items li", page: 1, limit: 3 },
    )) as { matches: string[]; total: number; page: number; hasMore: boolean };

    expect(result.page).toBe(1);
    expect(result.total).toBe(5);
    expect(result.matches).toEqual(["Item 1", "Item 2", "Item 3"]);
    expect(result.hasMore).toBe(true);
  });

  it("returns second page in paginate action", async () => {
    const result = (await browserTool.handler(
      { sessionKey: "agent:main:test" },
      { action: "paginate", url: baseUrl, selector: "ul.items li", page: 2, limit: 3 },
    )) as { matches: string[]; total: number; page: number; hasMore: boolean };

    expect(result.page).toBe(2);
    expect(result.total).toBe(5);
    expect(result.matches).toEqual(["Item 4", "Item 5"]);
    expect(result.hasMore).toBe(false);
  });
});
