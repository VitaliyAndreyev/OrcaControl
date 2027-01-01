export const trackerDemoProjects=[
 {id:'demo-markdown',name:'Demo C# · локальные Issues',source:'demo',features:[{id:'change-button',kind:'implementation'},{id:'dashboard',kind:'implementation'},{id:'future-map',kind:'wayfinder'}]}
];
export const trackerFixtures={
 'change-button':{
  spec:'# Изменить поведение кнопки\n\nПри нажатии проверять обязательные данные. Если данных недостаточно, показать объяснение, не выполняя операцию.\n\n## Приёмка\n- Проверка обязательных данных.\n- Понятное уведомление пользователя.',
  map:null,
  issues:[
   {filename:'01-analysis.md',markdown:'# 01: Проверить текущую реализацию\n\n**What to build:** Описать текущее поведение и согласовать ограничения.\n\n**Blocked by:** None (can start immediately).\n\n**Status:** resolved\n\n- [x] Согласован сценарий.'},
   {filename:'02-implementation.md',markdown:'# 02: Реализовать проверку\n\n**What to build:** Не выполнять операцию без обязательных данных.\n\n**Blocked by:** 01\n\n**Status:** ready-for-agent\n\n- [ ] Обязательные поля проверяются.'},
   {filename:'03-tests.md',markdown:'# 03: Проверить сценарии\n\n**What to build:** Проверить нормальный и ошибочный сценарии.\n\n**Blocked by:** 01\n\n**Status:** ready-for-agent\n\n- [ ] Тесты выполнены.'},
   {filename:'04-review.md',markdown:'# 04: Проверить изменения\n\n**What to build:** Сравнить diff со спецификацией.\n\n**Blocked by:** 02, 03\n\n**Status:** ready-for-human\n\n- [ ] Ревью завершено.'}
  ]},
 'dashboard':{spec:'# Второй feature\n\nУточнить отображение данных.',map:null,issues:[{filename:'01-review.md',markdown:'# 01: Уточнить отображение\n\nStatus: needs-info\nBlocked by: None\n\n- [ ] Получены примеры.'}]},
 'future-map':{spec:null,map:'# Map\n\nВопросы для изучения.',issues:[{filename:'01-research.md',markdown:'# 01: Проверить варианты\n\nType: research\nStatus: open\nBlocked by: None\n\n- [ ] Выбор обоснован.'}]}
};
