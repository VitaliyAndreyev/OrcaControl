import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, mkdir, appendFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { demo } from './demo.mjs';
import { makeTracker } from './tracker.mjs';
const exec=promisify(execFile), root=new URL('./public/',import.meta.url);
const cli=process.env.ORCA_CLI || (process.platform==='linux' ? 'orca-ide' : 'orca');
const live=process.argv.includes('--live'), port=Number(process.env.PORT||8788), token=randomBytes(32).toString('hex');
const auditDir=process.env.ORCA_CONTROL_DATA || join(homedir(),'.orca-control');
const auditPath=join(auditDir,'audit.jsonl');
let auditRows=[], operationIds=new Set(), auditError=null;
try{
 await mkdir(auditDir,{recursive:true,mode:0o700});
 let old='';try{old=await readFile(auditPath,'utf8')}catch(e){if(e.code!=='ENOENT')throw e}
 for(const line of old.split('\n').filter(Boolean)){
  const row=JSON.parse(line);auditRows.push(row);if(row.operationId)operationIds.add(row.operationId);
 }
}catch(e){auditError='Audit unavailable: '+String(e.message).slice(0,200)}
async function journal(row){
 if(auditError)throw Error(auditError);
 const event={time:new Date().toISOString(),mode:live?'live':'demo',...row};
 try{await appendFile(auditPath,JSON.stringify(event)+'\n',{mode:0o600});auditRows.push(event);return event}
 catch(e){auditError='Audit write failed; further sends blocked';throw Error(auditError)}
}
function auditView(){
 const latest=new Map();for(const r of auditRows)latest.set(r.operationId,r);
 return [...latest.values()].slice(-250).reverse().map(r=>r.phase==='intent'?{...r,phase:'unknown'}:r)
}
const tracker=await makeTracker({configFile:process.env.ORCA_CONTROL_PROJECTS_FILE,live});
const validId=(x,prefix)=>typeof x==='string' && x.length<180 && new RegExp('^'+prefix+'[a-zA-Z0-9_.:-]+$').test(x);
const safeSession=x=>validId(x,'orca_session_id:');
function list(result,key){
 if(Array.isArray(result))return result;
 if(Array.isArray(result?.[key]))return result[key];
 throw new Error('Orca returned an unrecognized '+key+' format. Verify the installed CLI version.');
}
function unwrap(x){
 if(x?.ok!==true || !('result' in x))throw new Error('Orca refused the command: '+String(x?.error?.message||x?.error?.code||'unknown response'));
 return x.result;
}
async function call(args){
 if(!live)throw new Error('Live CLI unavailable in demo');
 let stdout;
 try{({stdout}=await exec(cli,[...args,'--json'],{shell:false,windowsHide:true,timeout:15000,maxBuffer:2*1024*1024,cwd:process.cwd()}))}
 catch(e){throw new Error(e.code==='ENOENT'?'Orca CLI not found: '+cli:'Orca command failed or timed out: '+String(e.stderr||e.message).slice(0,800))}
 return unwrap(JSON.parse(stdout.trim()));
}
const norm=(o,keys)=>{for(const k of keys)if(o?.[k]!=null && o[k]!== '')return o[k]}; 
function sessionId(o){const v=norm(o,['orcaSessionId','orca_session_id','sessionId','session_id','id']);if(typeof v!=='string')return '';return v.startsWith('orca_session_id:')?v:'orca_session_id:'+v}
let demoState=structuredClone(demo);
async function getRuns(){return live?list(await call(['orchestration','run-list']),'runs'):demoState.runs}
async function getAgents(){return live?list(await call(['agent','list']),'agents'):demoState.agents}
async function getWorktrees(){return live?list(await call(['worktree','ps']),'worktrees'):[{id:'workspace_demo',name:'Demo repository',branch:'feature/example',state:'in-review',path:'(demo)'}]}
async function agentHistory(id){if(!safeSession(id)||!(await getAgents()).some(a=>sessionId(a)===id))throw Error('Unknown agent');return live?await call(['agent','read',id,'--limit','10']):{state:'demo',messages:[{role:'assistant',content:'Демонстрация истории. Реальные сообщения не читаются.'}]}}

const runId=o=>norm(o,['id','runId','run_id']);
function problem(e){return String(e.message||e).slice(0,1000)}
async function snapshot(id){
 const runs=await getRuns(), active=id||runId(runs[0]); 
 if(!active)return {mode:live?'live':'demo',runs,agents:await getAgents(),tasks:[],gates:[],messages:[],errors:[],observedAt:new Date().toISOString()};
 if(!validId(active,'run_') || !runs.some(r=>runId(r)===active))throw new Error('Unknown run ID');
 if(!live)return {mode:'demo',runId:active,...demoState,errors:[],observedAt:new Date().toISOString()};
 const errors=[];
 const safe=async(key,fn)=>{try{return await fn()}catch(e){errors.push({section:key,message:problem(e)});return null}};
 // Explicit run selection; peek does not consume the coordinator inbox.
 const [tasks,gates,messages,agents]=await Promise.all([
 safe('tasks',async()=>list(await call(['orchestration','task-list','--run',active]),'tasks')),
 safe('gates',async()=>list(await call(['orchestration','gate-list','--run',active]),'gates')),
 safe('messages',async()=>list(await call(['orchestration','check','--run',active,'--peek']),'messages')),
 safe('agents',getAgents)]);
 return {mode:'live',runId:active,runs,tasks,gates,messages,agents,errors,observedAt:new Date().toISOString()};
}
const snapshotCache=new Map(), snapshotPending=new Map();
async function readSnapshot(id,fresh=false){
 if(!live)return snapshot(id);
 const key=id||'default';if(!validId(key,'run_')&&key!=='default')throw Error('Invalid run ID');
 const cached=snapshotCache.get(key);
 if(!fresh&&cached&&Date.now()-cached.at<20000)return cached.value;
 if(snapshotPending.has(key))return snapshotPending.get(key);
 const pending=snapshot(id).then(value=>{if(snapshotCache.size>=25)snapshotCache.delete(snapshotCache.keys().next().value);snapshotCache.set(key,{at:Date.now(),value});return value}).finally(()=>snapshotPending.delete(key));
 snapshotPending.set(key,pending);return pending;
}
function write(res,status,body,type='application/json; charset=utf-8'){
 res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",'Referrer-Policy':'no-referrer'});
 res.end(typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body));
}
async function body(req){
 if(req.headers['content-type']!=='application/json')throw new Error('Expected application/json');
 let chunks=[],size=0; for await(const chunk of req){size+=chunk.length;if(size>64000)throw new Error('Request too large');chunks.push(chunk)};return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');
}
const assets={'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/plan.mjs':['../plan.mjs','text/javascript; charset=utf-8']};
const server=http.createServer(async(req,res)=>{
 const host=req.headers.host;
 if(!['127.0.0.1:'+port,'localhost:'+port].includes(host))return write(res,403,{error:'Only loopback host allowed'});
 const u=new URL(req.url,'http://'+host);
 try {
   if(req.method==='GET' && Object.hasOwn(assets,u.pathname)){const [f,t]=assets[u.pathname];return write(res,200,await readFile(new URL(f,root)),t)}
   if(req.method==='GET'&&u.pathname==='/api/session')return write(res,200,{mode:live?'live':'demo',csrf:token});
   if(req.method==='GET'&&u.pathname==='/api/audit')return write(res,200,{rows:auditView(),error:auditError});
   if(req.method==='GET'&&u.pathname==='/api/worktrees')return write(res,200,{worktrees:await getWorktrees()});
   if(req.method==='GET'&&u.pathname==='/api/history')return write(res,200,{history:await agentHistory(u.searchParams.get('id'))});
   if(req.method==='GET'&&u.pathname==='/api/tracker/projects')return write(res,200,await tracker.catalog());
   if(req.method==='GET'&&u.pathname==='/api/tracker/features')return write(res,200,await tracker.features(u.searchParams.get('project')));
   if(req.method==='GET'&&u.pathname==='/api/tracker/feature')return write(res,200,await tracker.feature(u.searchParams.get('project'),u.searchParams.get('feature')));
   if(req.method==='GET'&&u.pathname==='/api/snapshot')return write(res,200,await readSnapshot(u.searchParams.get('run'),u.searchParams.get('fresh')==='1'));
   if(req.method==='POST'&&['/api/message','/api/tracker/handoff'].includes(u.pathname)){
     if(req.headers.origin!=='http://'+host || req.headers['x-csrf-token']!==token)return write(res,403,{error:'Invalid request origin or token'});
     const params=await body(req);
     const {id,confirmed,operationId:rawId}=params;
     let text=params.text, tracking={};
     if(u.pathname==='/api/tracker/handoff'){
      if(confirmed!==true||!safeSession(id))return write(res,400,{error:'Invalid or unconfirmed tracker handoff'});
      try{const r=await tracker.prepareHandoff(params);text=r.text;tracking=r.meta}catch(e){return write(res,409,{error:problem(e)})}
     }
     if(confirmed!==true||!safeSession(id)||typeof text!=='string'||text.trim().length<1||text.length>10000||text.trimStart().startsWith('--'))return write(res,400,{error:'Invalid or unconfirmed message'});
     const agents=await getAgents();
     const agent=agents.find(a=>sessionId(a)===id);
     if(!agent)return write(res,404,{error:'Agent not present on this host'});
     if(String(agent.surface||agent.kind||'').toLowerCase().includes('terminal'))return write(res,400,{error:'Only chat sessions are supported'});
     const operationId=rawId||randomUUID();
     if(typeof operationId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(operationId))return write(res,400,{error:'Invalid operation id'});
     if(operationIds.has(operationId))return write(res,409,{error:'Duplicate request: inspect audit and Orca; not resent'});
     operationIds.add(operationId); // reserve synchronously before any await
     try{await journal({operationId,phase:'intent',session:id,...tracking})}catch(e){operationIds.delete(operationId);throw e}
     try{
       if(!live){
         demoState.messages.unshift({type:'user',subject:'Команда отправлена (демо)',body:text,sender:'Пользователь'});
         await journal({operationId,phase:'demo',session:id,...tracking});
         return write(res,200,{demo:true,accepted:true,operationId})
       }
       const result=await call(['agent','send',id,text]);
       const accepted=result?.accepted===true;
       const requestId=typeof result?.requestId==='string'&&/^[a-zA-Z0-9_.:-]{1,150}$/.test(result.requestId)?result.requestId:undefined;
       snapshotCache.clear();await journal({operationId,phase:accepted?'accepted':'unknown',session:id,...tracking,...(requestId?{requestId}:{})});
       return write(res,200,{demo:false,receipt:result,operationId,accepted});
     }catch(e){try{await journal({operationId,phase:'unknown',session:id,...tracking})}catch{}return write(res,502,{error:'Send outcome unconfirmed; inspect Orca before retry. '+problem(e),operationId})}
   }
   write(res,404,{error:'Not found'});
 }catch(e){write(res,502,{error:problem(e)})}
});
server.listen(port,'127.0.0.1',()=>console.log('Orca Control · '+(live?'LIVE':'DEMO')+' · http://127.0.0.1:'+port));
