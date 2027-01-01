export const demo = {
  runs: [{id:"run_demo",objective:"Demo Project · управление задачами",status:"active"}],
  tasks: [
    {id:"task_spec",title:"Утвердить спецификацию",spec:"Определить ожидаемое поведение новой функции.",status:"completed",deps:[]},
    {id:"task_model",title:"Реализовать новую функцию",spec:"Реализовать согласованное изменение в отдельной ветке. Не выполнять commit или push.",status:"dispatched",deps:["task_spec"],agent:"Codex"},
    {id:"task_tests",title:"Подготовить тесты",spec:"Проверить основной сценарий и граничные случаи.",status:"dispatched",deps:["task_spec"],agent:"OpenCode"},
    {id:"task_review",title:"Проверить изменения",spec:"Сравнить реализацию со спецификацией и проверить результат тестов.",status:"pending",deps:["task_model","task_tests"],agent:"Claude Code"},
    {id:"task_docs",title:"Подготовить инструкцию",spec:"Черновик документации после проверки.",status:"pending",deps:["task_review"]},
    {id:"task_accept",title:"Приёмка пользователем",spec:"Владелец проверяет diff; только он выполняет commit и merge.",status:"blocked",deps:["task_docs"]},
  ],
  gates:[{id:"gate_demo",taskId:"task_accept",status:"pending",question:"Разрешить приёмку после завершения проверки?",options:["yes","no"]}],
  messages:[{type:"status",subject:"Спецификация утверждена",body:"Координатор передал задачи исполнителям.",sender:"Claude Code"}, {type:"question",subject:"Уточнение",body:"Нужно ли проверять поведение при неверном вводе?",sender:"OpenCode"}],
  agents:[{id:"orca_session_id:00000000-0000-4000-8000-000000000001",name:"Claude Code · координатор",state:"working",surface:"chat"},{id:"orca_session_id:00000000-0000-4000-8000-000000000002",name:"Codex",state:"working",surface:"chat"},{id:"orca_session_id:00000000-0000-4000-8000-000000000003",name:"OpenCode",state:"working",surface:"chat"}]
};
