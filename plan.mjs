const field=(v,max)=>typeof v==='string'?v.trim().slice(0,max+1):'';
export const template={title:'Новая функция',tasks:[
 {id:'spec',title:'Уточнить спецификацию',spec:'Согласовать ожидаемое поведение, ограничения и исключения.',acceptance:'Спецификация утверждена пользователем.',agent:'Claude Code',model:'',deps:[]},
 {id:'code',title:'Реализовать функцию',spec:'Изменять только согласованный код в отдельной ветке.',acceptance:'Изменение соответствует спецификации.',agent:'Codex',model:'',deps:['spec']},
 {id:'tests',title:'Подготовить тесты',spec:'Проверить основной, ошибочный и граничный сценарии.',acceptance:'Тесты выполнены и результаты приложены.',agent:'OpenCode',model:'',deps:['spec']},
 {id:'review',title:'Code Review',spec:'Проверить diff, соответствие требованиям и тесты.',acceptance:'Замечания устранены или явно согласованы.',agent:'Claude Code',model:'',deps:['code','tests']},
 {id:'docs',title:'Инструкция пользователя',spec:'Описать использование функции простым языком.',acceptance:'Инструкция готова к проверке.',agent:'Codex',model:'',deps:['review']},
 {id:'accept',title:'Приёмка',spec:'Пользователь проверяет результат и сам решает вопрос Git.',acceptance:'Явное решение пользователя.',agent:'',model:'',deps:['docs']}
]};
export function validatePlan(p){
 const errors=[];
 if(!p||typeof p!=='object'||!Array.isArray(p.tasks))return {valid:false,errors:['Ожидается объект плана с массивом tasks.'],plan:null};
 if(p.tasks.length>50)return {valid:false,errors:['Максимум 50 задач.'],plan:null};
 const plan={title:field(p.title,200),tasks:[]};
 if(!plan.title||plan.title.length>200)errors.push('Цель: 1–200 символов.');
 if(!p.tasks.length)errors.push('Добавьте хотя бы одну задачу.');
 const known=new Set();
 for(const [i,t] of p.tasks.entries()){
  if(!t||typeof t!=='object'){errors.push('Некорректная задача '+(i+1));continue}
  const x={id:field(t.id,64),title:field(t.title,200),spec:field(t.spec,1200),acceptance:field(t.acceptance,600),agent:field(t.agent,100),model:field(t.model,100),deps:Array.isArray(t.deps)?t.deps.map(d=>field(d,64)):[]};
  if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(x.id))errors.push('Задача '+(i+1)+': допустимы только латинские буквы, цифры, _ и - в ID.');
  if(known.has(x.id))errors.push('Повтор ID: '+x.id);known.add(x.id);
  if(!x.title||x.title.length>200||!x.spec||x.spec.length>1200||!x.acceptance||x.acceptance.length>600)errors.push(x.id+': заполните название, описание и критерии в пределах лимитов.');
  if(x.agent.length>100||x.model.length>100)errors.push(x.id+': агент/модель слишком длинные.');
  if(!Array.isArray(t.deps)||new Set(x.deps).size!==x.deps.length||x.deps.length>50)errors.push(x.id+': неверный список зависимостей.');
  plan.tasks.push(x);
 }
 for(const t of plan.tasks)for(const d of t.deps)if(!known.has(d)||d===t.id)errors.push(t.id+': неизвестная или собственная зависимость '+d);
 const pending=new Map(plan.tasks.map(t=>[t.id,t.deps]));const visited=new Set();let progress=true;
 while(progress){progress=false;for(const [id,d] of pending)if(!visited.has(id)&&d.every(k=>visited.has(k))){visited.add(id);progress=true}}
 if(visited.size!==pending.size)errors.push('Граф содержит цикл или отсутствующее ребро.');
 return {valid:errors.length===0,errors,plan:errors.length?null:plan};
}
export function planMarkdown(p){
 const v=validatePlan(p);if(!v.valid)throw Error(v.errors.join('\n'));
 return '# '+v.plan.title+'\n\n'+v.plan.tasks.map(t=>'## '+t.id+' — '+t.title+'\n\n'+t.spec+'\n\n- Критерии: '+t.acceptance+'\n- Зависимости: '+(t.deps.join(', ')||'—')+'\n- Агент: '+(t.agent||'не назначен')+'\n- Модель: '+(t.model||'по умолчанию')).join('\n\n')+'\n';
}
export function handoff(p,run){
 const v=validatePlan(p);if(!v.valid)throw Error(v.errors.join('\n'));
 return 'Координатор, пользователь просит проработать локальный план для Run '+(run||'(создать только после уточнения)')+'. Проверь соответствие текущему Run и актуальные инструкции Orca; не создавай дубликаты. Не меняй разрешения, не запускай операции без необходимых согласований, не выполняй Git commit/push/merge. Сперва подтверди соответствие графа и критериев; работай только после явного согласования в Orca.\n\n'+planMarkdown(p);
}
