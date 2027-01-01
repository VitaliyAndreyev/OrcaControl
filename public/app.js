import {template,validatePlan,planMarkdown,handoff} from '/plan.mjs';
const $=q=>document.querySelector(q);
let csrf='', mode='demo', data={}, current='', tab='attention', selected=null, busy=false, loading=false;
let online=false, auxEpoch=0, planDraft=null, savedPlan=null;
const planKey='orca-control-plan-v02';
try{const p=JSON.parse(localStorage.getItem(planKey)||'null');const v=validatePlan(p);if(v.valid)savedPlan=v.plan}catch{}
planDraft=structuredClone(savedPlan||template);
const statuses={completed:'Готово',dispatched:'В работе',pending:'Ожидает',ready:'Готово к запуску',blocked:'Заблокировано',failed:'Ошибка',working:'В работе',done:'Завершён',idle:'Свободен',active:'Активна',needs_you:'Нужен ответ'};
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=String(text);return e}
function first(o,...ks){for(const k of ks)if(o?.[k]!=null && o[k]!== '')return o[k]}
function id(o){return String(first(o,'id','taskId','task_id','runId','run_id')||'')}
function title(o){return String(first(o,'title','name','displayName','display_name','agentName','agent_name','taskTitle','task_title','objective','spec')||id(o)||'Без названия')}
function state(o){return String(first(o,'status','state')||'unknown')}
function deps(o){let v=first(o,'deps','dependencies','dependencyIds','dependency_ids');if(typeof v==='string'){try{v=JSON.parse(v)}catch{v=v.split(',').map(x=>x.trim()).filter(Boolean)}}return Array.isArray(v)?v.map(x=>typeof x==='object'?id(x):String(x)):[]}
function agentId(o){let x=String(first(o,'orcaSessionId','orca_session_id','sessionId','session_id','id')||'');return !x?'':x.startsWith('orca_session_id:')?x:'orca_session_id:'+x}
function asText(v){return v==null?'':typeof v==='string'?v:JSON.stringify(v,null,2)}
function badge(s){return el('span','status '+s.replace(/[^\w-]/g,''),statuses[s]||s)}
function setToast(t,err=false){$('#toast').textContent=t;$('#toast').className=err?'error':''}
async function request(path,opts){const r=await fetch(path,{cache:'no-store',...opts});const j=await r.json();if(!r.ok)throw Error(j.error||'Ошибка сервера');return j}
function selectTab(name){tab=name;auxEpoch++;document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));selected=null;$('#details').hidden=true;renderView();if(['audit','worktrees'].includes(name))reloadAux(name);if(name==='tracker')loadTrackerCatalog()}
async function reload(fresh=false){
 if(loading||busy)return;loading=true;$('#refresh').disabled=true;
 try{
  data=await request('/api/snapshot?'+new URLSearchParams({...(current?{run:current}:{}),...(fresh?{fresh:'1'}:{})}));current=data.runId||'';mode=data.mode;online=true;$('#freshness').textContent=data.observedAt?'Обновлено '+new Date(data.observedAt).toLocaleTimeString():'Обновлено сейчас';
  $('#mode').textContent=mode==='live'?'Подключение Orca':'Демо · без подключения';
  const notice=mode==='live'?'Локальный режим. Команды отправляются через Orca в выбранный чат.':'Демонстрационные данные тестового проекта. Действия не запускают реальных агентов.';
  $('#banner').textContent=notice+(data.errors?.length?' · Недоступны: '+data.errors.map(e=>e.section).join(', '):'');
  if(data.errors?.length)$('#banner').title=data.errors.map(e=>e.section+': '+e.message).join('\n');
  $('#runs').replaceChildren();(data.runs||[]).forEach(r=>{const o=el('option','',title(r));o.value=id(r);$('#runs').append(o)});$('#runs').value=current;
  $('#objective').textContent=title((data.runs||[]).find(r=>id(r)===current)||{title:'Нет активных сессий'});
  renderStats();if(!['plan','tracker'].includes(tab)&&!selected)renderView();if(['audit','worktrees'].includes(tab)&&!selected)reloadAux(tab)
 }catch(e){online=false;$('#freshness').textContent='Данные устарели';$('#banner').textContent='Нет актуального соединения: '+e.message;$('#mode').textContent='Ошибка подключения';setToast('Показанные ранее данные могут быть устаревшими.',true)}
 finally{loading=false;$('#refresh').disabled=false}
}
function renderStats(){
 const t=data.tasks;const vals=[['Задачи',t?t.length:'—'],['В работе',t?t.filter(x=>state(x)==='dispatched').length:'—'],['Завершено',t?t.filter(x=>state(x)==='completed').length:'—'],['Согласования',data.gates?data.gates.filter(x=>['pending','open','blocked'].includes(state(x))).length:'—']];
 $('#attention-count').textContent=String(attentionRows().length);$('#stats').replaceChildren(...vals.map(([label,val])=>{let e=el('article','stat');e.append(el('strong','',val),el('p','',label));return e}))
}
function taskCard(t,tasks){const c=el('button','card');c.type='button';c.dataset.taskId=id(t);c.append(badge(state(t)),el('strong','',title(t)));let a=first(t,'agent','harness','assignee','model');if(a)c.append(el('p','',typeof a==='string'?a:asText(a)));
 let parents=deps(t);if(parents.length)c.append(el('div','dependency','Зависит от: '+parents.map(p=>title(tasks.find(x=>id(x)===p)||{id:p})).join(' · ')));
 c.onclick=()=>openDetails('task',id(t));return c}
function empty(text){$('#view').replaceChildren(el('div','empty',text))}
function graph(tasks){ 
 const depths=new Map(), byId=new Map(tasks.map(t=>[id(t),t]));
 function depth(key,seen=new Set()){if(depths.has(key))return depths.get(key);if(seen.has(key)||!byId.has(key))return 0;const path=new Set(seen);path.add(key);const d=Math.min(12,Math.max(-1,...deps(byId.get(key)).filter(x=>byId.has(x)).map(x=>depth(x,path)))+1);depths.set(key,d);return d}
 tasks.forEach(t=>depth(id(t)));
 const scroll=el('div','graph');const inner=el('div','graph-inner');const cols=new Map();
 [...tasks].sort((a,b)=>depth(id(a))-depth(id(b))).forEach(t=>{let d=depth(id(t));if(!cols.has(d)){let col=el('div','column');col.append(el('h3','','ЭТАП '+(d+1)));inner.append(col);cols.set(d,col)}cols.get(d).append(taskCard(t,data.tasks||tasks))});
 scroll.append(inner);$('#view').replaceChildren(scroll);
 requestAnimationFrame(()=>{if(!inner.isConnected)return;const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.classList.add('edges');svg.setAttribute('width',inner.scrollWidth);svg.setAttribute('height',inner.scrollHeight);let r=inner.getBoundingClientRect();const cards=new Map([...inner.querySelectorAll('.card')].map(c=>[c.dataset.taskId,c]));for(const t of tasks){let dest=cards.get(id(t));if(!dest)continue;for(let p of deps(t)){let src=cards.get(p);if(!src)continue;let a=src.getBoundingClientRect(),b=dest.getBoundingClientRect(),x=a.right-r.left,y=a.top+a.height/2-r.top,X=b.left-r.left,Y=b.top+b.height/2-r.top,m=(x+X)/2;let path=document.createElementNS(ns,'path');path.setAttribute('d','M'+x+' '+y+' C'+m+' '+y+' '+m+' '+Y+' '+X+' '+Y);path.setAttribute('class','edge '+(state(byId.get(p))==='completed'?'edge-done':''));svg.append(path)}}inner.prepend(svg)})
}
function board(tasks){const g=el('div','graph');for(const s of ['pending','ready','dispatched','blocked','completed','failed','unknown']){let ts=tasks.filter(t=>s==='unknown'?!['pending','ready','dispatched','blocked','completed','failed'].includes(state(t)):state(t)===s);if(s==='unknown'&&!ts.length)continue;let c=el('div','column');c.append(el('h3','',(statuses[s]||'Другое')+' · '+ts.length));ts.forEach(t=>c.append(taskCard(t,data.tasks||tasks)));g.append(c)}$('#view').replaceChildren(g)}
function row(head,sub,stat,btn){let r=el('article','row');let a=el('div');a.append(el('h3','',head),el('p','muted',sub));r.append(a);if(stat)r.append(badge(stat));if(btn)r.append(btn);return r}
function matches(t){
 const q=$('#search').value.toLocaleLowerCase().trim(), stat=$('#status-filter').value;
 const hay=[title(t),id(t),asText(t.spec),asText(t.agent),asText(t.model),asText(t.result)].join(' ').toLocaleLowerCase();
 return (!q||hay.includes(q))&&(!stat||state(t)===stat);
}
function download(text,name,type='application/json'){const url=URL.createObjectURL(new Blob([text],{type}));let a=el('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)}
function action(label,fn,cls='secondary'){let b=el('button',cls,label);b.type='button';b.onclick=fn;return b}
function attentionRows(){
 const result=[];
 for(const t of data.tasks||[])if(['blocked','failed'].includes(state(t)))result.push({kind:'task',key:id(t),head:title(t),sub:'Задача · '+id(t),stat:state(t)});
 for(const g of data.gates||[])if(['pending','open','blocked','unresolved'].includes(state(g)))result.push({kind:'gate',key:id(g),head:g.question||title(g),sub:'Согласование · '+id(g),stat:state(g)});
 for(const m of data.messages||[])if(['question','escalation','approval','blocker'].includes(String(m.type||'').toLowerCase()))result.push({head:String(m.subject||m.type),sub:asText(first(m,'body','message','payload','text')||m),stat:'needs_you'});
 for(const e of data.errors||[])result.push({head:'Данные недоступны: '+e.section,sub:e.message,stat:'failed'});
 return result;
}
function renderView(){
 $('#filters').hidden=!['graph','board','list'].includes(tab);
 if(tab==='attention'){
  const wrap=el('div','stack');wrap.append(el('h3','section-title','Требует внимания'));
  const a=attentionRows();if(!a.length)wrap.append(el('p','empty',online?'Нет известных блокировок или вопросов.':'Нет подтверждённых актуальных данных.'));
  for(const x of a)wrap.append(row(x.head,x.sub,x.stat,x.kind?action('Открыть',()=>openDetails(x.kind,x.key)):null));
  $('#view').replaceChildren(wrap);return;
 }
 if(tab==='tracker')return empty('Чтение локальных Markdown проектов…');
 if(tab==='plan')return renderPlan();
 if(tab==='audit'||tab==='worktrees'){empty('Загрузка…');return}
 if(['graph','board','list'].includes(tab)){
  if(data.tasks===null)return empty('Состояние задач недоступно. Orca не вернул данные.');
  const ts=(data.tasks||[]).filter(matches);if(!ts.length)return empty('Нет задач, соответствующих фильтру.');
  if(tab==='graph')return graph(ts);
  if(tab==='board')return board(ts);
  const wrap=el('div','stack');for(const t of ts)wrap.append(row(title(t),id(t)+' · '+(asText(t.agent)||'Агент не указан')+' · '+deps(t).join(', '),state(t),action('Детали',()=>openDetails('task',id(t)))));
  $('#view').replaceChildren(wrap);return;
 }
 const wrap=el('div','stack');
 if(tab==='agents'){if(data.agents===null)return empty('Список агентов недоступен.');(data.agents||[]).forEach(a=>{let b=action('Инспектор',()=>openDetails('agent',agentId(a)));wrap.append(row(title(a),[agentId(a),a.surface,a.model,a.workingMode].filter(Boolean).join(' · '),state(a),b))})}
 if(tab==='messages'){if(data.messages===null)return empty('Почтовый ящик недоступен. Сообщения не помечаются прочитанными.');(data.messages||[]).forEach(m=>{let x=row(String(first(m,'subject','type')||'Сообщение'),[asText(first(m,'body','message','payload','text')||m),first(m,'sender','from')].filter(Boolean).join(' · '),null);wrap.append(x)})}
 if(tab==='gates'){if(data.gates===null)return empty('Согласования недоступны.');(data.gates||[]).forEach(g=>{const b=action('Детали',()=>openDetails('gate',id(g)));wrap.append(row(String(first(g,'question','title')||'Согласование'),id(g)+' · '+asText(g.options),state(g),b))})}
 if(!wrap.children.length)return empty('Пока нет данных.');$('#view').replaceChildren(wrap)
}
async function reloadAux(kind){
 const epoch=++auxEpoch;
 try{
  const result=await request(kind==='audit'?'/api/audit':'/api/worktrees');if(tab!==kind||epoch!==auxEpoch)return;
  const wrap=el('div','stack');wrap.append(action('Экспорт JSON',()=>download(JSON.stringify(result,null,2),kind+'.json')));
  if(kind==='audit'){
   if(result.error)wrap.append(el('p','error',result.error));
   for(const a of result.rows||[])wrap.append(row(a.phase+' · '+a.mode,[a.time,a.session,a.operationId,a.requestId,a.trackerProject,a.trackerFeature,a.trackerTicket].filter(Boolean).join(' · '),a.phase==='unknown'?'blocked':null));
  }else for(const a of result.worktrees||[])wrap.append(row(title(a),[a.branch,a.path,a.id,a.repoId].filter(Boolean).join(' · ')||asText(a),state(a)));
  if(wrap.children.length===1)wrap.append(el('p','empty','Нет записей.'));$('#view').replaceChildren(wrap)
 }catch(e){if(tab===kind&&epoch===auxEpoch)empty('Недоступно: '+e.message)}
}
function planInput(parent,label,value,change,area=false,max=200){const l=el('label','',label),f=el(area?'textarea':'input');f.value=value??'';f.maxLength=max;f.addEventListener('input',()=>{change(f.value);$('#plan-validation').textContent='Изменения не сохранены. Нажмите Проверить и сохранить.';document.querySelector('.plan-preview')?.replaceChildren()});l.append(f);parent.append(l);return f}
function renderPlan(){
 const shell=el('div','plan-shell');let top=el('div','plan-header');
 top.append(el('h3','','Локальный редактор плана'),el('p','muted','Черновик не является Run Orca. Сохранённый план остаётся в этом браузере; передача координатору — отдельный шаг.'));
 shell.append(top);
 const notice=el('p','notice-inline','');notice.id='plan-validation';shell.append(notice);const preview=el('div','plan-preview');
 planInput(shell,'Цель',planDraft.title,v=>planDraft.title=v,false,200);
 const tools=el('div','toolbar');
 const check=()=>{const v=validatePlan(planDraft);notice.className=v.valid?'notice-inline':'error notice-inline';notice.textContent=v.valid?'План валиден: '+v.plan.tasks.length+' задач.':v.errors.join('\n');return v};
 tools.append(action('+ Задача',()=>{if(planDraft.tasks.length>=50)return;let n=1;while(planDraft.tasks.some(t=>t.id==='task'+n))n++;planDraft.tasks.push({id:'task'+n,title:'',spec:'',acceptance:'',agent:'',model:'',deps:[]});renderPlan()}),
 action('Шаблон spec → приёмка',()=>{if(confirm('Заменить текущий черновик шаблоном?')){planDraft=structuredClone(template);renderPlan()}}),
 action('Проверить и сохранить',()=>{const v=check();if(v.valid)try{localStorage.setItem(planKey,JSON.stringify(v.plan));savedPlan=v.plan;notice.textContent+=' Сохранено локально.'}catch{notice.textContent+=' Хранилище недоступно; экспортируйте JSON.'}},''),
 action('Показать порядок',()=>{const v=check();if(!v.valid){preview.replaceChildren();return}const left=new Map(v.plan.tasks.map(t=>[t.id,t]));const done=new Set();let layer=1;preview.replaceChildren(el('h3','','Порядок выполнения (локальный план)'));while(left.size){const ready=[...left.values()].filter(t=>t.deps.every(d=>done.has(d)));if(!ready.length)break;const stage=el('div','preview-stage');stage.append(el('strong','','Этап '+layer++));for(const t of ready){stage.append(el('span','preview-node',t.title));left.delete(t.id)}for(const t of ready)done.add(t.id);preview.append(stage)}}),
 action('Экспорт JSON',()=>{const v=check();if(v.valid)download(JSON.stringify(v.plan,null,2),'orca-plan.json')}),
 action('Экспорт MD',()=>{const v=check();if(v.valid)download(planMarkdown(v.plan),'orca-plan.md','text/markdown')}));
 const file=el('input');file.type='file';file.accept='.json,application/json';file.className='file-input';file.setAttribute('aria-label','Импорт JSON плана');
 file.onchange=async()=>{if(!file.files?.[0])return;try{if(file.files[0].size>256000)throw Error('Файл слишком большой');const v=validatePlan(JSON.parse(await file.files[0].text()));if(!v.valid)throw Error(v.errors.join('\n'));if(confirm('Заменить текущий черновик импортом?')){planDraft=v.plan;renderPlan()}}catch(e){notice.textContent=e.message;notice.className='error notice-inline'}};
 let fileLabel=el('label','secondary file-label','Импорт JSON');fileLabel.append(file);tools.append(fileLabel);shell.append(tools,preview);
 planDraft.tasks.forEach((t,i)=>{
  const box=el('article','plan-task');const h=el('div','detailhead');h.append(el('h3','','Тикет '+(i+1)),action('Удалить',()=>{if(confirm('Удалить тикет? Зависимости других задач нужно обновить.')){planDraft.tasks.splice(i,1);renderPlan()}}));box.append(h);
  const grid=el('div','grid2');planInput(grid,'ID',t.id,v=>t.id=v,false,64);planInput(grid,'Название',t.title,v=>t.title=v,false,200);
  planInput(grid,'Агент (пожелание)',t.agent,v=>t.agent=v,false,100);planInput(grid,'Модель (пожелание)',t.model,v=>t.model=v,false,100);box.append(grid);
  planInput(box,'Описание',t.spec,v=>t.spec=v,true,1200);planInput(box,'Критерии приёмки',t.acceptance,v=>t.acceptance=v,true,600);planInput(box,'Зависимости (ID через запятую)',t.deps.join(', '),v=>t.deps=v.split(',').map(d=>d.trim()).filter(Boolean),false,3300);shell.append(box)
 });
 shell.append(action('Передать план координатору',()=>{
  const v=check();if(!v.valid)return;
  const msg=handoff(v.plan,current);
  if(msg.length>10000){notice.textContent='План превышает лимит сообщения OrcaControl. Разбейте его или используйте Markdown вручную.';return}
  const panel=$('#details');panel.hidden=false;panel.className='details';panel.replaceChildren(action('Закрыть',()=>{selected=null;panel.hidden=true}),el('h3','','Передача валидного плана'),el('p','muted','Выберите именно действующего координатора. Сообщение не создаёт нативные задачи напрямую.'));
  selected={kind:'handoff',key:'plan'};compose(panel,msg);panel.scrollIntoView({behavior:'smooth'});
 },''));
 $('#view').replaceChildren(shell);
}
let trackerEpoch=0,trackerProjects=[],trackerFeatureList=[],trackerSelectedProject='',trackerSelectedFeature='',trackerSnapshot=null,trackerView='graph',trackerQuery='',trackerStatus='',trackerTicket=null,trackerProblem='';
const trackerIsCurrent=e=>tab==='tracker'&&trackerEpoch===e;
const trackerBadge=t=>el('span','status '+(t.resolved?'completed':t.dispatchable?'ready':t.problems.length||t.unresolved.length?'blocked':'pending'),t.status);
const trackerReadyText=t=>t.dispatchable?'Кандидат к запуску':t.resolved?'Resolved':t.problems.length?'Ошибка формата':t.unresolved.length?'Есть блокировки':'Не готов к передаче';
async function loadTrackerCatalog(){
 const e=++trackerEpoch;trackerProblem='';trackerSnapshot=null;trackerTicket=null;
 try{
  const c=await request('/api/tracker/projects');if(!trackerIsCurrent(e))return;
  trackerProjects=c.projects||[];trackerProblem=c.error||'';
  if(!trackerProjects.some(p=>p.id===trackerSelectedProject&&!p.error))trackerSelectedProject=trackerProjects.find(p=>!p.error)?.id||'';
  if(!trackerSelectedProject){trackerFeatureList=[];renderTracker();return}
  await loadTrackerFeatures(trackerSelectedProject);
 }catch(err){if(trackerIsCurrent(e)){trackerProblem=err.message;renderTracker()}}
}
async function loadTrackerFeatures(project){
 const e=++trackerEpoch;trackerSelectedProject=project;trackerSnapshot=null;trackerTicket=null;trackerFeatureList=[];trackerProblem='';
 renderTracker();
 try{
  const r=await request('/api/tracker/features?'+new URLSearchParams({project}));if(!trackerIsCurrent(e))return;
  trackerFeatureList=r.features||[];trackerProblem=(r.problems||[]).join('\n');
  if(!trackerFeatureList.some(f=>f.id===trackerSelectedFeature))trackerSelectedFeature=trackerFeatureList[0]?.id||'';
  if(trackerSelectedFeature)await loadTrackerFeature(trackerSelectedFeature);else renderTracker();
 }catch(err){if(trackerIsCurrent(e)){trackerProblem=err.message;renderTracker()}}
}
async function loadTrackerFeature(feature,keepTicket=false){
 const e=++trackerEpoch;trackerSelectedFeature=feature;trackerSnapshot=null;if(!keepTicket)trackerTicket=null;
 renderTracker();
 try{const r=await request('/api/tracker/feature?'+new URLSearchParams({project:trackerSelectedProject,feature}));if(!trackerIsCurrent(e))return;trackerSnapshot=r;trackerProblem='';if(!r.tickets.some(t=>t.filename===trackerTicket))trackerTicket=null;renderTracker()}
 catch(err){if(trackerIsCurrent(e)){trackerProblem=err.message;renderTracker()}}
}
function trackerSelect(items,val,change,placeholder){
 const s=el('select');s.setAttribute('aria-label',placeholder);const o=el('option','',placeholder);o.value='';s.append(o);
 for(const item of items){const opt=el('option','',item.name||item.id);opt.value=item.id;opt.disabled=!!item.error;s.append(opt)}s.value=val;s.onchange=()=>{if(s.value)change(s.value)};return s;
}
function trackerDetail(t,container,f){
 container.replaceChildren();if(!t)return;
 const head=el('div','detailhead');head.append(el('h3','','Issue '+t.number+' · '+t.title),action('Закрыть',()=>{trackerTicket=null;container.replaceChildren()}));
 container.append(head,trackerBadge(t),el('p','muted','Оригинальный файл: '+f.feature+'/issues/'+t.filename),el('p','',trackerReadyText(t)));
 if(t.deps.length)container.append(el('p','dependency','Зависимости: '+t.deps.join(', ')));
 for(const p of t.problems)container.append(el('p','error',p));
 if(t.checks.length){const checks=el('div','tracker-checks');checks.append(el('h3','','Критерии из файла · '+t.checks.filter(c=>c.checked).length+'/'+t.checks.length));for(const c of t.checks)checks.append(el('p','',(c.checked?'☑ ':'☐ ')+c.text));container.append(checks)}
 const details=el('details','tracker-markdown');details.open=true;details.append(el('summary','','Оригинальный Markdown (только чтение)'),el('pre','',t.markdown));container.append(details);
 if(!t.dispatchable){container.append(el('p','muted','Передача недоступна: состояние, тип тикета или зависимости не позволяют.'));return}
 if(f.source==='local'&&mode!=='live'){container.append(el('p','muted','Реальный трекер доступен только на чтение в режиме демонстрации. Для передачи запусти Orca Live.'));return}
 const form=el('form','tracker-send'), label=el('label','','Действующий чат-координатор');
 const sel=el('select');const nil=el('option','','Выбери координатора…');nil.value='';sel.append(nil);
 for(const a of data.agents||[]){const aid=agentId(a);if(!aid||String(a.surface||a.kind||'').toLowerCase().includes('terminal'))continue;const o=el('option','',title(a));o.value=aid;sel.append(o)}sel.required=true;label.append(sel);
 const send=el('button','','Передать тикет');send.type='submit';form.append(label,send,el('p','muted','На сервере повторно проверяется состояние Markdown и выбранный feature. Поручение содержит путь к оригиналу; передача не запускает worker напрямую.'));
 form.onsubmit=async ev=>{ev.preventDefault();if(busy||!sel.value)return;
  if(!online){setToast('Нет актуального соединения Orca. Нажми Обновить.',true);return}
  if(!confirm('Передать именно этот тикет выбранному координатору? Статусы Markdown не будут изменены.'))return;
  busy=true;send.disabled=true;
  const payload={id:sel.value,project:f.project,feature:f.feature,ticket:t.filename,revision:f.revision,confirmed:true,operationId:crypto.randomUUID?.()||('local-'+Date.now()+'-'+Math.random().toString(36).slice(2))};
  try{const r=await request('/api/tracker/handoff',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify(payload)});setToast(r.demo?'Демо: поручение добавлено.':r.accepted?'Orca приняла запрос. Результат ещё не подтверждён.':'Результат не подтверждён; проверь журнал и Orca.',!r.accepted&&!r.demo);send.disabled=true}
  catch(err){setToast('Запрос не подтверждён: '+err.message+'. Обнови данные и проверь Orca перед повтором.',true)}
  finally{busy=false}
 };
 container.append(form)
}
function trackerCard(t,onClick){
 const c=el('button','card');c.type='button';c.dataset.ticketId=t.filename;c.append(trackerBadge(t),el('strong','',t.number+' · '+t.title),el('p','',trackerReadyText(t)));
 if(t.deps.length)c.append(el('p','dependency','Blocked by: '+t.deps.map(x=>x.split('-')[0]).join(', ')));
 if(t.checks.length)c.append(el('p','muted','Критерии '+t.checks.filter(x=>x.checked).length+'/'+t.checks.length));c.onclick=onClick;return c;
}
function trackerGraph(tickets,all,container,open){
 const by=new Map(all.map(t=>[t.filename,t])), depthCache=new Map();
 function depth(k,seen=new Set()){if(depthCache.has(k))return depthCache.get(k);if(seen.has(k)||!by.has(k))return 0;const path=new Set(seen);path.add(k);const d=Math.min(25,1+Math.max(-1,...by.get(k).deps.map(p=>depth(p,path))));depthCache.set(k,d);return d}
 const sc=el('div','graph'), inner=el('div','graph-inner'), cols=new Map();
 for(const t of [...tickets].sort((a,b)=>depth(a.filename)-depth(b.filename))){const d=depth(t.filename);if(!cols.has(d)){const col=el('div','column');col.append(el('h3','','ЭТАП '+(d+1)));inner.append(col);cols.set(d,col)}cols.get(d).append(trackerCard(t,()=>open(t)))}
 sc.append(inner);container.replaceChildren(sc);
 requestAnimationFrame(()=>{if(!inner.isConnected)return;const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.classList.add('edges');svg.setAttribute('width',inner.scrollWidth);svg.setAttribute('height',inner.scrollHeight);const r=inner.getBoundingClientRect(),cards=new Map([...inner.querySelectorAll('.card')].map(c=>[c.dataset.ticketId,c]));
 for(const t of tickets)for(const d of t.deps){const a=cards.get(d),b=cards.get(t.filename);if(!a||!b)continue;const ar=a.getBoundingClientRect(),br=b.getBoundingClientRect(),x=ar.right-r.left,y=ar.top+ar.height/2-r.top,X=br.left-r.left,Y=br.top+br.height/2-r.top,m=(x+X)/2;const p=document.createElementNS(ns,'path');p.setAttribute('d','M'+x+' '+y+' C'+m+' '+y+' '+m+' '+Y+' '+X+' '+Y);p.setAttribute('class','edge '+(by.get(d)?.resolved?'edge-done':''));svg.append(p)}inner.prepend(svg)})
}
function renderTracker(){
 if(tab!=='tracker')return;
 const root=el('div','tracker-shell');
 const intro=el('section','plan-header');intro.append(el('h3','','Локальный Markdown-трекер'),el('p','muted','Источник заданий: оригинальные файлы .scratch. Статус Orca не заменяет Status в Markdown.'));
 const bar=el('div','tracker-selectors');
 const pl=el('label','','Проект');pl.append(trackerSelect(trackerProjects,trackerSelectedProject,loadTrackerFeatures,'Выбрать проект'));
 const fl=el('label','','Feature');fl.append(trackerSelect(trackerFeatureList,trackerSelectedFeature,loadTrackerFeature,'Выбрать feature'));
 bar.append(pl,fl,action('Обновить Markdown',()=>{if(trackerSelectedProject&&trackerSelectedFeature)loadTrackerFeature(trackerSelectedFeature,true);else loadTrackerCatalog()}));
 intro.append(bar);root.append(intro);
 for(const p of trackerProjects.filter(p=>p.error))root.append(el('p','error',p.name+': '+p.error));
 if(trackerProblem)root.append(el('p','error notice-inline',trackerProblem));
 if(!trackerSelectedProject){root.append(el('div','empty','Нет доступных проектов. Для реальных .scratch настрой ORCA_CONTROL_PROJECTS_FILE (см. руководство). Демо доступно без конфигурации.'));$('#view').replaceChildren(root);return}
 const f=trackerSnapshot;if(!f){root.append(el('div','empty',trackerFeatureList.length?'Чтение feature…':'Нет найденных feature или выполняется чтение.'));$('#view').replaceChildren(root);return}
 const facts=el('div','tracker-facts');
 for(const [k,v] of [['Issues',f.tickets.length],['Resolved',f.tickets.filter(t=>t.resolved).length],['Кандидаты',f.tickets.filter(t=>t.dispatchable).length],['С блокировками/ошибками',f.tickets.filter(t=>t.problems.length||t.unresolved.length).length]]){const box=el('article','stat');box.append(el('strong','',v),el('p','',k));facts.append(box)}
 root.append(el('p','muted',(f.source==='demo'?'Синтетическое демо':'Оригинальные файлы · только чтение')+' · '+(f.kind==='wayfinder'?'Wayfinder (просмотр)':'Implementation')+' · '+new Date(f.observedAt).toLocaleTimeString()),facts);
 for(const p of f.problems)root.append(el('p','error',p));
 if(f.globalUnsafe)root.append(el('p','notice-inline','Есть неоднозначности или неполные данные. Передача тикетов остановлена до исправления в оригинальных файлах.'));
 const spec=el('details','tracker-markdown');spec.append(el('summary','',f.map?'Открыть map.md':'Открыть spec.md'),el('pre','',f.map||f.spec||'Файл не найден'));root.append(spec);
 const filter=el('div','tracker-filter');
 const query=el('input');query.type='search';query.value=trackerQuery;query.placeholder='Название, номер, текст…';query.setAttribute('aria-label','Поиск Markdown Issues');
 const stat=el('select');stat.setAttribute('aria-label','Фильтр Status');for(const value of ['',...new Set(f.tickets.map(t=>t.status))]){const opt=el('option','',value||'Все Status');opt.value=value;stat.append(opt)}stat.value=trackerStatus;
 const tabs=el('div','toolbar');const cards=el('section','tracker-cards'),detail=el('aside','details tracker-detail');
 const open=t=>{trackerTicket=t.filename;trackerDetail(t,detail,f);detail.scrollIntoView({behavior:'smooth',block:'nearest'})};
 function draw(){
  const q=trackerQuery.toLowerCase();const found=f.tickets.filter(t=>(!trackerStatus||t.status===trackerStatus)&&(!q||[t.filename,t.title,t.markdown].join(' ').toLowerCase().includes(q)));
  for(const a of tabs.querySelectorAll('button'))a.classList.toggle('selected-view',a.dataset.view===trackerView);
  if(!found.length){cards.replaceChildren(el('div','empty','Нет Issues по выбранному фильтру.'));return}
  if(trackerView==='graph'){trackerGraph(found,f.tickets,cards,open);return}
  if(trackerView==='board'){const g=el('div','graph');for(const status of [...new Set(found.map(t=>t.status))]){const col=el('div','column'),ts=found.filter(t=>t.status===status);col.append(el('h3','',status+' · '+ts.length));for(const t of ts)col.append(trackerCard(t,()=>open(t)));g.append(col)}cards.replaceChildren(g);return}
  const list=el('div','stack');for(const t of found)list.append(row(t.number+' · '+t.title,t.status+' · '+trackerReadyText(t),null,action('Открыть',()=>open(t))));cards.replaceChildren(list);
 }
 for(const [v,label] of [['graph','Граф'],['board','Доска по Status'],['list','Список']]){const b=action(label,()=>{trackerView=v;draw()});b.dataset.view=v;tabs.append(b)}
 query.oninput=()=>{trackerQuery=query.value;draw()};stat.onchange=()=>{trackerStatus=stat.value;draw()};
 filter.append(query,stat,tabs);root.append(filter,cards,detail);$('#view').replaceChildren(root);
 draw();if(trackerTicket)trackerDetail(f.tickets.find(t=>t.filename===trackerTicket),detail,f);
}

function openDetails(kind,key){selected={kind,key};renderDetails(selected);$('#details').scrollIntoView({behavior:'smooth',block:'nearest'})}
function detailText(parent,label,value){let b=el('div');b.append(el('p','eyebrow',label),el('p','',asText(value)||'—'));parent.append(b)}
function compose(parent,initial='',target=''){
 let form=el('form');let lab=el('label','','Кому отправить');let select=el('select');select.required=true;let def=el('option','','Выбери чат агента…');def.value='';select.append(def);
 (data.agents||[]).forEach(a=>{let v=agentId(a);if(!v||String(a.surface||a.kind||'').toLowerCase().includes('terminal'))return;let opt=el('option','',title(a));opt.value=v;select.append(opt)});select.value=target;lab.append(select);
 let label=el('label','','Сообщение / поручение');let area=el('textarea');area.value=initial;area.required=true;area.maxLength=10000;label.append(area);
 let button=el('button','','Отправить поручение');button.type='submit';let note=el('p','muted','Orca примет сообщение в чат. Это не гарантирует начала или завершения задачи. Терминальные сессии могут отклонить команду.');
 form.append(lab,label,button,note);
 form.onsubmit=async ev=>{ev.preventDefault();if(busy)return;if(!online){setToast('Нет актуального соединения. Обновите состояние.',true);return}let a=select.value,t=area.value.trim();if(!a||!t)return;if(!window.confirm('Отправить поручение выбранному агенту?\n\n'+t.slice(0,600)))return;busy=true;button.disabled=true;setToast('Отправляю…');try{let r=await request('/api/message',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({id:a,text:t,confirmed:true,operationId:crypto.randomUUID?.()||('local-'+Date.now()+'-'+Math.random().toString(36).slice(2))})});setToast(r.demo?'Демо: сообщение добавлено.':r.accepted?'Orca приняла запрос '+(r.operationId||'')+', выполнение ещё не подтверждено.':'Результат не подтверждён: проверьте Orca и журнал.');area.value='';selected=null;$('#details').hidden=true;selectTab('messages')}catch(e){setToast('Не подтверждено: '+e.message+' Не повторяй автоматически.',true)}finally{busy=false;button.disabled=false;await reload()}}
 parent.append(form)
}
function renderDetails(sel){
 const panel=$('#details');panel.hidden=false;panel.className='details';panel.replaceChildren();let close=el('button','secondary','Закрыть');close.onclick=()=>{selected=null;panel.hidden=true};let head=el('div','detailhead');let obj=sel.kind==='task'?(data.tasks||[]).find(t=>id(t)===sel.key):sel.kind==='agent'?(data.agents||[]).find(t=>agentId(t)===sel.key):(data.gates||[]).find(t=>id(t)===sel.key);if(!obj){panel.hidden=true;return}
 head.append(el('h3','',sel.kind==='gate'?(obj.question||'Согласование'):title(obj)),close);panel.append(head,badge(state(obj)));let fields=el('div','grid2');detailText(fields,'ID',sel.key);
 if(sel.kind==='task'){
  detailText(fields,'Зависимости',deps(obj).join(', '));detailText(fields,'Описание',first(obj,'spec','description'));detailText(fields,'Результат',first(obj,'result','output'));detailText(fields,'Последняя заметка',first(obj,'note','progress','reason'));panel.append(fields);
  const bar=el('div','toolbar');const messageBox=el('div');panel.append(bar,messageBox);
  const prepare=verb=>{messageBox.replaceChildren();compose(messageBox,verb+' задачу '+sel.key+' («'+title(obj)+'») в Run '+current+'. Проверь действующий Dispatch и зависимости, не создавай дубликаты, ничего не делай без требуемых разрешений. Не выполняй Git commit/push/merge. Сообщи подтверждённый результат.')};
  for(const [label,verb] of [['Проверить','Проверь состояние'],['Запросить запуск','Рассмотри запуск'],['Запросить повтор','Проверь возможность повторной попытки'],['Запросить остановку','Проверь возможность безопасной остановки']])bar.append(action(label,()=>prepare(verb)));prepare('Проверь состояние');
 }
 else if(sel.kind==='gate'){
  detailText(fields,'Варианты',obj.options);detailText(fields,'Решение',obj.resolution||obj.answer);panel.append(fields);
  const choices=el('div','toolbar'),messageBox=el('div');panel.append(choices,messageBox);let options=obj.options;
  if(typeof options==='string'){try{options=JSON.parse(options)}catch{options=options.split(',').map(x=>x.trim())}}
  if(!['pending','open','blocked','unresolved'].includes(state(obj))){panel.append(el('p','muted','Это согласование не ожидает решения.'));return}
  if(!Array.isArray(options)||!options.length){panel.append(el('p','muted','Orca не предоставила варианты решения. Проверьте gate в Orca.'));return}
  for(const choice of options){const value=typeof choice==='object'?first(choice,'value','id','label'):choice;if(typeof value!=='string')continue;
   choices.append(action(value,()=>{messageBox.replaceChildren();compose(messageBox,'По согласованию '+sel.key+' в Run '+current+' мой ответ: '+value+'. Проверь, что оно ещё ожидает решения. Запиши решение штатным путём, не меняй системные разрешения и не выполняй Git mutation.')}))}
 }
 else{
  detailText(fields,'Агент',first(obj,'agent','provider','surface','type'));detailText(fields,'Состояние / модель',asText({state:obj.state,model:obj.model,workingMode:obj.workingMode}));panel.append(fields);
  const history=el('div','history');panel.append(action('Читать последние 10 сообщений',async()=>{history.textContent='Читаю…';try{const r=await request('/api/history?id='+encodeURIComponent(sel.key));history.replaceChildren();let msgs=Array.isArray(r.history)?r.history:(r.history?.messages||r.history?.turns);if(Array.isArray(msgs)){for(const m of msgs){const entry=el('article','history-message');entry.append(el('strong','',first(m,'role','speaker','author','type')||'Сообщение'),el('p','',asText(first(m,'content','text','body','message')||m)));history.append(entry)}}else history.textContent=asText(r.history)}catch(e){history.textContent='Недоступно: '+e.message}}),history);
  if(!String(obj.surface||obj.kind||'').toLowerCase().includes('terminal'))compose(panel,'',sel.key);
 }

}
// Do not replace editing forms while user composes. Stale data never authorizes a send.
document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>selectTab(b.dataset.tab));
$('#refresh').onclick=()=>reload(true);$('#runs').onchange=e=>{current=e.target.value;selected=null;$('#details').hidden=true;reload()};
$('#search').oninput=()=>{if(['graph','board','list'].includes(tab))renderView()};$('#status-filter').onchange=()=>renderView();
$('#clear-filter').onclick=()=>{$('#search').value='';$('#status-filter').value='';renderView()};
$('#export-snapshot').onclick=()=>{if(!online)return setToast('Обновите данные перед экспортом.',true);if(confirm('Снимок может содержать рабочие сообщения. Сохранить только локально?'))download(JSON.stringify(data,null,2),'orca-snapshot.json')};
try{let s=await request('/api/session');csrf=s.csrf;mode=s.mode;selectTab('attention');await reload();setInterval(()=>{if(!selected&&!busy&&!document.hidden&&!['plan','tracker'].includes(tab))reload()},30000)}catch(e){setToast(e.message,true)}
