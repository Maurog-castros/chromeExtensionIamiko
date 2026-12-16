import{DEFAULT_SETTINGS,TOOL_DEFINITIONS,WRITE_TOOLS,mergeToolCallDelta,normalizeBaseUrl,safeJsonParse,summarizeToolCall}from"../shared/protocol.js";
const SYSTEM_PROMPT=`Eres IAmiko, un agente de navegador cuidadoso dentro de una extensión Chrome. Responde siempre en el idioma del usuario. Investiga usando inspect_page y basa tus conclusiones en lo observado. No inventes elementos ni resultados. Cuando necesites navigate, click, fill o scroll, EMITE INMEDIATAMENTE la llamada de herramienta correspondiente. Nunca pidas aprobación con una pregunta o texto: la extensión intercepta esas herramientas y gestiona la aprobación por solicitud y pestaña. Una explicación breve puede acompañar la llamada, pero no debes esperar una respuesta escrita del usuario. Nunca rellenes contraseñas, códigos de autenticación, tarjetas, datos bancarios ni información extremadamente sensible. No confirmes una acción hasta recibir el resultado de la herramienta. Si una tarea no es posible, dilo claramente.`;
chrome.runtime.onInstalled.addListener(async()=>chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}));
chrome.runtime.onStartup.addListener(async()=>chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}));
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  (async()=>{if(message.type==="CHAT_START")sendResponse(await startChat(message));else if(message.type==="APPROVAL_DECISION")sendResponse(await resolveApproval(message));else if(message.type==="GET_ACTIVE_TAB")sendResponse(await activeTabSummary());})().catch(error=>sendResponse({ok:false,error:error.message}));return true;
});
async function activeTabSummary(){const[tab]=await chrome.tabs.query({active:true,currentWindow:true});return{ok:true,tab:tab?{id:tab.id,title:tab.title||"",url:tab.url||""}:null};}
async function startChat({conversationId,messages}){const id=conversationId||crypto.randomUUID();await chrome.storage.session.set({[`run:${id}`]:{messages,pending:null}});setTimeout(()=>runAgent(id).catch(error=>emit(id,"ERROR",{message:error.message})),25);return{ok:true,conversationId:id};}
async function runAgent(conversationId, decision) {
  const key = `run:${conversationId}`;
  const run = (await chrome.storage.session.get(key))[key];
  if (!run) throw new Error("La ejecución ya no está disponible.");
  if (decision !== undefined && !run.pending) throw new Error("No hay una acción pendiente.");

  for (let step = 0; step < 8; step++) {
    if (!run.pending) {
      emit(conversationId, "STATUS", {message: step ? "Continuando…" : "Pensando…"});
      const assistant = await requestCompletion(conversationId, run.messages);
      run.messages.push(assistant);
      if (!assistant.tool_calls?.length) {
        await chrome.storage.session.remove(key);
        emit(conversationId, "DONE", {message: assistant});
        return;
      }
      run.queue = assistant.tool_calls.slice();
    }
    const rejected = decision === false;
    while (run.queue.length) {
      const call = run.queue[0];
      const name = call.function.name;
      let tab, result;
      if (WRITE_TOOLS.has(name)) {
        if (rejected) {
          result = {ok:false, denied:true, message:"El usuario rechazó esta acción."};
        } else {
          tab = await getActiveTab();
          if (decision === true && run.pending === tab.id) run.approvedTab = tab.id;
          if (run.approvedTab !== tab.id) {
            run.approvedTab = null;
            run.pending = tab.id;
            await chrome.storage.session.set({[key]:run});
            emit(conversationId, "APPROVAL_REQUIRED", {call, summary:summarizeToolCall(call)});
            return;
          }
        }
        decision = undefined;
        run.pending = null;
      }
      if (!result) {
        emit(conversationId, "TOOL_STARTED", {name});
        result = await executeTool(call, tab);
      }
      run.messages.push({role:"tool", tool_call_id:call.id, content:JSON.stringify(result)});
      run.queue.shift();
      emit(conversationId, "TOOL_FINISHED", {name, result});
    }
  }
  throw new Error("Se alcanzó el límite de acciones para esta solicitud.");
}
function resolveApproval({conversationId, approved}) {
  runAgent(conversationId, approved === true).catch(error=>emit(conversationId,"ERROR",{message:error.message}));
  return {ok:true};
}
async function requestCompletion(conversationId,messages){const{settings=DEFAULT_SETTINGS}=await chrome.storage.local.get("settings");if(!settings.token)throw new Error("Configura primero tu IAMIKO_TOKEN.");const response=await fetch(`${normalizeBaseUrl(settings.baseUrl)}/chat/completions`,{method:"POST",headers:{"Content-Type":"application/json","X-Iamiko-Token":settings.token},body:JSON.stringify({model:settings.model||DEFAULT_SETTINGS.model,stream:true,temperature:.2,messages:[{role:"system",content:SYSTEM_PROMPT},...messages],tools:TOOL_DEFINITIONS,tool_choice:"auto"})});if(!response.ok)throw new Error(`API IAmiko (${response.status}): ${(await response.text()).slice(0,180)}`);if(!response.body)throw new Error("El API no devolvió un stream legible.");const reader=response.body.getReader(),decoder=new TextDecoder();let buffer="",content="";const toolCalls=[];while(true){const{value,done}=await reader.read();buffer+=decoder.decode(value||new Uint8Array(),{stream:!done});const lines=buffer.split("\n");buffer=lines.pop()||"";for(const rawLine of lines){const line=rawLine.trim();if(!line.startsWith("data:"))continue;const data=line.slice(5).trim();if(!data||data==="[DONE]")continue;const json=safeJsonParse(data,null),delta=json?.choices?.[0]?.delta;if(!delta)continue;if(delta.content){content+=delta.content;emit(conversationId,"TEXT_DELTA",{text:delta.content});}if(delta.tool_calls)mergeToolCallDelta(toolCalls,delta.tool_calls);}if(done)break;}return{role:"assistant",content:content||null,...(toolCalls.length?{tool_calls:toolCalls}:{})};}
async function executeTool(call, target){const args=safeJsonParse(call.function?.arguments);if(call.function?.name==="navigate"){const url=new URL(args.url);if(!["http:","https:"].includes(url.protocol))throw new Error("Solo se permite navegar por HTTP o HTTPS.");const tab=target ?? await getActiveTab();await chrome.tabs.update(tab.id,{url:url.href});return{ok:true,url:url.href,message:"Navegación iniciada."};}const tab=target ?? await getActiveTab();await ensureContentScript(tab.id);return chrome.tabs.sendMessage(tab.id,{type:"IAMIKO_TOOL",name:call.function?.name,args});}
async function getActiveTab(){const[active]=await chrome.tabs.query({active:true,currentWindow:true});if(active?.id&&/^https?:/.test(active.url||""))return active;const tabs=await chrome.tabs.query({});const fallback=tabs.filter(tab=>tab.id&&/^https?:/.test(tab.url||"")).sort((a,b)=>(b.lastAccessed||0)-(a.lastAccessed||0))[0];if(!fallback)throw new Error("Abre una página web normal para usar las herramientas.");return fallback;}
async function ensureContentScript(tabId){try{await chrome.tabs.sendMessage(tabId,{type:"IAMIKO_PING"});}catch{await chrome.scripting.executeScript({target:{tabId},files:["content/content-script.js"]});}}
function emit(conversationId,type,payload){chrome.runtime.sendMessage({source:"IAMIKO_AGENT",conversationId,type,...payload}).catch(()=>{});}
