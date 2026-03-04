const logEl = document.getElementById("log");
const statusEl = document.getElementById("status");
const inputEl = document.getElementById("input");

const wsUrl =
  (location.protocol === "https:" ? "wss:" : "ws:") +
  "//" +
  location.host +
  "/ws";

let ws = null;
let reqId = 0;
const pending = {};

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function appendLog(html) {
  if (!logEl) return;
  logEl.innerHTML += html;
  logEl.scrollTop = logEl.scrollHeight;
}

function connect() {
  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    if (statusEl) statusEl.textContent = "Connected";
    ws.send(
      JSON.stringify({
        type: "connect",
        clientId: `web-${Date.now()}`,
      }),
    );
  };

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);

    if (msg.type === "res" && msg.id !== "-") {
      const cb = pending[msg.id];
      if (cb) {
        cb(msg);
        delete pending[msg.id];
      }
    }

    if (msg.type === "event") {
      if (msg.event === "agentChunk" && msg.payload?.text) {
        appendLog(escapeHtml(msg.payload.text));
      }
      if (msg.event === "agentDone") {
        if (statusEl) statusEl.textContent = "Ready";
        appendLog("<br />");
      }
    }
  };

  ws.onclose = () => {
    if (statusEl) statusEl.textContent = "Disconnected, reconnecting...";
    setTimeout(connect, 2000);
  };

  ws.onerror = () => {
    if (statusEl) statusEl.textContent = "WebSocket error";
  };
}

connect();

if (inputEl) {
  inputEl.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !ws || ws.readyState !== 1) return;

    const text = inputEl.value.trim();
    if (!text) return;

    inputEl.value = "";
    appendLog(`<div><strong>You:</strong> ${escapeHtml(text)}</div><div><strong>Bot:</strong> `);

    const id = `req-${++reqId}`;
    ws.send(
      JSON.stringify({
        type: "req",
        id,
        method: "agent",
        params: { message: text },
      }),
    );

    pending[id] = (res) => {
      if (!res.ok) {
        appendLog(`</div><div><em>Error: ${escapeHtml(res.error || "")}</em></div>`);
      } else if (statusEl) {
        statusEl.textContent = "Ready";
      }
    };
  });
}
