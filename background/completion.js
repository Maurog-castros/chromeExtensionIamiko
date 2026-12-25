import { idleWatchdog, TimeoutReason } from "../shared/dsh-timeout.js";
import { mergeToolCallDelta, TOOL_DEFINITIONS } from "../shared/protocol.js";

export async function complete(url, options, onText, idleMs = 25000) {
  const guard = idleWatchdog(options.signal, idleMs, "IAMIKO_IDLE");
  let reader;
  try {
    const response = await guard.next({next: () => fetch(url, {...options, signal:guard.signal})});
    if (!response.ok) throw Object.assign(new Error("API IAmiko (" + response.status + ")"), {status:response.status});
    if (!response.body) throw new Error("La API no devolvió una respuesta legible.");
    reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    const source = {next: async () => {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done || buffer || !/^(:[^\n]*\r?\n)+\s*$/.test(chunk.value)) return chunk;
      }
    }};
    const calls = [];
    let content = "", buffer = "", finished = false;
    while (!finished) {
      const {value, done} = await guard.next(source);
      buffer += value || "";
      const lines = buffer.split("\n");
      buffer = done ? "" : lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        if (data === "[DONE]") { finished = true; break; }
        let frame;
        try { frame = JSON.parse(data); }
        catch { throw new Error("La API devolvió datos incompletos."); }
        if (frame.error) throw new Error("IAmiko informó un error al generar la respuesta.");
        const choice = frame.choices?.[0];
        if (!choice) continue;
        const delta = choice.delta;
        if (delta?.content) {
          content += delta.content;
          onText(delta.content);
        }
        if (delta?.tool_calls) mergeToolCallDelta(calls, delta.tool_calls);
        if (choice.finish_reason) {
          if (!["stop","tool_calls"].includes(choice.finish_reason))
            throw new Error("La respuesta se interrumpió antes de terminar.");
          finished = true;
          break;
        }
      }
      if (done && !finished) throw new Error("Se perdió la conexión antes de terminar la respuesta.");
    }
    if (!calls.length && !content.trim()) throw new Error("IAmiko devolvió una respuesta vacía.");
    for (const call of calls) {
      const tool = TOOL_DEFINITIONS.find(t => t.function.name === call?.function.name);
      let args;
      try { args = JSON.parse(call?.function.arguments || "{}"); }
      catch { throw new Error("La acción llegó incompleta."); }
      if (!call?.id || !tool || !args || typeof args !== "object" || Array.isArray(args) ||
          tool.function.parameters.required?.some(key => typeof args[key] !== "string"))
        throw new Error("La acción no es válida.");
    }
    return {role:"assistant",content:content || null,...(calls.length ? {tool_calls:calls} : {})};
  } catch (error) {
    if (guard.signal.reason instanceof TimeoutReason)
      throw new Error("IAmiko dejó de responder. Revisa la página antes de volver a intentarlo.");
    throw error;
  } finally {
    guard.dispose();
    reader?.cancel().catch(() => {});
  }
}
