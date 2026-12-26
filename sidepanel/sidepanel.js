import{DEFAULT_SETTINGS}from"../shared/protocol.js";import{checkForUpdate}from"./update.js";const state={conversationId:null,messages:[],running:false,streamNode:null};const $=selector=>document.querySelector(selector),messagesEl=$("#messages"),promptEl=$("#prompt");
async function openSettings(){
  const dialog = $("#settingsDialog");
  if(!$("#exportLog")){
    const button=document.createElement("button");
    button.type="button";
    button.id="exportLog";
    button.className="access-button";
    button.textContent="Descargar registro de actividad";
    button.onclick=async()=>{
      const {agentLog=[]}=await chrome.storage.local.get("agentLog");
      const link=document.createElement("a");
      link.href=URL.createObjectURL(new Blob([JSON.stringify(agentLog,null,2)],{type:"application/json"}));
      link.download="iamiko-log.json";
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),10000);
    };
    $("#settingsForm").append(button);
  }
  const {activityFileAvailable}=await chrome.storage.local.get("activityFileAvailable");
  $("#exportLog").textContent=activityFileAvailable===false
    ?"Registro en disco no disponible · Descargar copia"
    :"Descargar registro de actividad";
  const revoke = $("#revokeApproval");
  revoke.hidden = true;
  dialog.showModal();
  if(!current)return;
  const prefix = "approval:"+current.id+":";
  try {
    const keys = Object.keys(await chrome.storage.session.get(null)).filter(key=>key.startsWith(prefix));
    revoke.hidden = !keys.length;
    revoke.onclick = async ()=>{
      try {
        await chrome.storage.session.remove(keys);
        revoke.hidden = true;
      } catch(error){ storageError(error); }
    };
  } catch(error){ storageError(error); }
}
function stopTask(){
  if(!state.running)return;
  const conversationId=state.conversationId;
  saveIntermediate();
  messagesEl.querySelector(".approval-card")?.remove();
  finishRun({role:"assistant",content:"Tarea detenida. Las acciones ya enviadas pueden completarse."});
  chrome.runtime.sendMessage({type:"CHAT_STOP",conversationId}).then(reply=>{
    if(!reply?.ok)throw Error();
  }).catch(()=>appendTool("No se pudo confirmar la detención con el agente.",true));
  promptEl.focus();
}
function bindEvents(){
  $("#stop").addEventListener("click",stopTask);
  $("#composer").addEventListener("submit",async event=>{event.preventDefault();await sendPrompt(promptEl.value);});promptEl.addEventListener("keydown",async event=>{if(event.key==="Enter"&&!event.shiftKey){event.preventDefault();await sendPrompt(promptEl.value);}});promptEl.addEventListener("input",resizePrompt);$("#openSettings").addEventListener("click",openSettings);$("#closeSettings").addEventListener("click",()=>$("#settingsDialog").close());$("#settingsForm").addEventListener("submit",saveSettings);$("#newChat").addEventListener("click",()=>selectChat(null));document.querySelectorAll(".suggestion").forEach(button=>button.addEventListener("click",()=>sendPrompt(button.dataset.prompt)));chrome.runtime.onMessage.addListener(handleAgentEvent);chrome.tabs.onActivated.addListener(refreshTab);chrome.tabs.onUpdated.addListener((tabId,change)=>{if(change.title||change.url||change.status==="complete")refreshTab();});}
async function sendPrompt(rawText){const text=rawText.trim();if(!text||state.running)return;const{settings=DEFAULT_SETTINGS}=await chrome.storage.local.get("settings");if(state.running)return;if(!settings.token && text.toLowerCase()!=="/chess_auto_assist"){$("#settingsDialog").showModal();return;}state.running=true;state.conversationId=crypto.randomUUID();setStatus("Pensando…");promptEl.value="";resizePrompt();state.messages.push({role:"user",content:text});appendMessage("user",text);state.streamNode=null;persistConversation();try{const response=await chrome.runtime.sendMessage({type:"CHAT_START",chatId:current.id,conversationId:state.conversationId,messages:state.messages.slice(-40)});if(!response?.ok)finishWithError(response?.error||"No se pudo iniciar el chat.");}catch(error){finishWithError(error.message);}}
function handleAgentEvent(message,sender,respond){if(message.source!=="IAMIKO_AGENT"||message.conversationId!==state.conversationId)return;if(message.type==="RUN_ACTIVE"){if(state.running)armRecovery();respond({active:state.running});return;}if(message.type==="TEXT_DELTA"){if(!state.streamNode)setStatus("Respondiendo…");armRecovery();state.streamNode||=appendMessage("assistant","");state.streamNode.textContent+=message.text;scrollDown();}else if(message.type==="PLAN")appendTool("Plan de trabajo · "+message.text);else if(message.type==="PAGE_NOTICE")appendTool("Aviso de la página: "+message.text);else if(message.type==="STATUS")setStatus(message.message);else if(message.type==="TOOL_STARTED"){saveIntermediate();setStatus("Usando "+toolLabel(message.name)+"…");appendTool(`Usando ${toolLabel(message.name)}…`);}else if(message.type==="APPROVAL_REQUIRED")showApproval(message);else if(message.type==="DONE")finishRun(message.message);else if(message.type==="ERROR")finishWithError(message.message);}
function showApproval(message){saveIntermediate();setStatus("Esperando tu aprobación");clearTimeout(recoveryTimer);const card=document.createElement("section");card.className="approval-card";const eyebrow=document.createElement("div");eyebrow.className="eyebrow";eyebrow.textContent="Acción solicitada";const summary=document.createElement("p");summary.textContent=message.summary;const actions=document.createElement("div");actions.className="approval-actions";const reject=document.createElement("button");reject.textContent="Rechazar";const approve=document.createElement("button");approve.className="approve";approve.textContent="Aprobar";actions.append(reject,approve);const scope=document.createElement("p");
  scope.textContent="Apruebas una vez para todo este chat en esta pestaña, incluso si cambia el sitio. El permiso dura hasta que reinicies Chrome o lo revoques en Configuración.";
  card.append(eyebrow,summary,scope,actions);messagesEl.append(card);scrollDown();
  const {conversationId}=message;
  const decide=async approved=>{
    if(!card.isConnected || state.conversationId!==conversationId)return;
    card.remove();
    setStatus(approved?"Ejecutando acción…":"Continuando sin ejecutar…");
    try{
      const response=await chrome.runtime.sendMessage({type:"APPROVAL_DECISION",conversationId,approved});
      if(!response?.ok)throw new Error(response?.error||"No se pudo confirmar la decisión.");
    }catch(error){
      if(state.conversationId===conversationId)finishWithError(error.message);
    }
  };
  approve.addEventListener("click",()=>decide(true));reject.addEventListener("click",()=>decide(false));}
function finishRun(message){const content=message?.content||state.streamNode?.textContent||"";if(content&&!state.streamNode)appendMessage("assistant",content);if(content)state.messages.push({role:"assistant",content});state.running=false;state.streamNode=null;state.conversationId=null;setStatus();persistConversation();}
function finishWithError(error){if(state.streamNode&&!state.streamNode.textContent)state.streamNode.remove();state.streamNode=null;state.running=false;state.conversationId=null;messagesEl.querySelector(".approval-card")?.remove();setStatus();appendTool(`Error: ${error}`,true);}
function appendMessage(role,text){$("#welcome")?.remove();const node=document.createElement("article");node.className=`message ${role}`;node.textContent=text;messagesEl.append(node);scrollDown();return node;}
function appendTool(text,error=false){const node=document.createElement("div");node.className="tool-card";const strong=document.createElement("strong");strong.textContent=error?"Atención: ":"Herramienta: ";node.append(strong,document.createTextNode(text));messagesEl.append(node);scrollDown();}
function renderConversation(){
  messagesEl.innerHTML="";
  for(const m of state.messages){
    if(m.role==="capture")appendCapture(m);
    else if(["user","assistant"].includes(m.role)&&m.content)appendMessage(m.role,m.content);
  }
}
// Kept out of handleAgentEvent so the Desktop copy, which patches the line next to it, merges cleanly.
chrome.runtime.onMessage.addListener(message=>{
  if(message.source==="IAMIKO_AGENT" && message.type==="CHESS_MOVE" && message.conversationId===state.conversationId){
    appendMessage("assistant",message.text);
    state.messages.push({role:"assistant",content:message.text});
    persistConversation();
  }
  if(message.source==="IAMIKO_AGENT"&&message.type==="CAPTURE"&&message.conversationId===state.conversationId)showCapture(message);
});
function showCapture({image,title,url,error}){
  if(!image){appendTool("No pude mostrar la captura: "+error,true);return;}
  saveIntermediate();
  const capture={role:"capture",image,title,url};
  state.messages.push(capture);
  appendCapture(capture);
  persistConversation();
}
function appendCapture({image,title,url}){
  $("#welcome")?.remove();
  const node=document.createElement("figure"),img=document.createElement("img"),caption=document.createElement("figcaption");
  node.className="page-capture";
  img.src=image;
  img.alt="Captura de "+title;
  img.onload=scrollDown;
  caption.textContent="Estoy viendo: "+title;
  caption.title=url;
  node.append(img,caption);
  messagesEl.append(node);
  scrollDown();
}
async function refreshTab(){const response=await chrome.runtime.sendMessage({type:"GET_ACTIVE_TAB"}),tab=response?.tab;$("#tabLabel").textContent=tab?(tab.title||tab.url||"Sin título"):"No disponible";$("#tabContext").title=tab?.url||"";}
async function loadSettings(){const{settings=DEFAULT_SETTINGS}=await chrome.storage.local.get("settings");$("#token").value=settings.token||"";$("#baseUrl").value=settings.baseUrl||DEFAULT_SETTINGS.baseUrl;$("#activeModel").textContent=$("#model").value=settings.model||DEFAULT_SETTINGS.model;}
async function saveSettings(event){event.preventDefault();const settings={token:$("#token").value.trim(),baseUrl:$("#baseUrl").value.trim()||DEFAULT_SETTINGS.baseUrl,model:$("#model").value.trim()||DEFAULT_SETTINGS.model};await chrome.storage.local.set({settings});$("#activeModel").textContent=settings.model;$("#settingsDialog").close();}
let recoveryTimer;
function armRecovery() {
  clearTimeout(recoveryTimer);
  recoveryTimer=setTimeout(()=>{
    finishWithError("Se perdió el contacto con el agente. Comprueba el resultado en la pestaña antes de repetir una acción.");
  }, 120000);
}
function setStatus(text){
  clearTimeout(recoveryTimer);
  if(state.running)armRecovery();
$("#status").hidden=!text;$("#statusText").textContent=text||"";$("#stop").hidden=!state.running;$("#send").hidden=state.running;$("#send").disabled=$("#history").disabled=$("#newChat").disabled=state.running;}function resizePrompt(){promptEl.style.height="auto";promptEl.style.height=`${Math.min(promptEl.scrollHeight,130)}px`;}function scrollDown(){messagesEl.scrollTop=messagesEl.scrollHeight;}function toolLabel(name){return({inspect_page:"lectura de página",analyze_chess:"análisis de ajedrez",chess_auto_assist:"asistente de ajedrez",screenshot:"captura de pantalla",navigate:"navegación",click:"clic",fill:"relleno",scroll:"desplazamiento"})[name]||name;}
const drawer = $("#drawer"), search = $("#search"), list = $("#chats");
const storage = chrome.storage.local;
const chats = new Map();
let current = null;

function saveIntermediate(){
  if(state.streamNode?.textContent){
    state.messages.push({role:"assistant",content:state.streamNode.textContent});
    state.streamNode=null;
    persistConversation();
  }
}

function makeChat(messages){
  const title=messages.find(m=>m.role==="user")?.content.trim().replace(/\s+/g," ").slice(0,90);
  return {id:crypto.randomUUID(),title:title||"Conversación",messages,updated:Date.now(),pinned:false};
}

function saveChat(chat){
  chats.set(chat.id,chat);
  return storage.set({["chat:"+chat.id]:chat, activeChat:current?.id??null});
}

function storageError(){
  appendTool("No se pudo guardar el historial. Comprueba el espacio disponible en Chrome.",true);
}

function persistConversation(){
  current??=makeChat(state.messages);
  current.updated=Date.now();
  saveChat(current).catch(storageError);
}

function selectChat(chat,save=true){
  if(state.running)return;
  drawer.close();
  current=chat;
  state.messages=chat?.messages??[];
  renderConversation();
  promptEl.value="";
  resizePrompt();
  promptEl.focus();
  if(save)storage.set({activeChat:chat?.id??null}).catch(storageError);
}

function button(label,action,style=""){
  const el=document.createElement("button");
  el.textContent=label;
  el.className=style;
  el.onclick=action;
  return el;
}

function edit(chat,deleting){
  const dialog=$("#editChat"), input=$("#chatName");
  $("#editTitle").textContent=deleting?"¿Eliminar este chat?":"Renombrar chat";
  $("#warning").textContent=deleting?"Se eliminará «"+chat.title+"». Esta acción no se puede deshacer.":"";
  input.hidden=deleting;
  input.value=chat.title;
  $("#confirmEdit").textContent=deleting?"Eliminar":"Guardar";
  $("#editForm").onsubmit=async event=>{
    event.preventDefault();
    try{
      if(deleting){
        await storage.remove("chat:"+chat.id);
        chats.delete(chat.id);
        if(current===chat)selectChat(null);
      }else{
        if(!input.value.trim())return input.focus();
        chat.title=input.value.trim();
        await saveChat(chat);
      }
      dialog.close();
      renderHistory();
    }catch{
      $("#warning").textContent="No se pudo guardar el cambio.";
    }
  };
  dialog.showModal();
  if(!deleting)input.select();
}

function relativeTime(updated){
  const minutes=Math.floor((Date.now()-updated)/60000);
  if(minutes<1)return "Ahora";
  if(minutes<60)return "Hace "+minutes+" min";
  if(minutes<1440)return "Hace "+Math.floor(minutes/60)+" h";
  const days=Math.floor(minutes/1440);
  return days===1?"Ayer":"Hace "+days+" días";
}

function renderHistory(){
  list.replaceChildren();
  const query=search.value.toLocaleLowerCase().trim();
  const matches=[...chats.values()].filter(chat=>!query||chat.title.toLocaleLowerCase().includes(query)||
    chat.messages.some(m=>m.content?.toLocaleLowerCase().includes(query))).sort((a,b)=>b.updated-a.updated);
  if(!matches.length){
    const empty=document.createElement("p");
    empty.textContent=query?"No se encontraron chats":"Aquí aparecerán tus conversaciones.";
    list.append(empty);
  }
  for(const pinned of [true,false]){
    const group=matches.filter(c=>c.pinned===pinned);
    if(!group.length)continue;
    const heading=document.createElement("h3");
    heading.textContent=pinned?"Fijados":"Recientes";
    if(matches.some(c=>c.pinned))list.append(heading);
    for(const chat of group){
      const row=document.createElement("div");
      row.className=chat===current?"chat selected":"chat";
      const open=button(chat.title,()=>selectChat(chat));
      open.title=chat.title;
      const more=button("⋯",()=>{
        const existing=list.querySelector(".options");
        const toggling=existing && existing===row.nextElementSibling;
        existing?.remove();
        if(toggling)return;
        const options=document.createElement("div");
        options.className="options";
        options.append(button(pinned?"Desfijar":"Fijar",async()=>{
          chat.pinned=!pinned;
          await saveChat(chat).catch(storageError);
          renderHistory();
        }),button("Renombrar",()=>edit(chat,false)),button("Eliminar",()=>edit(chat,true),"danger"));
        row.after(options);
        options.scrollIntoView({block:"nearest"});
      },"more");
      more.title="Opciones de "+chat.title;
      more.setAttribute("aria-label",more.title);
      const age=document.createElement("time");
      age.dateTime=new Date(chat.updated).toISOString();
      age.title=new Date(chat.updated).toLocaleString("es-CL");
      age.textContent=relativeTime(chat.updated);
      row.append(open,age,more);
      list.append(row);
    }
  }
}

async function initialize(){
  $("#extensionVersion").textContent = `Versión ${chrome.runtime.getManifest().version}`;
  const data=await storage.get(null);
  for(const [key,value] of Object.entries(data)){
    if(key.startsWith("chat:"))chats.set(value.id,value);
  }
  current=chats.get(data.activeChat)??null;
  if(!chats.size&&data.conversation?.messages?.length){
    current=makeChat(data.conversation.messages);
    try{
      await saveChat(current);
      await storage.remove("conversation");
    }catch{storageError();}
  }
  bindEvents();
  $("#history").onclick=()=>{
    search.value="";
    search.hidden=true;
    renderHistory();
    list.scrollTop=0;
    drawer.showModal();
  };
  $("#hideDrawer").onclick=()=>drawer.close();
  drawer.onclick=e=>{const r=drawer.getBoundingClientRect();
    if(e.target===drawer&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))drawer.close();};
  $("#findChat").onclick=()=>{
    search.hidden=!search.hidden;
    search.value="";
    renderHistory();
    if(!search.hidden)search.focus();
  };
  search.oninput=renderHistory;
  $("#cancelEdit").onclick=()=>$("#editChat").close();
  selectChat(current,false);
  await loadSettings();
  await refreshTab();
  checkForUpdate(()=>state.running).catch(error=>{
    console.warn("Update check failed:",error.message);
    $("#extensionVersion").textContent+=" · No se pudo comprobar si hay actualizaciones";
  });
}
initialize();
