const $=q=>document.querySelector(q);
let csrf='', mode='demo', data={}, current='', tab='graph', selected=null, busy=false, loading=false;
const statuses={completed:'Готово',dispatched:'В работе',pending:'Ожидает',ready:'Готово к запуску',blocked:'Заблокировано',failed:'Ошибка',working:'В работе',done:'Завершён',idle:'Свободен',active:'Активна',needs_you:'Нужен ответ'};
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=String(text);return e}
function first(o,...ks){for(const k of ks)if(o?.[k]!=null && o[k]!== '')return o[k]}
function id(o){return String(first(o,'id','taskId','task_id','runId','run_id')||'')}
function title(o){return String(first(o,'title','name','displayName','display_name','taskTitle','task_title','objective','spec')||id(o)||'Без названия')}
function state(o){return String(first(o,'status','state')||'unknown')}
function deps(o){let v=first(o,'deps','dependencies','dependencyIds','dependency_ids');if(typeof v==='string'){try{v=JSON.parse(v)}catch{v=v.split(',').map(x=>x.trim()).filter(Boolean)}}return Array.isArray(v)?v.map(x=>typeof x==='object'?id(x):String(x)):[]}
function agentId(o){let x=String(first(o,'orcaSessionId','orca_session_id','sessionId','session_id','id')||'');return !x?'':x.startsWith('orca_session_id:')?x:'orca_session_id:'+x}
function asText(v){return v==null?'':typeof v==='string'?v:JSON.stringify(v,null,2)}
function badge(s){return el('span','status '+s.replace(/[^\w-]/g,''),statuses[s]||s)}
function setToast(t,err=false){$('#toast').textContent=t;$('#toast').className=err?'error':''}
async function request(path,opts){const r=await fetch(path,{cache:'no-store',...opts});const j=await r.json();if(!r.ok)throw Error(j.error||'Ошибка сервера');return j}
function selectTab(name){tab=name;document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===name));selected=null;$('#details').hidden=true;renderView()}
async function reload(){
 if(loading||busy)return;loading=true;$('#refresh').disabled=true;
 try{
  data=await request('/api/snapshot'+(current?'?run='+encodeURIComponent(current):''));current=data.runId||'';mode=data.mode;
  $('#mode').textContent=mode==='live'?'Подключение Orca':'Демо · без подключения';
  const notice=mode==='live'?'Локальный режим. Команды отправляются через Orca в выбранный чат.':'Демонстрационные данные тестового проекта. Действия не запускают реальных агентов.';
  $('#banner').textContent=notice+(data.errors?.length?' · Недоступны: '+data.errors.map(e=>e.section).join(', '):'');
  if(data.errors?.length)$('#banner').title=data.errors.map(e=>e.section+': '+e.message).join('\n');
  $('#runs').replaceChildren();(data.runs||[]).forEach(r=>{const o=el('option','',title(r));o.value=id(r);$('#runs').append(o)});$('#runs').value=current;
  $('#objective').textContent=title((data.runs||[]).find(r=>id(r)===current)||{title:'Нет активных сессий'});
  renderStats();renderView();if(selected)renderDetails(selected)
 }catch(e){$('#banner').textContent='Нет актуального соединения: '+e.message;$('#mode').textContent='Ошибка подключения';setToast('Показанные ранее данные могут быть устаревшими.',true)}
 finally{loading=false;$('#refresh').disabled=false}
}
function renderStats(){
 const t=data.tasks;const vals=[['Задачи',t?t.length:'—'],['В работе',t?t.filter(x=>state(x)==='dispatched').length:'—'],['Завершено',t?t.filter(x=>state(x)==='completed').length:'—'],['Согласования',data.gates?data.gates.filter(x=>['pending','open','blocked'].includes(state(x))).length:'—']];
 $('#stats').replaceChildren(...vals.map(([label,val])=>{let e=el('article','stat');e.append(el('strong','',val),el('p','',label));return e}))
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
 [...tasks].sort((a,b)=>depth(id(a))-depth(id(b))).forEach(t=>{let d=depth(id(t));if(!cols.has(d)){let col=el('div','column');col.append(el('h3','','ЭТАП '+(d+1)));inner.append(col);cols.set(d,col)}cols.get(d).append(taskCard(t,tasks))});
 scroll.append(inner);$('#view').replaceChildren(scroll);
 requestAnimationFrame(()=>{if(!inner.isConnected)return;const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.classList.add('edges');svg.setAttribute('width',inner.scrollWidth);svg.setAttribute('height',inner.scrollHeight);let r=inner.getBoundingClientRect();const cards=new Map([...inner.querySelectorAll('.card')].map(c=>[c.dataset.taskId,c]));for(const t of tasks){let dest=cards.get(id(t));if(!dest)continue;for(let p of deps(t)){let src=cards.get(p);if(!src)continue;let a=src.getBoundingClientRect(),b=dest.getBoundingClientRect(),x=a.right-r.left,y=a.top+a.height/2-r.top,X=b.left-r.left,Y=b.top+b.height/2-r.top,m=(x+X)/2;let path=document.createElementNS(ns,'path');path.setAttribute('d','M'+x+' '+y+' C'+m+' '+y+' '+m+' '+Y+' '+X+' '+Y);path.setAttribute('class','edge '+(state(byId.get(p))==='completed'?'edge-done':''));svg.append(path)}}inner.prepend(svg)})
}
function board(tasks){const g=el('div','graph');for(const s of ['pending','ready','dispatched','blocked','completed','failed','unknown']){let ts=tasks.filter(t=>s==='unknown'?!['pending','ready','dispatched','blocked','completed','failed'].includes(state(t)):state(t)===s);if(s==='unknown'&&!ts.length)continue;let c=el('div','column');c.append(el('h3','',(statuses[s]||'Другое')+' · '+ts.length));ts.forEach(t=>c.append(taskCard(t,tasks)));g.append(c)}$('#view').replaceChildren(g)}
function row(head,sub,stat,btn){let r=el('article','row');let a=el('div');a.append(el('h3','',head),el('p','muted',sub));r.append(a);if(stat)r.append(badge(stat));if(btn)r.append(btn);return r}
function renderView(){
 if(tab==='graph'||tab==='board'){if(data.tasks===null)return empty('Состояние задач недоступно. Orca не вернул данные.');if(!data.tasks?.length)return empty('Нет задач для выбранной сессии.');return tab==='graph'?graph(data.tasks):board(data.tasks)}
 const wrap=el('div','stack');
 if(tab==='agents'){if(data.agents===null)return empty('Список агентов недоступен.');(data.agents||[]).forEach(a=>{let b=el('button','secondary','Написать');b.onclick=()=>openDetails('agent',agentId(a));wrap.append(row(title(a),agentId(a),state(a),b))})}
 if(tab==='messages'){if(data.messages===null)return empty('Почтовый ящик недоступен. Сообщения не помечаются прочитанными.');(data.messages||[]).forEach(m=>{let x=row(String(first(m,'subject','type')||'Сообщение'),asText(first(m,'body','message','payload','text')||m),null);wrap.append(x)})}
 if(tab==='gates'){if(data.gates===null)return empty('Согласования недоступны.');(data.gates||[]).forEach(g=>{const b=el('button','secondary','Ответить через координатора');b.onclick=()=>openDetails('gate',id(g));wrap.append(row(String(first(g,'question','title')||'Согласование'),id(g)+' · '+asText(g.options),state(g),b))})}
 if(!wrap.children.length)return empty('Пока нет данных.');$('#view').replaceChildren(wrap)
}
function openDetails(kind,key){selected={kind,key};renderDetails(selected);$('#details').scrollIntoView({behavior:'smooth',block:'nearest'})}
function detailText(parent,label,value){let b=el('div');b.append(el('p','eyebrow',label),el('p','',asText(value)||'—'));parent.append(b)}
function compose(parent,initial='',target=''){
 let form=el('form');let lab=el('label','','Кому отправить');let select=el('select');select.required=true;let def=el('option','','Выбери чат агента…');def.value='';select.append(def);
 (data.agents||[]).forEach(a=>{let v=agentId(a);if(!v)return;let opt=el('option','',title(a));opt.value=v;select.append(opt)});select.value=target;lab.append(select);
 let label=el('label','','Сообщение / поручение');let area=el('textarea');area.value=initial;area.required=true;area.maxLength=10000;label.append(area);
 let button=el('button','','Отправить поручение');button.type='submit';let note=el('p','muted','Orca примет сообщение в чат. Это не гарантирует начала или завершения задачи. Терминальные сессии могут отклонить команду.');
 form.append(lab,label,button,note);
 form.onsubmit=async ev=>{ev.preventDefault();if(busy)return;let a=select.value,t=area.value.trim();if(!a||!t)return;if(!window.confirm('Отправить поручение выбранному агенту?\n\n'+t.slice(0,600)))return;busy=true;button.disabled=true;setToast('Отправляю…');try{let r=await request('/api/message',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({id:a,text:t,confirmed:true})});setToast(r.demo?'Демо: сообщение добавлено.':'Orca вернула квитанцию: '+asText(r.receipt));area.value='';selected=null;$('#details').hidden=true;selectTab('messages')}catch(e){setToast('Не подтверждено: '+e.message+' Не повторяй автоматически.',true)}finally{busy=false;button.disabled=false;await reload()}}
 parent.append(form)
}
function renderDetails(sel){
 const panel=$('#details');panel.hidden=false;panel.className='details';panel.replaceChildren();let close=el('button','secondary','Закрыть');close.onclick=()=>{selected=null;panel.hidden=true};let head=el('div','detailhead');let obj=sel.kind==='task'?(data.tasks||[]).find(t=>id(t)===sel.key):sel.kind==='agent'?(data.agents||[]).find(t=>agentId(t)===sel.key):(data.gates||[]).find(t=>id(t)===sel.key);if(!obj){panel.hidden=true;return}
 head.append(el('h3','',sel.kind==='gate'?(obj.question||'Согласование'):title(obj)),close);panel.append(head,badge(state(obj)));let fields=el('div','grid2');detailText(fields,'ID',sel.key);
 if(sel.kind==='task'){detailText(fields,'Зависимости',deps(obj).join(', '));detailText(fields,'Описание',first(obj,'spec','description'));detailText(fields,'Результат',first(obj,'result','output'));panel.append(fields);compose(panel,'Проверь состояние задачи '+sel.key+' («'+title(obj)+'»). Не выполняй коммиты, push или merge. Сообщи, что требуется для продолжения.')}
 else if(sel.kind==='gate'){detailText(fields,'Варианты',obj.options);panel.append(fields);compose(panel,'По согласованию '+sel.key+' («'+(obj.question||'')+'») мой ответ: ')}
 else {detailText(fields,'Агент',first(obj,'agent','provider','surface','type'));panel.append(fields);compose(panel,'',sel.key)}
}
// Keep draft text intact while a detail form is open. Manual refresh can replace it.
document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>selectTab(b.dataset.tab));$('#refresh').onclick=reload;$('#runs').onchange=e=>{current=e.target.value;selected=null;$('#details').hidden=true;reload()};
try{let s=await request('/api/session');csrf=s.csrf;mode=s.mode;await reload();setInterval(()=>{if(!selected&&!busy&&!document.hidden)reload()},10000)}catch(e){setToast(e.message,true)}
