import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, copyFile, chmod, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
const root=new URL('../',import.meta.url), app=fileURLToPath(new URL('../server.mjs',import.meta.url)), mock=fileURLToPath(new URL('./mock-orca.mjs',import.meta.url));
async function start(live,port,data,extraEnv={}){
 data??=await mkdtemp(join(tmpdir(),'orca-control-test-'));
 let executable=mock;
 if(live){const fixture=join(data,'fixture');await mkdir(join(fixture,'tests'),{recursive:true});executable=join(fixture,'tests','mock-orca.mjs');await copyFile(mock,executable);await copyFile(fileURLToPath(new URL('../demo.mjs',import.meta.url)),join(fixture,'demo.mjs'));await chmod(executable,0o755)}
 const p=spawn(process.execPath,[app,...live?['--live']:[]],{cwd:fileURLToPath(root),env:{...process.env,PORT:String(port),ORCA_CLI:executable,ORCA_CONTROL_DATA:data,ORCA_CONTROL_PROJECTS_FILE:'',...extraEnv},stdio:'ignore'});
 const base='http://127.0.0.1:'+port;
 for(let i=0;i<50;i++){try{const r=await fetch(base+'/api/session');if(r.ok)return {p,base,data}}catch{}await sleep(50)}
 p.kill();throw Error('Server did not start')
}
async function post(base,csrf,payload,origin=base){
 return fetch(base+'/api/message',{method:'POST',headers:{'Content-Type':'application/json','Origin':origin,'X-CSRF-Token':csrf},body:JSON.stringify(payload)})
}
test('demo and live adapter: complete HTTP flow, deny foreign origin, unknown agent and missing confirmation',async()=>{
 for(const [live,port] of [[false,18887],[true,18888]]){
   const {p,base,data}=await start(live,port);
   try{
    const home=await fetch(base);assert.equal(home.status,200);assert.match(await home.text(),/Orca Control/);assert.match(home.headers.get('content-security-policy'),/default-src 'self'/);
    for(const asset of ['/app.js','/style.css','/plan.mjs'])assert.equal((await fetch(base+asset)).status,200);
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
    const op='test-operation';
    const ok=await post(base,s.csrf,{id,text,confirmed:true,operationId:op});assert.equal(ok.status,200);
    const receipt=await ok.json();assert.equal(receipt.demo,!live);
    if(live){assert.equal(receipt.receipt.text,text)}else{let after=await(await fetch(base+'/api/snapshot')).json();assert.equal(after.messages[0].body,text)}
    assert.equal((await fetch(base+'/api/snapshot?run=run_unknown')).status,502);
    assert.equal((await post(base,s.csrf,{id,text,confirmed:true,operationId:op})).status,409);
    const audit=await(await fetch(base+'/api/audit')).json();assert.equal(audit.rows[0].phase,live?'accepted':'demo');assert.equal(audit.rows[0].operationId,op);assert.ok(!JSON.stringify(audit).includes(text));
    const worktrees=await(await fetch(base+'/api/worktrees')).json();assert.equal(worktrees.worktrees.length,1);
    const history=await(await fetch(base+'/api/history?id='+encodeURIComponent(id))).json();assert.equal(history.history.messages.length,1);
    assert.equal((await fetch(base+'/api/history?id=orca_session_id:unknown')).status,502);
   }finally{p.kill();await rm(data,{recursive:true,force:true})}
 }
});

test('audit survives restart and refuses a duplicate operation id',async()=>{
 const data=await mkdtemp(join(tmpdir(),'orca-restart-test-'));
 let p;
 try{
  let started=await start(false,18890,data);p=started.p;let base=started.base;
  let s=await(await fetch(base+'/api/session')).json();
  let graph=await(await fetch(base+'/api/snapshot')).json();
  const id=graph.agents[0].id, operationId='restart-dedupe', text='test message';
  assert.equal((await post(base,s.csrf,{id,text,confirmed:true,operationId})).status,200);
  p.kill();await once(p,'exit');
  started=await start(false,18890,data);p=started.p;base=started.base;
  s=await(await fetch(base+'/api/session')).json();
  assert.equal((await post(base,s.csrf,{id,text,confirmed:true,operationId})).status,409);
  const a=await(await fetch(base+'/api/audit')).json();assert.equal(a.rows[0].operationId,operationId);
  assert.ok(!JSON.stringify(a).includes(text));
 }finally{if(p&&!p.killed){p.kill();await once(p,'exit')}await rm(data,{recursive:true,force:true})}
});

test('Markdown demo endpoints, confirmed handoff, stale and blocked ticket rejection',async()=>{
 const {p,base,data}=await start(false,18891);
 try{
  const s=await(await fetch(base+'/api/session')).json();
  const native=await(await fetch(base+'/api/snapshot')).json();
  const projects=await(await fetch(base+'/api/tracker/projects')).json();assert.equal(projects.projects[0].id,'demo-markdown');
  const features=await(await fetch(base+'/api/tracker/features?project=demo-markdown')).json();assert.equal(features.features.length,3);
  const f=await(await fetch(base+'/api/tracker/feature?project=demo-markdown&feature=change-button')).json();assert.equal(f.tickets.filter(t=>t.dispatchable).length,2);
  const payload={id:native.agents[0].id,project:'demo-markdown',feature:'change-button',ticket:'02-implementation.md',revision:f.revision,operationId:'tracker-test-op',confirmed:true};
  const send=(b,origin=base)=>fetch(base+'/api/tracker/handoff',{method:'POST',headers:{'Content-Type':'application/json','Origin':origin,'X-CSRF-Token':s.csrf},body:JSON.stringify(b)});
  assert.equal((await send(payload,'https://foreign.example')).status,403);
  assert.equal((await send({...payload,confirmed:false})).status,400);
  assert.equal((await send({...payload,revision:'0'.repeat(64)})).status,409);
  assert.equal((await send({...payload,ticket:'04-review.md'})).status,409);
  assert.equal((await send(payload)).status,200);
  assert.equal((await send(payload)).status,409);
  const audit=await(await fetch(base+'/api/audit')).json();assert.equal(audit.rows[0].trackerTicket,'02-implementation.md');assert.ok(!JSON.stringify(audit).includes('Канонический tracker root'));
  const after=await(await fetch(base+'/api/tracker/feature?project=demo-markdown&feature=change-button')).json();assert.equal(f.revision,after.revision);assert.equal(after.tickets[1].status,'ready-for-agent');
 }finally{p.kill();await rm(data,{recursive:true,force:true})}
});

test('real local Markdown plus mock Orca, separate source state, audited read-only handoff',async()=>{
 const data=await mkdtemp(join(tmpdir(),'orca-local-tracker-http-'));
 const repo=join(data,'repo'),feature=join(repo,'.scratch','change'),issue=join(feature,'issues','01-task.md'),config=join(data,'projects.json');
 await mkdir(join(feature,'issues'),{recursive:true});await writeFile(join(feature,'spec.md'),'# Spec');
 await writeFile(issue,'# 01: Task\n\n**Status:** ready-for-agent\n\n**Blocked by:** None\n\n- [ ] criterion');
 await writeFile(config,JSON.stringify({projects:[{id:'p',name:'Project',repoRoot:repo}]}));
 let child;
 try{
  const {p,base}=await start(true,18892,data,{ORCA_CONTROL_PROJECTS_FILE:config});child=p;
  const auth=await(await fetch(base+'/api/session')).json();
  const native=await(await fetch(base+'/api/snapshot')).json();
  const f=await(await fetch(base+'/api/tracker/feature?project=p&feature=change')).json();
  const before=await readFile(issue,'utf8');assert.equal(f.source,'local');assert.equal(f.tickets[0].dispatchable,true);
  const payload={id:native.agents[0].id,project:'p',feature:'change',ticket:'01-task.md',revision:f.revision,operationId:'local-test-id',confirmed:true};
  const r=await fetch(base+'/api/tracker/handoff',{method:'POST',headers:{'Content-Type':'application/json','Origin':base,'X-CSRF-Token':auth.csrf},body:JSON.stringify(payload)});
  assert.equal(r.status,200);const receipt=await r.json();assert.equal(receipt.accepted,true);assert.ok(receipt.receipt.text.includes('01-task.md'));assert.ok(!receipt.receipt.text.includes('- [ ] criterion'));
  assert.equal(await readFile(issue,'utf8'),before);
  await writeFile(issue,before.replace('ready-for-agent','claimed'));
  const r2=await fetch(base+'/api/tracker/handoff',{method:'POST',headers:{'Content-Type':'application/json','Origin':base,'X-CSRF-Token':auth.csrf},body:JSON.stringify({...payload,operationId:'local-test-id2'})});assert.equal(r2.status,409);
 }finally{if(child)child.kill();await rm(data,{recursive:true,force:true})}
});
