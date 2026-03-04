/**
 * WebChat app: WS connect, send message, stream reply (execution doc §4.7).
 */

const statusEl = document.getElementById("status")!;
const logEl = document.getElementById("log")!;
const inputEl = document.getElementById("input") as HTMLInputElement;

const wsUrl = (location.protocol === "https:" ? "wss:" : "ws:") + "//" + location.host + "/ws";
let ws: WebSocket | null = null;
let reqId = 0;
const pending: Record<string, (res: { ok: boolean; error?: string }) => void> = {};

function connect(): void {
  ws = new WebSocket(wsUrl);
  ws.onopen = () => {
    ws!.send(JSON.stringify({ type: "connect", clientId: "web-" + Date.now() }));
  };
  ws.onmessage = (e: MessageEvent) => {
    const msg = JSON.parse(e.data as string);
    if (msg.type === "res" && msg.id !== "-") {
      const cb = pending[msg.id];
      if (cb) {
        cb({ ok: msg.ok, error: msg.error });
        delete pending[msg.id];
      }
    }
    if (msg.type === "event") {
      if (msg.event === "agentChunk" && msg.payload?.text) {
        logEl.innerHTML += escapeHtml(msg.payload.text);
      }
      if (msg.event === "agentDone") {
        statusEl.textContent = "Ready";
      }
    }
  };
  ws.onclose = () => {
    statusEl.textContent = "Disconnected";
    setTimeout(connect, 2000);
  };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

inputEl.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !ws || ws.readyState !== 1) return;
  const text = inputEl.value.trim();
  if (!text) return;
  inputEl.value = "";
  logEl.innerHTML += "<br/><strong>You:</strong> " + escapeHtml(text) + "<br/>";
  const id = "req-" + ++reqId;
  ws.send(JSON.stringify({ type: "req", id, method: "agent", params: { message: text } }));
  pending[id] = (res) => {
    if (res.ok) statusEl.textContent = "Ready";
    else logEl.innerHTML += "<br/><em>Error: " + escapeHtml(res.error || "") + "</em><br/>";
  };
});

connect();
