(()=>{if(globalThis.__iamikoContentScriptLoaded)return;globalThis.__iamikoContentScriptLoaded=true;const idToElement=new Map();let nextId=1;
chrome.runtime.onMessage.addListener((message,sender,sendResponse)=>{if(message.type==="IAMIKO_PING"){sendResponse({ok:true});return;}if(message.type!=="IAMIKO_TOOL")return;runTool(message.name,message.args||{},message.blockDelete,message.conversationId)
  .then(sendResponse,error=>sendResponse({ok:false,error:error.message}));
return true;});
async function runTool(name,args,blockDelete,conversationId){
  if(name==="observe_result")return {ok:true,url:location.href,text:visibleText().slice(0,5000),gmail:gmailSearchState()};
  if(name==="inspect_page")return inspectPage(args.includeText!==false);
  if(name==="analyze_chess")return analyzeChessPosition();
  if(name==="click")return clickElement(args.elementId,blockDelete,conversationId);
  if(name==="fill")return fillElement(args.elementId,args.value,conversationId);
  if(name==="scroll")return scrollPage(args.direction);
  throw new Error(`Herramienta desconocida: ${name}`);
}
function inspectPage(includeText){idToElement.clear();nextId=1;const selector="a[href],button,input,textarea,select,[role='button'],[role='link'],[role='checkbox'],[contenteditable='true']";const elements=[...document.querySelectorAll(selector)].filter(isVisible).slice(0,150).map(describeElement);const text=includeText?visibleText().slice(0,12000):"";return{ok:true,title:document.title,url:location.href,text,elements,gmail:gmailSearchState(),truncated:text.length>=12000};}
function describeElement(element){const id=`iamiko-${nextId++}`;idToElement.set(id,element);return{id,scope:gmailScope(element),role:element.getAttribute("role")||undefined,checked:element.matches("input[type=checkbox]")?element.checked:element.getAttribute("aria-checked")??undefined,tag:element.tagName.toLowerCase(),type:element.getAttribute("type")||undefined,text:accessibleName(element).slice(0,180),href:element.href?String(element.href).slice(0,300):undefined,value:element.matches("input:not([type=password]),textarea,select")?String(element.value||"").slice(0,180):undefined};}
function notices(){
  return [...document.querySelectorAll('[role="alert"],[role="status"],[aria-live="polite"],[aria-live="assertive"]')]
    .filter(isVisible).map(node=>node.innerText?.trim().slice(0,300)).filter(Boolean);
}
function gmailScope(el){
  if(location.hostname!=="mail.google.com")return;
  if(el.closest('tr.zA,[role="row"]'))return "row";
  if(el.closest('form,[role="search"]'))return "search";
  if(el.closest('[role="toolbar"]'))return "toolbar";
  return "other";
}
function gmailSearchState(){
  if(location.hostname!=="mail.google.com" || !location.hash.startsWith("#search/"))return;
  const rows=[...document.querySelectorAll("tr.zA")].filter(isVisible);
  return {rows:rows.length,selected:rows.filter(row=>row.matches(".x7,[aria-selected=true]") ||
    row.querySelector('[role=checkbox][aria-checked=true],input:checked')).length};
}
function pressGmailButton(element){
  const rect=element.getBoundingClientRect();
  const opts={view:window,bubbles:true,cancelable:true,composed:true,detail:1,
    clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2};
  const hit=document.elementFromPoint(opts.clientX,opts.clientY);
  if(!element.contains(hit))throw Error("El botón está cubierto. Inspecciona de nuevo.");
  for(const type of ["mousedown","mouseup","click"]){
    if(!element.isConnected || element.matches('[aria-disabled=true],:disabled'))break;
    hit.dispatchEvent(new MouseEvent(type,{...opts,buttons:type==="mousedown"?1:0}));
  }
}
async function clickElement(id,blockDelete,conversationId){
  const element=requiredElement(id);
  const label=accessibleName(element);
  const scope=gmailScope(element);
  const before=gmailSearchState();
  const clear=scope && /^(borrar búsqueda|borrar la búsqueda|clear search)$/i.test(label);
  const folder=scope && element.matches("a,[role=link]") && /^(papelera|trash)$/i.test(label);
  const destructive=!clear && !folder && /\b(borrar|eliminar|papelera|delete|trash)\b/i.test(label);
  const bulk=before && destructive && /^(borrar|eliminar|delete|move to trash|mover a (la )?papelera)$/i.test(label);
  const meta={control:label.slice(0,180)||element.tagName.toLowerCase(),scope,before,action:clear?"clear":folder?"folder":destructive?"delete":"click"};
  if(destructive && blockDelete)return {...meta,ok:false,repeatBlocked:true};
  if(bulk && (scope==="search" || (before.selected && scope==="row") || (!before.selected && scope!=="row")))
    return {...meta,ok:false,error:"Comprueba la selección y usa Borrar en la barra superior, fuera del buscador y las filas."};
  const previous=new Set(notices()),url=location.href;
  element.scrollIntoView({behavior:"instant",block:"center"});
  await showPointer(element,conversationId);
  if(!element.isConnected || !isVisible(element) || element.matches('[aria-disabled=true],:disabled') ||
     url!==location.href || accessibleName(element)!==label || (bulk && before.selected!==gmailSearchState()?.selected))
    return {...meta,ok:false,error:"El control o la selección cambió. Inspecciona de nuevo."};
  element.focus({preventScroll:true});
  if(bulk && element.matches('[role=button]'))pressGmailButton(element);
  else element.click();
  const result={...meta,ok:true,destructive,message:"Clic enviado. Verifica el resultado."};
  for(let i=0;i<(destructive?40:2);i++){
    await new Promise(resolve=>setTimeout(resolve,100));
    const notice=notices().find(text=>!previous.has(text));
    if(notice)result.notice=notice;
    if(!bulk && notice)break;
    if(bulk && notice && !/\b(no|error|failed|couldn.t)\b/i.test(notice) && /(?:mov(?:id\w*|ieron|ió)|envi(?:ad\w*|aron|ó)|traslad(?:ad\w*|aron|ó)|moved|sent).{0,70}(papelera|trash)/i.test(notice)){
      result.verified=true;
      break;
    }
  }
  result.after=gmailSearchState();
  if(bulk && !result.verified){
    result.verified=false;
    result.message="Gmail no confirmó el traslado. Revisa la búsqueda y posibles diálogos sin repetir el clic.";
  }
  return result;
}
async function fillElement(id,value,conversationId){const element=requiredElement(id);if(!element.matches("input,textarea,select,[contenteditable='true']"))throw new Error("El elemento no admite texto.");const type=(element.getAttribute("type")||"").toLowerCase();if(["password","hidden","file"].includes(type))throw new Error("Este tipo de campo está protegido.");element.scrollIntoView({behavior:"instant",block:"center"});await showPointer(element,conversationId);element.focus({preventScroll:true});if(element.isContentEditable)element.textContent=String(value);else{const prototype=element instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:element instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;const setter=Object.getOwnPropertyDescriptor(prototype,"value")?.set;setter?setter.call(element,String(value)):element.value=String(value);}element.dispatchEvent(new Event("input",{bubbles:true}));element.dispatchEvent(new Event("change",{bubbles:true}));return{ok:true,message:`Se rellenó ${accessibleName(element)||element.tagName.toLowerCase()}.`};}
async function showPointer(element,conversationId){
  const rect=element.getBoundingClientRect();
  const marker=document.createElement("div");
  marker.style.cssText=`position:fixed;left:${Math.max(0,Math.min(innerWidth-24,rect.left+rect.width/2))}px;top:${Math.max(0,Math.min(innerHeight-24,rect.top+rect.height/2))}px;z-index:2147483647;pointer-events:none;filter:drop-shadow(0 2px 3px #0009)`;
  const shadow=marker.attachShadow({mode:"closed"});
  const arrow=document.createElement("span");
  arrow.style.cssText="display:block;color:white;background:#d65c20;border-radius:50%;padding:5px;font:900 20px Arial";
  arrow.textContent="➤";
  shadow.append(arrow);
  document.documentElement.append(marker);
  try{await new Promise(resolve=>setTimeout(resolve,350));}finally{marker.remove();}
  if(conversationId){
    const run=await chrome.runtime.sendMessage({type:"CHECK_ACTION",conversationId});
    if(!run?.active)throw Error("Tarea detenida.");
    const panel=await chrome.runtime.sendMessage({source:"IAMIKO_AGENT",conversationId,type:"RUN_ACTIVE"});
    if(!panel?.active)throw Error("Tarea detenida.");
  }
}
function scrollPage(direction){const moves={up:-Math.round(innerHeight*.8),down:Math.round(innerHeight*.8)};if(direction==="top")scrollTo({top:0,behavior:"smooth"});else if(direction==="bottom")scrollTo({top:document.documentElement.scrollHeight,behavior:"smooth"});else if(direction in moves)scrollBy({top:moves[direction],behavior:"smooth"});else throw new Error("Dirección inválida.");return{ok:true,direction};}
function requiredElement(id){const element=idToElement.get(id);if(!element?.isConnected)throw new Error("El elemento cambió o ya no existe. Vuelve a inspeccionar la página.");return element;}
function isVisible(element){const style=getComputedStyle(element),rect=element.getBoundingClientRect();return style.visibility!=="hidden"&&style.display!=="none"&&rect.width>0&&rect.height>0;}
function accessibleName(element){const labelledBy=element.getAttribute("aria-labelledby");const labelled=labelledBy?labelledBy.split(/\s+/).map(id=>document.getElementById(id)?.innerText||"").join(" "):"";const label=element.labels?.[0]?.innerText||element.closest("label")?.innerText||"";return(element.getAttribute("aria-label")||labelled||label||element.getAttribute("data-tooltip")||element.innerText||element.getAttribute("placeholder")||element.getAttribute("title")||element.getAttribute("name")||"").trim().replace(/\s+/g," ");}
function visibleText(){return(document.body?.innerText||"").replace(/\n{3,}/g,"\n\n").trim();}
function analyzeChessPosition(){
  // Verificar si estamos en chess.com
  if(location.hostname!=="www.chess.com" && location.hostname!=="chess.com"){
    return {ok:false,error:"No estás en chess.com"};
  }
  
  // Extraer información del tablero
  const boardInfo = extractChessBoard();
  const gameInfo = extractChessGameInfo();
  const moves = extractChessMoves();
  
  if(!boardInfo && !gameInfo && moves.length===0){
    return {ok:false,error:"No se encontró una partida de ajedrez activa"};
  }
  
  return {
    ok:true,
    board:boardInfo,
    game:gameInfo,
    moves:moves,
    message:"Partida de ajedrez detectada"
  };
}

function extractChessBoard(){
  // Buscar el tablero de ajedrez
  const board = document.querySelector('cg-board, .board, [data-testid="board"]');
  if(!board) return null;
  
  // Extraer piezas del tablero
  const pieces = board.querySelectorAll('piece, .piece');
  const position = {};
  
  pieces.forEach(piece=>{
    const square = piece.getAttribute('square') || piece.dataset?.square;
    const pieceType = piece.getAttribute('class')?.match(/piece\s+([a-z]+)/)?.[1] || 
                      piece.dataset?.piece || piece.getAttribute('data-piece');
    
    if(square && pieceType){
      position[square] = pieceType;
    }
  });
  
  // Buscar FEN en la página
  const fenElement = document.querySelector('[data-fen], .fen, [class*="fen"]');
  const fen = fenElement?.textContent?.trim() || fenElement?.dataset?.fen;
  
  return {
    position: Object.keys(position).length > 0 ? position : null,
    fen: fen || null,
    pieceCount: Object.keys(position).length
  };
}

function extractChessGameInfo(){
  const info = {};
  
  // Buscar nombres de jugadores
  const playerNames = document.querySelectorAll('[data-testid*="player"], .player-name, .component__player-name');
  if(playerNames.length >= 2){
    info.white = playerNames[0]?.textContent?.trim();
    info.black = playerNames[1]?.textContent?.trim();
  }
  
  // Buscar ratings
  const ratings = document.querySelectorAll('[data-testid*="rating"], .player-rating, .component__player-rating');
  if(ratings.length >= 2){
    info.whiteRating = ratings[0]?.textContent?.trim();
    info.blackRating = ratings[1]?.textContent?.trim();
  }
  
  // Buscar tiempo restante
  const clocks = document.querySelectorAll('[data-testid*="clock"], .clock-component, .clock');
  if(clocks.length > 0){
    info.clock = Array.from(clocks).map(el=>el.textContent?.trim()).filter(Boolean);
  }
  
  // Buscar indicador de turno
  const turnIndicator = document.querySelector('[data-testid*="turn"], .turn-indicator');
  if(turnIndicator){
    info.turn = turnIndicator.textContent?.trim();
  }
  
  return Object.keys(info).length > 0 ? info : null;
}

function extractChessMoves(){
  const moves = [];
  
  // Buscar la lista de movimientos
  const moveList = document.querySelector('[data-testid*="move-list"], .move-list, .moves, .node');
  if(!moveList) return moves;
  
  // Extraer movimientos
  const moveElements = moveList.querySelectorAll('[data-move], .move, .node, li');
  
  moveElements.forEach((el,index)=>{
    const moveText = el.textContent?.trim() || el.dataset?.move;
    if(moveText && moveText.match(/^[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?[+#]?$/)){
      moves.push({
        number: Math.floor(index/2) + 1,
        move: moveText
      });
    }
  });
  
  return moves;
}})();
