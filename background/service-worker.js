import "./local-update.js";
import { complete } from "./completion.js";
import{DEFAULT_SETTINGS,TOOL_DEFINITIONS,WRITE_TOOLS,normalizeBaseUrl,safeJsonParse,summarizeToolCall}from"../shared/protocol.js";
const MAX_ROUNDS = 24;
const SYSTEM_PROMPT=`Eres IAmiko, un agente de navegador cuidadoso dentro de una extensión Chrome. Responde siempre en el idioma del usuario. Investiga usando inspect_page y basa tus conclusiones en lo observado. No inventes elementos ni resultados. Cuando necesites navigate, click, fill o scroll, EMITE INMEDIATAMENTE la llamada de herramienta correspondiente. Nunca pidas aprobación con una pregunta o texto: la extensión intercepta esas herramientas y gestiona la aprobación una sola vez por chat y pestaña durante la sesión de Chrome. Una explicación breve puede acompañar la llamada, pero no debes esperar una respuesta escrita del usuario. Nunca rellenes contraseñas, códigos de autenticación, tarjetas, datos bancarios ni información extremadamente sensible. Un clic solo confirma que se pulsó un control. Verifica el efecto mediante avisos nuevos de la página o inspect_page. No repitas un borrado sin confirmación del resultado. Si el estado es incierto, detente y explícalo. Si una tarea no es posible, dilo claramente.`;
chrome.runtime.onInstalled.addListener(async()=>chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}));
chrome.runtime.onStartup.addListener(async()=>chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}));
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{
  (async()=>{if(message.type==="CHAT_START")sendResponse(await startChat(message));else if(message.type==="APPROVAL_DECISION")sendResponse(await resolveApproval(message));else if(message.type==="GET_ACTIVE_TAB")sendResponse(await activeTabSummary());})().catch(error=>sendResponse({ok:false,error:error.message}));return true;
});
async function activeTabSummary(){const[tab]=await chrome.tabs.query({active:true,currentWindow:true});return{ok:true,tab:tab?{id:tab.id,title:tab.title||"",url:tab.url||""}:null};}
async function startChat({conversationId,chatId,messages}){const id=conversationId||crypto.randomUUID();await chrome.storage.session.set({[`run:${id}`]:{messages,chatId:chatId || id,pending:null}});setTimeout(()=>runAgent(id).catch(error=>failRun(id,error)),25);return{ok:true,conversationId:id};}
function failRun(id, error) {
  emit(id,"ERROR",{message:error.message});
  chrome.storage.session.remove("run:"+id).catch(console.error);
}
async function runAgent(conversationId, decision) {
  const key = `run:${conversationId}`;
  const run = (await chrome.storage.session.get(key))[key];
  if (!run) throw new Error("La ejecución ya no está disponible.");
  if (decision !== undefined && !run.pending) throw new Error("No hay una acción pendiente.");

  const onPermissionChange = (changes, area) => {
    if (area === "session" && run.permission && Object.hasOwn(changes, run.permission)
        && changes[run.permission].newValue !== true) run.authorized = false;
  };
  chrome.storage.onChanged.addListener(onPermissionChange);
  try {
    await continueRun(conversationId, key, run, decision);
  } finally {
    chrome.storage.onChanged.removeListener(onPermissionChange);
  }
}

async function continueRun(conversationId, key, run, decision) {
  while (run.pending || (run.steps || 0) < MAX_ROUNDS) {
    if (!run.pending) {
      emit(conversationId, "STATUS", {message: run.steps ? `Paso ${run.steps+1} de ${MAX_ROUNDS}…` : "Pensando…"});
      run.steps = (run.steps || 0) + 1;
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
      let result;
      // Keep reads and writes on the same page even if Chrome changes focus.
      run.tabId ??= (await getActiveTab()).id;
      const tab = await chrome.tabs.get(run.tabId);
      if (!/^https?:/.test(tab.url || "")) throw new Error("La pestaña original ya no está disponible.");
      if (WRITE_TOOLS.has(name)) {
        if (rejected) {
          result = {ok:false, denied:true, message:"El usuario rechazó esta acción."};
        } else {
          run.permission ??= `approval:${run.chatId}:${run.tabId}`;
          if (decision === true && run.pending === run.tabId) {
            await chrome.storage.session.set({[run.permission]:true});
            run.authorized = true;
          } else if (run.authorized === undefined) {
            run.authorized = (await chrome.storage.session.get(run.permission))[run.permission] === true;
          }
          if (!run.authorized) {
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
        const panel = await chrome.runtime.sendMessage({source:"IAMIKO_AGENT", conversationId, type:"RUN_ACTIVE"});
        if (!panel?.active) throw new Error("La solicitud ya no está activa.");
        emit(conversationId, "TOOL_STARTED", {name});
        if (WRITE_TOOLS.has(name) && !run.authorized) throw new Error("Se revocó el permiso de este chat.");
        result = await executeTool(call, tab, run);
        if (result?.destructive) run.destructiveClick = true;
        if (result?.notice) emit(conversationId, "PAGE_NOTICE", {text:result.notice});
        if (result?.repeatBlocked) {
          for (const pending of run.queue) {
            run.messages.push({role:"tool",tool_call_id:pending.id,content:JSON.stringify({ok:false,message:"Acción omitida para evitar repetir un borrado."})});
          }
          return finishWithSummary(conversationId, key, run, "Se evitó repetir un borrado.");
        }
      }
      run.messages.push({role:"tool", tool_call_id:call.id, content:JSON.stringify(result)});
      run.queue.shift();
      emit(conversationId, "TOOL_FINISHED", {name, result});
    }
  }
  return finishWithSummary(conversationId, key, run, "La tarea llegó a 24 rondas.");
}

async function finishWithSummary(id, key, run, reason) {
  emit(id, "STATUS", {message:"Revisando el resultado…"});
  let content = reason + " No pude verificar el resultado final. Revisa la página antes de repetir una acción.";
  try {
    const summary = await requestCompletion(id, run.messages, reason);
    if (!summary.tool_calls?.length && summary.content) content = reason + " " + summary.content;
  } catch (error) {
    console.warn("No se pudo resumir la tarea", error.name);
  }
  await chrome.storage.session.remove(key);
  emit(id, "DONE", {message:{role:"assistant",content}});
}
function resolveApproval({conversationId, approved}) {
  runAgent(conversationId, approved === true).catch(error=>failRun(conversationId,error));
  return {ok:true};
}
async function requestCompletion(conversationId, messages, stopReason) {
  const {settings=DEFAULT_SETTINGS}=await chrome.storage.local.get("settings");
  if (!settings.token) throw new Error("Configura primero tu IAMIKO_TOKEN.");
  const prompt = stopReason
    ? stopReason + " No puedes ejecutar más acciones. Resume en español solo lo comprobado y lo pendiente. No afirmes que algo se eliminó por un clic sin evidencia del resultado."
    : SYSTEM_PROMPT;
  return complete(`${normalizeBaseUrl(settings.baseUrl)}/chat/completions`, {
    method:"POST", headers:{"Content-Type":"application/json","X-Iamiko-Token":settings.token},
    body:JSON.stringify({model:settings.model||DEFAULT_SETTINGS.model,stream:true,temperature:.2,
      messages:[{role:"system",content:prompt},...messages],
      ...(stopReason ? {} : {tools:TOOL_DEFINITIONS,tool_choice:"auto"})})
  }, text => { if (!stopReason) emit(conversationId,"TEXT_DELTA",{text}); });
}

async function executeTool(call, tab, run) {
  const args=safeJsonParse(call.function.arguments);
  if (call.function.name==="navigate") {
    const url=new URL(args.url);
    if (!["http:","https:"].includes(url.protocol)) throw new Error("Solo se permite navegar por HTTP o HTTPS.");
    await chrome.tabs.update(tab.id,{url:url.href});
    for (let attempt=0; attempt<60; attempt++) {
      await new Promise(resolve=>setTimeout(resolve,200));
      const current=await chrome.tabs.get(tab.id);
      if (current.status==="complete" && !current.pendingUrl) return {ok:true,url:current.url};
    }
    throw new Error("La página sigue cargando. Comprueba su estado antes de continuar.");
  }
  await ensureContentScript(tab.id);
  return chrome.tabs.sendMessage(tab.id,{type:"IAMIKO_TOOL",name:call.function.name,args,blockDelete:!!run.destructiveClick});
}
async function getActiveTab(){const[active]=await chrome.tabs.query({active:true,currentWindow:true});if(active?.id&&/^https?:/.test(active.url||""))return active;const tabs=await chrome.tabs.query({});const fallback=tabs.filter(tab=>tab.id&&/^https?:/.test(tab.url||"")).sort((a,b)=>(b.lastAccessed||0)-(a.lastAccessed||0))[0];if(!fallback)throw new Error("Abre una página web normal para usar las herramientas.");return fallback;}
async function ensureContentScript(tabId){try{await chrome.tabs.sendMessage(tabId,{type:"IAMIKO_PING"});}catch{await chrome.scripting.executeScript({target:{tabId},files:["content/content-script.js"]});}}
function emit(conversationId,type,payload){chrome.runtime.sendMessage({source:"IAMIKO_AGENT",conversationId,type,...payload}).catch(()=>{});}
