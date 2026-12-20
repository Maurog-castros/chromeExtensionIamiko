import test from "node:test";
import assert from "node:assert/strict";
import {runBoards} from "../background/boards.js";

test("a closed dialog without persistence stays pending; unchanged boards are not saved",async()=>{
  const base="https://kanban.maurocastro.cl/boards";
  const boards=["Uno","Dos"].map(title=>({title,url:base+"/"+title}));
  const tabs=new Map(), saves=[], checks=[];
  const first={description:"Texto inicial",githubUrl:""};
  const second={description:"Sin cambios",githubUrl:""};
  globalThis.chrome={
    storage:{local:{set:async()=>{}}},
    tabs:{
      create:async options=>{
        const tab={...options,id:tabs.size,status:"complete"};
        tabs.set(tab.id,tab);
        return tab;
      },
      update:async(id,{url})=>{tabs.get(id).url=url;},
      get:async id=>tabs.get(id),
      reload:async()=>{},remove:async()=>{}
    },
    scripting:{executeScript:async({args:[url,action,b],target})=>{
      checks.push([action,target.tabId]);
      if(action==="save")saves.push(b.title);
      return [{result:({list:boards,read:url===boards[0].url?first:second,search:true,
        github:{repo:"owner/Uno"},fill:true,save:true,saved:"closed"})[action]}];
    }}
  };
  try{
    const message=await runBoards({request:"/tableros owner completar\nDos = -",
      signal:new AbortController().signal,check:async()=>{},status:()=>{},log:()=>{}});
    assert.match(message,/1\/2/);
    assert.match(message,/Uno — El cambio no persistió/);
    assert.deepEqual(saves,["Uno"]);
    assert.ok(checks.some(([action,id])=>action==="search" && id===1));
    assert.ok(checks.every(([action,id])=>action!=="save" || id===0));
  }finally{delete globalThis.chrome;}
});
