import test from "node:test";
import assert from "node:assert/strict";
import {plan,observe,applyProof} from "../background/goals.js";

test("Una escritura requiere evidencia posterior y una cita real por objetivo",()=>{
  const run={goals:[{kind:"write"},{kind:"write"}]};
  const proof={checks:[{index:0,id:1,complete:true,quote:"Guardado"},{index:1,id:2,complete:true,quote:"Inexistente"}]};
  observe(run,"inspect_page",{ok:true},{ok:true,text:"Guardado"});
  observe(run,"click",{ok:true},{ok:true,text:"Guardar"});
  applyProof(run,proof);
  assert.deepEqual(run.goals.map(g=>g.done),[false,false]);
  observe(run,"inspect_page",{ok:true},{ok:true,text:"Guardado"});
  proof.checks[0].id=3;
  applyProof(run,proof);
  assert.deepEqual(run.goals.map(g=>g.done),[true,false]);
});
test("El planificador recibe la conversación previa y no la solicitud repetida",async t=>{
  const {fetch,chrome}=globalThis;
  t.after(()=>Object.assign(globalThis,{fetch,chrome}));
  let sent;
  globalThis.chrome={storage:{local:{get:async()=>({settings:{token:"x",baseUrl:"https://example.test"}})}}};
  globalThis.fetch=async(_,options)=>{
    sent=JSON.parse(JSON.parse(options.body).messages[1].content);
    const content=JSON.stringify({goals:[{goal:"Recomendar jugada",kind:"read"}]});
    return new Response("data: "+JSON.stringify({choices:[{delta:{content}}]})+"\n\ndata: [DONE]\n\n");
  };
  const messages=[{role:"user",content:"ayúdame, soy las negras"},{role:"assistant",content:"Juega e5. "+"x".repeat(2000)},
    {role:"tool",content:"{}"},{role:"user",content:"mi oponente movió caballo"}];
  const goals=await plan("mi oponente movió caballo",new AbortController().signal,messages);
  assert.deepEqual(goals,[{goal:"Recomendar jugada",kind:"read",done:false}]);
  assert.equal(sent.request,"mi oponente movió caballo");
  assert.deepEqual(sent.conversation.map(m=>m.role),["user","assistant"]);
  assert.ok(sent.conversation[1].content.length<=600);
});
test("La selección y el traslado tienen evidencias distintas",()=>{
  const run={goals:[{kind:"write"},{kind:"write"},{kind:"read"}]};
  const notice="Se movieron 30 conversaciones a la Papelera. Deshacer";
  observe(run,"click",{ok:true},{ok:true,gmail:{rows:30,selected:30}});
  observe(run,"click",{ok:true,verified:true,notice},{ok:true,gmail:{rows:0,selected:0}});
  observe(run,"inspect_page",{ok:true},{ok:true,gmail:{rows:0,selected:0}});
  applyProof(run,{checks:["seleccionadas: 30",notice,"Conversaciones: 0"].map((quote,index)=>({quote,index,complete:true,id:index+1}))});
  assert.ok(run.goals.every(g=>g.done));
});
test("Detecta que la navegación vuelve a los mismos estados",()=>{
  const run={goals:[]};
  for(const text of ["A","B","A","B","A"])observe(run,"inspect_page",{ok:true},{ok:true,text});
  assert.equal(run.stalled,3);
});
