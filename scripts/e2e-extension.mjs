import fs from "node:fs/promises";

const port = process.env.IAMIKO_CDP_PORT || "9340";
const tokenFile = process.env.IAMIKO_TOKEN_FILE;
if (!tokenFile) throw new Error("IAMIKO_TOKEN_FILE is required");

const envText = await fs.readFile(tokenFile, "utf8");
const tokenLine = envText.split(/\r?\n/).find((line) => line.startsWith("IAMIKO_TOKEN="));
const token = tokenLine?.slice(tokenLine.indexOf("=") + 1).trim().replace(/^['"]|['"]$/g, "");
if (!token) throw new Error("IAMIKO_TOKEN is missing");

const targets = await fetch(`http://127.0.0.1:${port}/json`).then((response) => response.json());
const panel = targets.find((target) => target.url?.includes("/sidepanel/sidepanel.html"));
const fixture = targets.find((target) => target.url?.includes("/test/fixtures/form.html"));
if (!panel || !fixture) throw new Error("Panel or fixture target not found");

class Cdp {
  constructor(url) {
    this.socket = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
  }

  async open() {
    await new Promise((resolve, reject) => {
      this.socket.addEventListener("open", resolve, { once: true });
      this.socket.addEventListener("error", reject, { once: true });
    });
    this.socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (!message.id) return;
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      message.error ? pending.reject(new Error(message.error.message)) : pending.resolve(message.result);
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || "Evaluation failed");
    return result.result.value;
  }

  close() { this.socket.close(); }
}

const panelCdp = new Cdp(panel.webSocketDebuggerUrl);
const pageCdp = new Cdp(fixture.webSocketDebuggerUrl);
await Promise.all([panelCdp.open(), pageCdp.open()]);
await Promise.all([panelCdp.send("Runtime.enable"), pageCdp.send("Runtime.enable")]);

await panelCdp.evaluate(`chrome.storage.local.set({settings:{baseUrl:"https://ia.iamiko.cl/vscode/v1",model:"auto-vscode",token:${JSON.stringify(token)}},conversation:{messages:[]}})`);
await fetch(`http://127.0.0.1:${port}/json/activate/${fixture.id}`, { method: "PUT" });

await panelCdp.evaluate(`(() => {
  const input = document.querySelector('#prompt');
  input.value = 'Inspecciona esta página. Rellena el campo Nombre del proyecto con Proyecto Aurora y luego presiona Guardar borrador. Antes de cada acción espera mi aprobación.';
  input.dispatchEvent(new Event('input', {bubbles:true}));
  document.querySelector('#composer').requestSubmit();
  return true;
})()`);

const deadline = Date.now() + 90000;
let approvals = 0;
let finalResult = "";
while (Date.now() < deadline) {
  const approval = await panelCdp.evaluate(`(() => {
    const buttons = [...document.querySelectorAll('.approval-card .approve')];
    const button = buttons.find((item) => !item.disabled);
    if (!button) return null;
    const summary = button.closest('.approval-card')?.querySelector('p')?.textContent || '';
    const card = button.closest('.approval-card');
    button.click();
    if (card.isConnected) return false;
    return summary;
  })()`);
  if (approval === false) throw new Error("La solicitud sigue visible tras aprobar");
  if (approval) approvals += 1;

  finalResult = await pageCdp.evaluate(`document.querySelector('#result')?.textContent || ''`);
  if (finalResult === "Guardado: Proyecto Aurora") break;
  await new Promise((resolve) => setTimeout(resolve, 500));
}

const panelState = await panelCdp.evaluate(`({
  status: document.querySelector('#statusText')?.textContent || '',
  messages: [...document.querySelectorAll('.message')].map((node) => node.textContent),
  toolCards: [...document.querySelectorAll('.tool-card')].map((node) => node.textContent),
  approvals: document.querySelectorAll('.approval-card').length,
  errors: [...document.querySelectorAll('.tool-card')].map((node) => node.textContent).filter((text) => text.includes('Error:'))
})`);
const fieldValue = await pageCdp.evaluate(`document.querySelector('#project')?.value || ''`);

console.log(JSON.stringify({
  ok: finalResult === "Guardado: Proyecto Aurora",
  approvals,
  fieldValue,
  finalResult,
  assistantMessages: panelState.messages.filter(Boolean).length,
  messages: panelState.messages.map((text) => text.slice(0, 300)),
  toolCards: panelState.toolCards,
  errors: panelState.errors
}, null, 2));

panelCdp.close();
pageCdp.close();
if (finalResult !== "Guardado: Proyecto Aurora") process.exitCode = 1;
