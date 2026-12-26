import test from "node:test";
import assert from "node:assert/strict";

const NOTICE="La reunión es el lunes a las 10";
const URL_="https://example.test/aviso";
const listener={addListener(){},removeListener(){}};
const area=data=>({
  get:async key=>typeof key==="string"&&key in data?{[key]:structuredClone(data[key])}:{},
  set:async values=>{Object.assign(data,structuredClone(values));},
  remove:async key=>{delete data[key];},
});

let onMessage, finish, toolsRun, toolChoices, model, events, goalKind="read", imageStatus;
globalThis.chrome={
  runtime:{
    onInstalled:listener,onStartup:listener,
    onMessage:{addListener:fn=>{onMessage??=fn;}},
    getManifest:()=>({version:"test"}),
    getURL:path=>"chrome-extension://test/"+path,
    connectNative:()=>{throw Error("Sin host nativo en el test");},
    sendMessage:async message=>{
      if(message.type==="RUN_ACTIVE")return {active:true};
      events?.push(message);
      if(["DONE","ERROR"].includes(message.type))finish(message);
    },
  },
  sidePanel:{setPanelBehavior:async()=>{}},
  storage:{onChanged:listener,session:area({}),
    local:area({settings:{token:"x",baseUrl:"https://example.test",model:"test"}})},
  tabs:{
    query:async()=>[{id:1,windowId:7,title:"Aviso",url:URL_,active:true}],
    captureVisibleTab:async()=>"data:image/jpeg;base64,"+btoa("pantalla"),
    get:async()=>({id:1,url:URL_,active:true}),
    sendMessage:async(_,message)=>{
      if(message.type==="IAMIKO_PING")return {ok:true};
      toolsRun.push(message.name);
      return {ok:true,url:URL_,text:NOTICE,elements:[]};
    },
  },
};
globalThis.fetch=async(_,options)=>{
  const body=JSON.parse(options.body);
  let delta;
  if(body.tools){
    if(imageStatus && hasImage(body))return new Response("",{status:imageStatus});
    toolChoices.push(body.tool_choice);
    const result=model(body);
    // Ensure tool_calls are properly formatted for the streaming response
    if(result.tool_calls){
      delta={tool_calls:result.tool_calls};
    }else{
      delta=result;
    }
  }else{
    const data=JSON.parse(body.messages[1].content);
    const line=data.evidence?.flatMap(e=>e.lines).find(([,text])=>text===NOTICE||text.startsWith("Opción 1"));
    delta={content:JSON.stringify(data.evidence?{refs:[line?.[0]||0]}:{goals:[{goal:"Decir cuándo es la reunión",kind:goalKind}]})};
  }
  return new Response("data: "+JSON.stringify({choices:[{delta}]})+"\n\ndata: [DONE]\n\n");
};
globalThis.createImageBitmap=async()=>({width:1920,height:1080,close(){}});
globalThis.OffscreenCanvas=class{
  constructor(width,height){Object.assign(this,{width,height});}
  getContext(){return {drawImage(){}};}
  async convertToBlob(){return new Blob([this.width+"x"+this.height]);}
};
console.warn=()=>{};
await import("../background/service-worker.js");

const inspect={tool_calls:[{index:0,id:"c1",type:"function",function:{name:"inspect_page",arguments:"{}"}}]};
const hasImage=body=>body.messages.some(m=>Array.isArray(m.content)&&m.content.some(p=>p.type==="image_url"));
const hasResult=body=>body.messages.some(m=>m.role==="tool");

async function ask(fakeModel){
  model=fakeModel;
  toolsRun=[];
  toolChoices=[];
  events=[];
  const done=new Promise(resolve=>{finish=resolve;});
  onMessage({type:"CHAT_START",messages:[{role:"user",content:"¿Cuándo es la reunión?"}]},{},()=>{});
  const message=await done;
  assert.equal(message.type,"DONE",message.message);
  return message.message.content;
}

test("Una lectura con herramienta queda verificada",{timeout:5000},async()=>{
  const answer=await ask(body=>hasResult(body)?{content:NOTICE}:inspect);
  assert.deepEqual(toolsRun,["inspect_page"]);
  assert.equal(answer,NOTICE);
});

test("Si el modelo responde sin leer la página, el reintento exige una herramienta",{timeout:5000},async()=>{
  // Reproduces the activity log: with tool_choice "auto" the model only writes text, twice in a row.
  const answer=await ask(body=>{
    if(hasResult(body))return {content:NOTICE};
    if(body.tool_choice==="required")return inspect;
    return {content:"Voy a leer la página."};
  });
  assert.deepEqual(toolsRun,["inspect_page"],
    "No se ejecutó ninguna herramienta. tool_choice por intento: "+toolChoices.join(", ")+". Respuesta: "+answer);
  assert.deepEqual(toolChoices,["auto","required","auto"]);
  assert.equal(answer,NOTICE);
});

const captures=()=>events.filter(e=>e.type==="CAPTURE");

test("Una pregunta sobre la página muestra una miniatura y envía la misma captura al modelo",{timeout:5000},async()=>{
  const images=[];
  await ask(body=>{images.push(body.messages.findIndex(m=>Array.isArray(m.content)));return hasResult(body)?{content:NOTICE}:inspect;});
  assert.equal(captures().length,1);
  const {image,title,url}=captures()[0];
  assert.equal(atob(image.split(",")[1]),"480x270");
  assert.deepEqual([title,url],["Aviso",URL_]);
  // Always next to the question: system, question, capture.
  assert.deepEqual(images,[2,2]);
  assert.ok(events.findIndex(e=>e.type==="CAPTURE")<events.findIndex(e=>e.type==="TOOL_STARTED"));
});

test("Una conversación que no trata de la página no muestra ni envía capturas",{timeout:5000},async t=>{
  goalKind="chat";
  t.after(()=>{goalKind="read";});
  let sent;
  await ask(body=>{sent=hasImage(body);return {content:"Hola"};});
  assert.equal(captures().length,0);
  assert.equal(sent,false);
});

for(const status of [400,500])test("Si el modelo rechaza la imagen con "+status+", responde leyendo la página",{timeout:5000},async t=>{
  imageStatus=status;
  t.after(()=>{imageStatus=undefined;});
  assert.equal(await ask(body=>hasResult(body)?{content:NOTICE}:inspect),NOTICE);
  assert.equal(captures().length,1);
});

test("Si no se puede capturar, avisa y continúa sin imagen",{timeout:5000},async t=>{
  const original=chrome.tabs.captureVisibleTab;
  chrome.tabs.captureVisibleTab=async()=>{throw Error("protegida");};
  t.after(()=>{chrome.tabs.captureVisibleTab=original;});
  assert.equal(await ask(body=>hasResult(body)?{content:NOTICE}:inspect),NOTICE);
  assert.equal(captures().length,1);
  assert.equal(captures()[0].image,undefined);
  assert.match(captures()[0].error,/protegida/);
});

test("No muestra una captura si la pestaña cambió mientras se tomaba",{timeout:5000},async t=>{
  const original=chrome.tabs.get;
  chrome.tabs.get=async()=>({...await original(),active:false});
  t.after(()=>{chrome.tabs.get=original;});
  await ask(body=>hasResult(body)?{content:NOTICE}:inspect);
  assert.equal(captures()[0].image,undefined);
});

test("En chess.com, el reintento lee el tablero y no la página",{timeout:5000},async t=>{
  // Reproduces the activity log: the model answers from the capture and then picks inspect_page, which cannot see the pieces.
  const tab={id:1,windowId:7,title:"Ajedrez",url:"https://www.chess.com/play/computer",active:true};
  const {query,get}=chrome.tabs;
  chrome.tabs.query=async()=>[tab];
  chrome.tabs.get=async()=>tab;
  const nobody={name:null,rating:null,clock:null};
  chrome.scripting={executeScript:async()=>[{result:{path:"/play/computer",pieces:[["wk","51"],["wr","11"],["bk","58"]],moves:[],selected:-1,
    top:nobody,bottom:nobody,game:{fen:"4k3/8/8/8/8/8/8/R3K3 w - - 0 1",variant:"chess",headers:{}}}}]};
  chrome.runtime.sendNativeMessage=async()=>({name:"Stockfish",depth:9,lines:[{cp:500,pv:["a1a7"]}]});
  t.after(()=>{Object.assign(chrome.tabs,{query,get});delete chrome.scripting;delete chrome.runtime.sendNativeMessage;});
  const answer=await ask(body=>{
    if(hasResult(body))return {content:"Torre a7"};
    if(body.tool_choice!=="required")return {content:"Creo que torre a7"};
    const name=body.tools.some(tool=>tool.function.name==="inspect_page")?"inspect_page":body.tools[0].function.name;
    return {tool_calls:[{index:0,id:"c1",type:"function",function:{name,arguments:"{}"}}]};
  });
  assert.deepEqual(events.filter(e=>e.type==="TOOL_STARTED").map(e=>e.name),["analyze_chess"]);
  assert.equal(answer,"Torre a7");
});
