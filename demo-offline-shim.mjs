const offline=structuredClone(demo), audit=[], ids=new Set();
window.fetch=async (url, opts={})=>{
 let data,status=200;
 const path=new URL(url,'http://offline.local');
 if(path.pathname==='/api/session')data={mode:'demo',csrf:'offline-demo'};
 else if(path.pathname==='/api/snapshot')data={mode:'demo',runId:'run_demo',...offline,errors:[],observedAt:new Date().toISOString()};
 else if(path.pathname==='/api/audit')data={rows:[...audit].reverse(),error:null};
 else if(path.pathname==='/api/worktrees')data={worktrees:[{id:'workspace_demo',name:'Demo repository',branch:'feature/example',state:'in-review',path:'(demo)'}]};
 else if(path.pathname==='/api/history')data={history:{state:'demo',messages:[{role:'assistant',content:'Это демонстрация истории; реальный Orca не подключён.'}]}};
 else if(path.pathname==='/api/tracker/projects')data=trackerOffline.catalog;
 else if(path.pathname==='/api/tracker/features'){data=trackerOffline.featureLists[path.searchParams.get('project')];if(!data){status=404;data={error:'Unknown demo project'}}}
 else if(path.pathname==='/api/tracker/feature'){data=trackerOffline.features[path.searchParams.get('project')+':'+path.searchParams.get('feature')];if(!data){status=404;data={error:'Unknown demo feature'}}}
 else if(path.pathname==='/api/tracker/handoff'&&opts.method==='POST'){
  const m=JSON.parse(opts.body);const f=trackerOffline.features[m.project+':'+m.feature];const t=f?.tickets.find(x=>x.filename===m.ticket);
  if(m.confirmed!==true||!offline.agents.some(a=>a.id===m.id)||!f||f.revision!==m.revision||!t?.dispatchable){status=409;data={error:'Invalid demo ticket or revision'}}
  else if(ids.has(m.operationId)){status=409;data={error:'Duplicate'}}
  else{ids.add(m.operationId);offline.messages.unshift({type:'user',subject:'Markdown handoff (demo)',body:m.feature+'/issues/'+m.ticket,sender:'Пользователь'});audit.push({operationId:m.operationId,time:new Date().toISOString(),phase:'demo',mode:'demo',session:m.id,trackerProject:m.project,trackerFeature:m.feature,trackerTicket:m.ticket});data={demo:true,accepted:true}}
 }
 else if(path.pathname==='/api/message'&&opts.method==='POST'){
  const m=JSON.parse(opts.body);
  if(m.confirmed!==true||!offline.agents.some(a=>a.id===m.id)||!m.text.trim()){status=400;data={error:'Invalid demo action'}}
  else if(ids.has(m.operationId)){status=409;data={error:'Duplicate'}}
  else{ids.add(m.operationId);offline.messages.unshift({type:'user',subject:'Команда отправлена (демо)',body:m.text,sender:'Пользователь'});audit.push({operationId:m.operationId,time:new Date().toISOString(),phase:'demo',mode:'demo',session:m.id});data={demo:true,accepted:true}}
 }else{status=404;data={error:'Offline demo only'}}
 return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
};


