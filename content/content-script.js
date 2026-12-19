(()=>{if(globalThis.__iamikoContentScriptLoaded)return;globalThis.__iamikoContentScriptLoaded=true;const idToElement=new Map();let nextId=1;
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{if(message.type==="IAMIKO_PING"){sendResponse({ok:true});return;}if(message.type!=="IAMIKO_TOOL")return;runTool(message.name,message.args||{},message.blockDelete)
  .then(sendResponse,error=>sendResponse({ok:false,error:error.message}));
return true;});
async function runTool(name,args,blockDelete){
  if(name==="inspect_page")return inspectPage(args.includeText!==false);
  if(name==="click")return clickElement(args.elementId,blockDelete);
  if(name==="fill")return fillElement(args.elementId,args.value);
  if(name==="scroll")return scrollPage(args.direction);
  throw new Error(`Herramienta desconocida: ${name}`);
}
function inspectPage(includeText){idToElement.clear();nextId=1;const selector="a[href],button,input,textarea,select,[role='button'],[role='link'],[role='checkbox'],[contenteditable='true']";const elements=[...document.querySelectorAll(selector)].filter(isVisible).slice(0,150).map(describeElement);const text=includeText?visibleText().slice(0,12000):"";return{ok:true,title:document.title,url:location.href,text,elements,truncated:text.length>=12000};}
function describeElement(element){const id=`iamiko-${nextId++}`;idToElement.set(id,element);return{id,role:element.getAttribute("role")||undefined,checked:element.matches("input[type=checkbox]")?element.checked:element.getAttribute("aria-checked")??undefined,tag:element.tagName.toLowerCase(),type:element.getAttribute("type")||undefined,text:accessibleName(element).slice(0,180),href:element.href?String(element.href).slice(0,300):undefined,value:element.matches("input:not([type=password]),textarea,select")?String(element.value||"").slice(0,180):undefined};}
function notices(){
  return [...document.querySelectorAll('[role="alert"],[role="status"],[aria-live="polite"],[aria-live="assertive"]')]
    .filter(isVisible).map(node=>node.innerText?.trim().slice(0,300)).filter(Boolean);
}
async function clickElement(id,blockDelete){
  const element=requiredElement(id);
  const label=accessibleName(element);
  const destructive=/\b(borrar|eliminar|papelera|delete|trash)\b/i.test(label);
  if(destructive && blockDelete)return {ok:false,repeatBlocked:true};
  const before=new Set(notices());
  element.scrollIntoView({behavior:"instant",block:"center"});
  element.focus({preventScroll:true});
  element.click();
  const result={ok:true,destructive,message:`Se presionó ${label||element.tagName.toLowerCase()}. El clic por sí solo no confirma el resultado.`};
  for(let i=0;i<(destructive?20:2);i++){
    await new Promise(resolve=>setTimeout(resolve,100));
    const notice=notices().find(text=>!before.has(text));
    if(notice)return {...result,notice};
  }
  return result;
}
function fillElement(id,value){const element=requiredElement(id);if(!element.matches("input,textarea,select,[contenteditable='true']"))throw new Error("El elemento no admite texto.");const type=(element.getAttribute("type")||"").toLowerCase();if(["password","hidden","file"].includes(type))throw new Error("Este tipo de campo está protegido.");element.scrollIntoView({behavior:"smooth",block:"center"});element.focus({preventScroll:true});if(element.isContentEditable)element.textContent=String(value);else{const prototype=element instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:element instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;const setter=Object.getOwnPropertyDescriptor(prototype,"value")?.set;setter?setter.call(element,String(value)):element.value=String(value);}element.dispatchEvent(new Event("input",{bubbles:true}));element.dispatchEvent(new Event("change",{bubbles:true}));return{ok:true,message:`Se rellenó ${accessibleName(element)||element.tagName.toLowerCase()}.`};}
function scrollPage(direction){const moves={up:-Math.round(innerHeight*.8),down:Math.round(innerHeight*.8)};if(direction==="top")scrollTo({top:0,behavior:"smooth"});else if(direction==="bottom")scrollTo({top:document.documentElement.scrollHeight,behavior:"smooth"});else if(direction in moves)scrollBy({top:moves[direction],behavior:"smooth"});else throw new Error("Dirección inválida.");return{ok:true,direction};}
function requiredElement(id){const element=idToElement.get(id);if(!element?.isConnected)throw new Error("El elemento cambió o ya no existe. Vuelve a inspeccionar la página.");return element;}
function isVisible(element){const style=getComputedStyle(element),rect=element.getBoundingClientRect();return style.visibility!=="hidden"&&style.display!=="none"&&rect.width>0&&rect.height>0;}
function accessibleName(element){const labelledBy=element.getAttribute("aria-labelledby");const labelled=labelledBy?labelledBy.split(/\s+/).map(id=>document.getElementById(id)?.innerText||"").join(" "):"";const label=element.labels?.[0]?.innerText||element.closest("label")?.innerText||"";return(element.getAttribute("aria-label")||labelled||label||element.getAttribute("data-tooltip")||element.innerText||element.getAttribute("placeholder")||element.getAttribute("title")||element.getAttribute("name")||"").trim().replace(/\s+/g," ");}
function visibleText(){return(document.body?.innerText||"").replace(/\n{3,}/g,"\n\n").trim();}})();
