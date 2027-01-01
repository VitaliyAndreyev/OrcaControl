import {lstat,realpath,readdir,open,readFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {resolve,join,relative,isAbsolute,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {parseFeature,featureName,ticketName,TRIAGE_ROLES} from './tracker-core.mjs';
import {trackerDemoProjects,trackerFixtures} from './tracker-demo.mjs';
const LIMIT=256*1024, MAX_FEATURES=150, MAX_ISSUES=100, MAX_TOTAL=4*1024*1024;
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const problem=e=>String(e?.message||e).slice(0,250);
function contained(base,path){const r=relative(base,path);return r===''||(!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep))}
async function safeDir(base,segments=[]){
 const baseStat=await lstat(base);if(!baseStat.isDirectory()||baseStat.isSymbolicLink()||await realpath(base)!==base)throw Error('Configured root changed; restart after review');
 let p=base;
 for(const part of segments){p=join(p,part);const st=await lstat(p);if(!st.isDirectory()||st.isSymbolicLink())throw Error('Directory is not a regular directory: '+part);const actual=await realpath(p);if(!contained(base,actual))throw Error('Directory leaves configured root');p=actual}
 return p;
}
async function readSafe(base,segments,{optional=false}={}){
 const file=segments.at(-1), parent=await safeDir(base,segments.slice(0,-1)).catch(e=>{if(optional&&e.code==='ENOENT')return null;throw e});
 if(parent===null)return null;
 const path=join(parent,file);
 let st;
 try{st=await lstat(path)}catch(e){if(optional&&e.code==='ENOENT')return null;throw e}
 if(st.isSymbolicLink()||!st.isFile()||st.size>LIMIT)throw Error('Unsupported or oversized file: '+file);
 const actual=await realpath(path);if(!contained(base,actual))throw Error('File leaves configured root: '+file);
 const fd=await open(actual,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
 try{const before=await fd.stat();if(!before.isFile()||before.size>LIMIT)throw Error('Oversized file: '+file);
  const buffer=Buffer.alloc(LIMIT+1);let n=0;while(n<buffer.length){const got=await fd.read(buffer,n,buffer.length-n,null);if(got.bytesRead===0)break;n+=got.bytesRead}if(n>LIMIT)throw Error('Oversized file: '+file);
  const after=await fd.stat();if(before.size!==after.size||before.mtimeMs!==after.mtimeMs||n!==after.size)throw Error('File changed during scan: '+file);
  return new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,n));
 }finally{await fd.close()}
}
async function rootDir(path){if(!isAbsolute(path))throw Error('Absolute directory paths required');const st=await lstat(path);if(!st.isDirectory()||st.isSymbolicLink())throw Error('Root must be a regular directory');return realpath(path)}
function labels(md){
 const result=Object.create(null);if(!md)return result;
 for(const line of md.split(/\r?\n/)){
  const cols=line.split('|').slice(1,-1).map(s=>s.trim().replace(/^`|`$/g,''));
  if(TRIAGE_ROLES.includes(cols[0])&&cols[1]&&cols[1].length<100){if(Object.hasOwn(result,cols[1])&&result[cols[1]]!==cols[0])throw Error('Ambiguous triage label mapping');result[cols[1]]=cols[0]}
 }
 return result;
}
async function configuredProjects(file){
 if(!file)return [];
 if(!isAbsolute(file))throw Error('Config path must be absolute');
 const st=await lstat(file);if(!st.isFile()||st.isSymbolicLink()||st.size>LIMIT)throw Error('Invalid projects config');
 const data=JSON.parse(await readFile(file,'utf8'));
 if(!Array.isArray(data.projects)||data.projects.length>30)throw Error('Config requires projects array (max 30)');
 const seen=new Set(), roots=new Set(), out=[];
 for(const raw of data.projects){
  if(!raw||!featureName(raw.id)||seen.has(raw.id)||typeof raw.name!=='string'||!raw.name.trim()||raw.name.length>150||typeof raw.repoRoot!=='string'||(raw.trackerRoot!==undefined&&typeof raw.trackerRoot!=='string'))throw Error('Invalid or duplicate project entry');
  seen.add(raw.id);const item={id:raw.id,name:raw.name,source:'local'};
  try{
   item.repoRoot=await rootDir(raw.repoRoot);
   item.root=raw.trackerRoot?await rootDir(raw.trackerRoot):await safeDir(item.repoRoot,['.scratch']);
   const key=process.platform==='win32'?item.root.toLowerCase():item.root;
   if(roots.has(key))throw Error('Canonical tracker root already selected for another project');roots.add(key)
   const tri=await readSafe(item.repoRoot,['docs','agents','triage-labels.md'],{optional:true});item.labelMap=labels(tri);
   item.shared=!!raw.trackerRoot;
  }catch(e){item.error=problem(e)}
  out.push(item)
 }
 return out;
}
export async function makeTracker({configFile,live=false}={}){
 let projects=[], configError=null, demoMode=!configFile&&!live;
 try{projects=demoMode?trackerDemoProjects:await configuredProjects(configFile)}catch(e){configError=problem(e)}
 async function find(id){const p=projects.find(x=>x.id===id);if(!p)throw Error('Unknown configured project');if(p.error)throw Error(p.error);return p}
 async function catalog(){
  return {projects:projects.map(({id,name,source,shared,error})=>({id,name,source,shared:!!shared,error:error||null})),error:configError,configured:!!configFile};
 }
 async function features(project){
  const p=await find(project);if(p.source==='demo')return {project,features:p.features,source:'demo',problems:[]};
  await safeDir(p.root);const listed=await readdir(p.root,{withFileTypes:true});
  if(listed.length>MAX_FEATURES*4)throw Error('Tracker root has too many entries');
  const dirs=listed.filter(x=>x.isDirectory()&&featureName(x.name)).sort((a,b)=>a.name.localeCompare(b.name));if(dirs.length>MAX_FEATURES)throw Error('Too many feature folders (maximum 150)');
  const problems=listed.filter(x=>x.isSymbolicLink()).map(x=>'Skipped linked directory: '+x.name);
  const rows=[];for(const entry of dirs){
    try{const dir=await safeDir(p.root,[entry.name]);const names=await readdir(dir,{withFileTypes:true});
      const hasSpec=names.some(x=>x.name==='spec.md'&&x.isFile()), hasMap=names.some(x=>x.name==='map.md'&&x.isFile()), hasIssues=names.some(x=>x.name==='issues'&&x.isDirectory());
      if(hasSpec||hasMap||hasIssues)rows.push({id:entry.name,kind:hasMap?'wayfinder':'implementation',spec:hasSpec,issues:hasIssues});
    }catch(e){problems.push(entry.name+': '+problem(e))}
  }
  return {project,features:rows,source:'local',problems};
 }
 async function feature(project,id){
  const p=await find(project);if(!featureName(id))throw Error('Invalid feature ID');
  if(p.source==='demo'){if(!Object.hasOwn(trackerFixtures,id))throw Error('Unknown demo feature');const f=parseFeature({feature:id,...trackerFixtures[id]});return {...f,project,source:'demo',revision:hash(f),observedAt:new Date().toISOString()}}
  await safeDir(p.root,[id]);
  const readProblems=[];const get=async(path)=>{try{return await readSafe(p.root,path,{optional:true})}catch(e){readProblems.push(path.join('/')+': '+problem(e));return null}};
  const spec=await get([id,'spec.md']), map=await get([id,'map.md']);
  let entries=[];
  try{const dir=await safeDir(p.root,[id,'issues']);entries=await readdir(dir,{withFileTypes:true})}catch(e){if(e.code!=='ENOENT')readProblems.push('issues: '+problem(e))}
  if(entries.length>MAX_ISSUES*4)throw Error('Issues folder has too many entries');
  const issueEntries=entries.filter(x=>ticketName(x.name)).sort((a,b)=>a.name.localeCompare(b.name));
  if(issueEntries.length>MAX_ISSUES)throw Error('Too many issues (maximum 100)');
  for(const entry of entries)if(entry.isSymbolicLink()||(/\.md$/i.test(entry.name)&&!ticketName(entry.name)))readProblems.push('Unsupported file in issues: '+entry.name);
  const issues=[];let total=Buffer.byteLength(spec||'')+Buffer.byteLength(map||'');
  for(const entry of issueEntries){const markdown=await get([id,'issues',entry.name]);if(markdown===null){readProblems.push('Unreadable ticket: '+entry.name);continue}total+=Buffer.byteLength(markdown);if(total>MAX_TOTAL)throw Error('Feature exceeds size limit');issues.push({filename:entry.name,markdown})}
  const parsed=parseFeature({feature:id,spec,map,issues,labelMap:p.labelMap,readProblems});
  return {...parsed,project,source:'local',revision:hash({project,id,spec,map,issues,readProblems,labelMap:p.labelMap}),observedAt:new Date().toISOString()};
 }
 async function prepareHandoff({project,feature:featureId,ticket,revision}){
  if(!ticketName(ticket)||typeof revision!=='string'||!/^[a-f0-9]{64}$/.test(revision))throw Error('Invalid ticket or revision');
  const p=await find(project);
  if(p.source==='local'&&!live)throw Error('Real project sending is disabled in demo mode');
  const f=await feature(project,featureId);if(f.revision!==revision)throw Error('Tracker changed since it was viewed. Refresh and review again.');
  const t=f.tickets.find(t=>t.filename===ticket);if(!t?.dispatchable)throw Error('Ticket is not a confirmed candidate for execution');
  const ref=p.source==='demo'?'(synthetic demo)/.scratch':p.root;
  const path=p.source==='demo'?ref+'/'+featureId+'/issues/'+ticket:join(p.root,featureId,'issues',ticket);
  return {text:'Пользователь просит рассмотреть существующий локальный тикет Matt Pocock. Проект: '+p.name+'. Канонический tracker root: '+JSON.stringify(ref)+'. Файл тикета: '+JSON.stringify(path)+'. Прочитай существующий тикет и связанную спецификацию в том же feature. Сверь Status, зависимости, настройки docs/agents/issue-tracker.md и текущие Dispatch в Orca; не создавай дубликаты. Не меняй исходные Markdown или Git без отдельного согласования пользователя; не выполняй commit/push/merge. Сначала подтверди соответствие и план, не запускай работника или выполнение автоматически. Если путь недоступен или состояние изменилось, остановись и сообщи.',meta:{trackerProject:project,trackerFeature:featureId,trackerTicket:ticket,trackerRevision:revision}};
 }
 return {catalog,features,feature,prepareHandoff};
}
