export const TRIAGE_ROLES=['needs-triage','needs-info','ready-for-agent','ready-for-human','wontfix'];
export const featureName=s=>typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(s)&&s!=='.'&&s!=='..';
export const ticketName=s=>typeof s==='string'&&/^\d{2,4}-[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}\.md$/.test(s);
const stripped=s=>String(s||'').trim().replace(/^\x60([^\x60]+)\x60$/,'$1').trim();
const ID=s=>String(Number(s)).padStart(2,'0');
function meaningfulLines(markdown){
 let fence=null, comment=false, rows=[];
 for(const raw of markdown.replace(/^\uFEFF/,'').split(/\r?\n/)){
   let line=raw;
   if(comment){if(line.includes('-->'))comment=false;continue}
   if(line.includes('<!--')){const i=line.indexOf('<!--');if(!line.slice(i).includes('-->'))comment=true;line=line.slice(0,i)}
   const f=line.match(/^\s*(`{3,}|~{3,})/);
   if(f){if(!fence)fence={char:f[1][0],len:f[1].length};else if(f[1][0]===fence.char&&f[1].length>=fence.len)fence=null;continue}
   if(fence||/^\s*>/.test(line))continue;
   if(/^\s*#{2,6}\s+Comments\s*#*\s*$/i.test(line))break;
   rows.push(line);
 }
 return rows;
}
function meta(line,field){
 const rx=new RegExp('^ {0,3}(?:\\*\\*)?'+field+'(?:\\*\\*)?\\s*:(?:\\*\\*)?\\s*(.*?)\\s*$','i');
 const m=line.match(rx);return m?stripped(m[1].replace(/\*\*$/,'')):null;
}
function blockRefs(lines){
 const found=[];
 for(let i=0;i<lines.length;i++){
   const line=lines[i], v=meta(line,'Blocked by');
   if(v===null&&!/^\s*#{2,6}\s+Blocked by\s*:?\s*#*\s*$/i.test(line))continue;
   let text=v||'';
   for(let j=i+1;j<lines.length;j++){
    const next=lines[j];if(/^\s*#/.test(next)||meta(next,'Status')!==null||meta(next,'Type')!==null||meta(next,'What to build')!==null||meta(next,'Blocked by')!==null||/^\s*[-*+]\s*\[[ xX]\]/.test(next))break;
    if(/^\s*[-*+]\s+/.test(next)){text+=(text?', ':'')+next.replace(/^\s*[-*+]\s+/,'').trim();i=j;continue}
    if(!next.trim())continue;break;
   }
   found.push(text);
 }
 return found;
}
const isNone=v=>/^(?:none(?:\s*\([^)]*\))?|no blockers|no dependencies|n\/a|нет|—|-|\[\])\.?$/i.test(v.trim());
function resolveRef(raw,tickets){
 let r=raw.trim().replace(/^[-*+]\s+/,'');if(!r)return {error:'пустая ссылка'};
 // A Markdown link must refer only to a local ticket name, never a remote URL or path traversal.
 const link=r.match(/^\[[^\]]+\]\(([^)]+)\)$/);
 if(link){let target=link[1].trim().replace(/^\.\//,'');if(!ticketName(target))return {error:'не локальная ссылка '+raw};return tickets.filter(t=>t.filename===target).length===1?{id:target}:{error:'неизвестная ссылка '+raw}}
 r=stripped(r);
 if(ticketName(r)){return tickets.filter(t=>t.filename===r).length===1?{id:r}:{error:'неизвестный файл '+r}}
 const bare=r.match(/^(?:#\s*)?(\d{1,4})$/);
 if(bare){const candidates=tickets.filter(t=>t.number===ID(bare[1]));return candidates.length===1?{id:candidates[0].filename}:{error:'неоднозначный или неизвестный номер '+r}}
 const slugMatches=tickets.filter(t=>t.filename.slice(0,-3)===r);
 if(slugMatches.length===1)return {id:slugMatches[0].filename};
 const named=r.match(/^(?:#\s*)?(\d{1,4})\s*[:.\-–—]\s*(.+)$/);
 if(named){const candidates=tickets.filter(t=>t.number===ID(named[1])&&t.title.toLowerCase()===named[2].trim().toLowerCase());return candidates.length===1?{id:candidates[0].filename}:{error:'номер с неподтверждённым названием '+r}}
 const candidates=tickets.filter(t=>t.title.toLowerCase()===r.toLowerCase());
 return candidates.length===1?{id:candidates[0].filename}:{error:'не распознана зависимость '+r};
}
export function parseTicket(filename,markdown,labelMap={}){
 if(!ticketName(filename))throw Error('Invalid ticket filename');
 const lines=meaningfulLines(markdown), problems=[], number=ID(filename.split('-')[0]);
 const titleLine=lines.find(x=>/^\s*#\s+\S/.test(x));
 if(!titleLine)problems.push('Не найден заголовок Issue.');
 const title=titleLine?titleLine.trim().replace(/^#\s+/,'').replace(/^\d{1,4}[:.\-–—]\s*/,'').trim():filename;
 const statuses=lines.map(l=>meta(l,'Status')).filter(v=>v!==null);
 const typeFields=lines.map(l=>meta(l,'Type')).filter(v=>v!==null);
 if(statuses.length!==1||!statuses[0])problems.push('Требуется ровно одно поле Status.');
 if(typeFields.length>1)problems.push('Повтор Type.');
 const rawStatus=statuses[0]||'', triage=TRIAGE_ROLES.includes(rawStatus)?rawStatus:(Object.hasOwn(labelMap,rawStatus)&&TRIAGE_ROLES.includes(labelMap[rawStatus])?labelMap[rawStatus]:null);
 // Only a clearly resolved issue is regarded as done. Raw statuses are always retained.
 const resolved=rawStatus.toLowerCase()==='resolved';
 const known=resolved||rawStatus==='claimed'||rawStatus==='open'||triage!==null;
 if(rawStatus&&!known)problems.push('Неизвестный Status: '+rawStatus);
 const blocked=blockRefs(lines);
 if(blocked.length!==1||!blocked[0])problems.push('Требуется однозначное поле Blocked by.');
 let refs=[];
 if(blocked.length===1&&blocked[0]&&!isNone(blocked[0]))refs=blocked[0].split(/[,;\n]+/).map(x=>x.trim()).filter(Boolean);
 const checks=lines.map(x=>x.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.+)$/)).filter(Boolean).map(m=>({checked:m[1].toLowerCase()==='x',text:m[2]}));
 return {filename,number,title,status:rawStatus||'(нет Status)',triage,resolved,type:typeFields[0]||null,refs,deps:[],checks,problems,markdown};
}
export function parseFeature({feature,spec,map,issues,labelMap={},readProblems=[]}){
 const tickets=issues.map(o=>parseTicket(o.filename,o.markdown,labelMap)).sort((a,b)=>Number(a.number)-Number(b.number)||a.filename.localeCompare(b.filename));
 const problems=[...readProblems], byId=new Map(tickets.map(t=>[t.filename,t]));
 const num=new Map();for(const t of tickets){if(num.has(t.number)){t.problems.push('Дубликат номера '+t.number);num.get(t.number).problems.push('Дубликат номера '+t.number)}else num.set(t.number,t)}
 for(const t of tickets){
  for(const raw of t.refs){const r=resolveRef(raw,tickets);if(r.error)t.problems.push(r.error);else if(r.id===t.filename)t.problems.push('Самозависимость '+r.id);else if(!t.deps.includes(r.id))t.deps.push(r.id)}
 }
 const visiting=new Set(), visited=new Set(), cyclic=new Set();
 function visit(id,stack=[]){if(visiting.has(id)){const i=stack.indexOf(id);for(const x of stack.slice(i))cyclic.add(x);return}if(visited.has(id))return;visiting.add(id);for(const p of byId.get(id)?.deps||[])visit(p,[...stack,id]);visiting.delete(id);visited.add(id)}
 for(const t of tickets)visit(t.filename);
 for(const id of cyclic)byId.get(id).problems.push('Циклическая зависимость.');
 const planningOnly=map!==null&&map!==undefined;
 if(!spec&&!map)problems.push('Не найден spec.md или map.md.');
 if(spec&&map)problems.push('Есть spec.md и map.md одновременно; режим неоднозначен.');
 // Any unread/truncated file or malformed dependency means we cannot establish the complete frontier.
 const globalUnsafe=problems.length>0||tickets.some(t=>t.problems.length>0);
 for(const t of tickets){
  const missing=t.deps.filter(id=>!byId.get(id)?.resolved);
  t.unresolved=missing; 
  t.dispatchable=!!spec&&!planningOnly&&!t.type&&!globalUnsafe&&t.triage==='ready-for-agent'&&!t.resolved&&missing.length===0;
  t.readiness=t.resolved?'resolved':t.dispatchable?'candidate':t.problems.length||missing.length||globalUnsafe?'blocked':t.triage||t.status;
 }
 return {feature,kind:planningOnly?'wayfinder':'implementation',spec:spec??null,map:map??null,tickets,problems,globalUnsafe};
}
