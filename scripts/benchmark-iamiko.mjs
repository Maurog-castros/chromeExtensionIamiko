import { complete } from "../background/completion.js";
import { DEFAULT_SETTINGS, TOOL_DEFINITIONS } from "../shared/protocol.js";

const token = process.env.IAMIKO_TOKEN;
if (!token) throw new Error("Falta IAMIKO_TOKEN");
const durations = [];
for (let i = 1; i <= 5; i++) {
  const start = performance.now();
  let first;
  try {
    const result = await complete(DEFAULT_SETTINGS.baseUrl + "/chat/completions", {
      method:"POST", redirect:"error",
      headers:{"Content-Type":"application/json","X-Iamiko-Token":token},
      body:JSON.stringify({
        model:DEFAULT_SETTINGS.model, stream:true, temperature:0.2,
        messages:[{role:"user",content:"Responde solamente OK para la prueba " + i}],
        tools:TOOL_DEFINITIONS, tool_choice:"auto"
      })
    }, () => { first ??= performance.now(); });
    const total = Math.round(performance.now() - start);
    if (result.tool_calls || result.content.trim() !== "OK") throw new Error("Respuesta distinta de OK");
    durations.push(total);
    console.log({i, firstMs:Math.round(first-start), totalMs:total});
  } catch (error) {
    console.error(i, error.message, Math.round(performance.now()-start), "ms");
    process.exitCode = 1;
    if (/401|403|429/.test(error.message)) break;
  }
}
durations.sort((a,b) => a-b);
console.log({success:durations.length, medianMs:durations.length===5 ? durations[2] : null});
