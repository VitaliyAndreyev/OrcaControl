import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { demo } from './demo.mjs';
const exec=promisify(execFile), root=new URL('./public/',import.meta.url);
const cli=process.env.ORCA_CLI || (process.platform==='linux' ? 'orca-ide' : 'orca');
const live=process.argv.includes('--live'), port=Number(process.env.PORT||8788), token=randomBytes(32).toString('hex');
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
const runId=o=>norm(o,['id','runId','run_id']);
function problem(e){return String(e.message||e).slice(0,1000)}
async function snapshot(id){
 const runs=await getRuns(), active=id||runId(runs[0]); 
 if(!active)return {mode:live?'live':'demo',runs,agents:await getAgents(),tasks:[],gates:[],messages:[],errors:[]};
 if(!validId(active,'run_') || !runs.some(r=>runId(r)===active))throw new Error('Unknown run ID');
 if(!live)return {mode:'demo',runId:active,...demoState,errors:[]};
 const errors=[];
 const safe=async(key,fn)=>{try{return await fn()}catch(e){errors.push({section:key,message:problem(e)});return null}};
 // Explicit run selection; peek does not consume the coordinator inbox.
 const [tasks,gates,messages,agents]=await Promise.all([
 safe('tasks',async()=>list(await call(['orchestration','task-list','--run',active]),'tasks')),
 safe('gates',async()=>list(await call(['orchestration','gate-list','--run',active]),'gates')),
 safe('messages',async()=>list(await call(['orchestration','check','--run',active,'--peek']),'messages')),
 safe('agents',getAgents)]);
 return {mode:'live',runId:active,runs,tasks,gates,messages,agents,errors};
}
function write(res,status,body,type='application/json; charset=utf-8'){
 res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",'Referrer-Policy':'no-referrer'});
 res.end(typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body));
}
async function body(req){
 if(req.headers['content-type']!=='application/json')throw new Error('Expected application/json');
 let str=''; for await(const chunk of req){str+=chunk;if(str.length>18000)throw new Error('Request too large')};return JSON.parse(str||'{}');
}
const assets={'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8']};
const server=http.createServer(async(req,res)=>{
 const host=req.headers.host;
 if(!['127.0.0.1:'+port,'localhost:'+port].includes(host))return write(res,403,{error:'Only loopback host allowed'});
 const u=new URL(req.url,'http://'+host);
 try {
   if(req.method==='GET' && assets[u.pathname]){const [f,t]=assets[u.pathname];return write(res,200,await readFile(new URL(f,root)),t)}
   if(req.method==='GET'&&u.pathname==='/api/session')return write(res,200,{mode:live?'live':'demo',csrf:token});
   if(req.method==='GET'&&u.pathname==='/api/snapshot')return write(res,200,await snapshot(u.searchParams.get('run')));
   if(req.method==='POST'&&u.pathname==='/api/message'){
     if(req.headers.origin!=='http://'+host || req.headers['x-csrf-token']!==token)return write(res,403,{error:'Invalid request origin or token'});
     const {id,text,confirmed}=await body(req);
     if(confirmed!==true||!safeSession(id)||typeof text!=='string'||text.trim().length<1||text.length>10000||text.trimStart().startsWith('--'))return write(res,400,{error:'Invalid or unconfirmed message'});
     const agents=await getAgents();
     if(!agents.some(a=>sessionId(a)===id))return write(res,404,{error:'Agent not present on this host'});
     if(!live){demoState.messages.unshift({type:'user',subject:'Команда отправлена (демо)',body:text,sender:'Пользователь'});return write(res,200,{demo:true,accepted:true})}
     // Native Orca chat API: requests are queued by Orca; no coordinator reassignment or terminal injection.
     const result=await call(['agent','send',id,text]);
     return write(res,200,{demo:false,receipt:result});
   }
   write(res,404,{error:'Not found'});
 }catch(e){write(res,502,{error:problem(e)})}
});
server.listen(port,'127.0.0.1',()=>console.log('Orca Control · '+(live?'LIVE':'DEMO')+' · http://127.0.0.1:'+port));
