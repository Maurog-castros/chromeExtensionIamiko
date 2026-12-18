import test from "node:test";
import assert from "node:assert/strict";
import { complete } from "../background/completion.js";

function stream(t, parts, end = true) {
  let cancelled = false;
  t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(new TextEncoder().encode(part));
      if (end) controller.close();
    },
    cancel() { cancelled = true; }
  })));
  return () => cancelled;
}

test("un mensaje fragmentado termina sin esperar el cierre del servidor", async t => {
  const cancelled = stream(t, ['da','ta: {"choices":[{"delta":{"content":"Sí"}}]}\r\n\r\ndata: [DO','NE]\n\n'], false);
  const result = await complete("test", {}, () => {}, 500);
  assert.equal(result.content, "Sí");
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(cancelled());
});

test("corta una conexión sin cabeceras", async t => {
  let signal;
  t.mock.method(globalThis, "fetch", (_, opts) => {
    signal = opts.signal;
    return new Promise(() => {});
  });
  await assert.rejects(complete("test", {}, () => {}, 30), /dejó de responder/);
  assert.ok(signal.aborted);
});

test("corta un stream detenido tras texto parcial", async t => {
  stream(t, ['data: {"choices":[{"delta":{"content":"Hola"}}]}\n\n'], false);
  await assert.rejects(complete("test", {}, () => {}, 30), /dejó de responder/);
});

for (const [name, frame, error] of [
  ["error de API", '{"error":{}}', /informó un error/],
  ["respuesta vacía", "[DONE]", /vacía/],
  ["JSON inválido", "{", /datos incompletos/],
  ["acción truncada", '{"choices":[{"delta":{"tool_calls":[{"id":"a","function":{"name":"click","arguments":"{"}}]}}]}', /perdió la conexión/],
  ["límite de tokens", '{"choices":[{"finish_reason":"length"}]}', /interrumpió/]
]) test(name, async t => {
  stream(t, ["data: "+frame+"\n\n"]);
  await assert.rejects(complete("test", {}, () => {}), error);
});
