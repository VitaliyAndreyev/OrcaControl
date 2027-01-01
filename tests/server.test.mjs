import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
const root=new URL('../',import.meta.url), app=fileURLToPath(new URL('../server.mjs',import.meta.url)), mock=fileURLToPath(new URL('./mock-orca.mjs',import.meta.url));
async function start(live,port){
 const p=spawn(process.execPath,[app,...live?['--live']:[]],{cwd:fileURLToPath(root),env:{...process.env,PORT:String(port),ORCA_CLI:mock},stdio:'ignore'});
 const base='http://127.0.0.1:'+port;
 for(let i=0;i<50;i++){try{const r=await fetch(base+'/api/session');if(r.ok)return {p,base}}catch{}await sleep(50)}
 p.kill();throw Error('Server did not start')
}
async function post(base,csrf,payload,origin=base){
 return fetch(base+'/api/message',{method:'POST',headers:{'Content-Type':'application/json','Origin':origin,'X-CSRF-Token':csrf},body:JSON.stringify(payload)})
}
test('demo and live adapter: complete HTTP flow, deny foreign origin, unknown agent and missing confirmation',async()=>{
 for(const [live,port] of [[false,18887],[true,18888]]){
   const {p,base}=await start(live,port);
   try{
    const home=await fetch(base);assert.equal(home.status,200);assert.match(await home.text(),/Orca Control/);
    const s=await (await fetch(base+'/api/session')).json();
    assert.equal(s.mode,live?'live':'demo');
    const graph=await(await fetch(base+'/api/snapshot')).json();
    assert.equal(graph.tasks.length,6);assert.equal(graph.gates.length,1);assert.deepEqual(graph.errors,[]);
    const id=graph.agents[0].id, text='Проверить задачу; echo harmless';
    assert.equal((await post(base,s.csrf,{id,text,confirmed:true},'https://unknown.example')).status,403);
    assert.equal((await post(base,'bad',{id,text,confirmed:true})).status,403);
    assert.equal((await post(base,s.csrf,{id,text,confirmed:false})).status,400);
    assert.equal((await post(base,s.csrf,{id:'orca_session_id:unknown',text,confirmed:true})).status,404);
    assert.equal((await post(base,s.csrf,{id,text:'--dangerous-flag',confirmed:true})).status,400);
    const ok=await post(base,s.csrf,{id,text,confirmed:true});assert.equal(ok.status,200);
    const receipt=await ok.json();assert.equal(receipt.demo,!live);
    if(live){assert.equal(receipt.receipt.text,text)}else{let after=await(await fetch(base+'/api/snapshot')).json();assert.equal(after.messages[0].body,text)}
    assert.equal((await fetch(base+'/api/snapshot?run=run_unknown')).status,502);
   }finally{p.kill()}
 }
});
