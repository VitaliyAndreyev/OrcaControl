# OrcaControl 0.3 — локальный Issue Tracker Matt Pocock

## Цель
Один и тот же приватный GitLab (или другой Git remote) хранит код. Спецификации и issues остаются оригинальными локальными Markdown-файлами. OrcaControl не заменяет их собственной базой, не требует GitLab API и не меняет формат скиллов.

## Соглашения upstream
- [Local Markdown tracker](https://github.com/mattpocock/skills/blob/main/skills/engineering/setup-matt-pocock-skills/issue-tracker-local.md): .scratch/<feature>/spec.md, issues/NN-slug.md; map.md и Type для wayfinder отдельно.
- [to-tickets](https://github.com/mattpocock/skills/blob/main/skills/engineering/to-tickets/SKILL.md): одна заметка на issue, зависимость Blocked by, статус, критерии.
- [triage labels](https://github.com/mattpocock/skills/blob/main/skills/engineering/setup-matt-pocock-skills/triage-labels.md): стандартные роли triage не равны native Orca runtime statuses.
- [Открытая задача про общий root](https://github.com/mattpocock/skills/issues/979): отдельные Worktrees могут иметь отдельные копии .scratch. Панель не должна распознавать такую копию как центральный tracker.

## Требования и приёмка
| ID | Требование | Приёмка |
|---|---|---|
| M01 | Явный список проектов | Владелец задаёт конфиг с repoRoot и опциональным trackerRoot. Только фиксированные корни, без произвольного выбора системного пути из браузера. GitLab-учётные данные не нужны. |
| M02 | Оригинальный layout | Перечень feature-папок и их spec.md/map.md, отдельные tickets строго из issues/NN-slug.md. Никаких копий, генерации или переписывания Markdown. |
| M03 | Надёжный разбор | Plain/Bold Status и Blocked by, номера/названия, отсутствие зависимостей, чекбоксы критериев. Игнорировать fenced code и Comments. Неясная ссылка, дубликат номера, цикл, отсутствующий статус/спецификация — предупреждение, не снимать блокировку. |
| M04 | Проекты и обзор | Вкладка Markdown Issues: проект, feature, оригинальный текст spec/issue, read-only доска по фактическому Status, список, граф с направлением зависимостей и счётчики. Критерии отмечаются только из файла; все отмеченные чекбоксы не означают завершения. |
| M05 | Вычисляемая готовность | Показать отдельный признак кандидата ready-for-agent, только если все blockers явно resolved. Не переименовывать triage и не смешивать его с состоянием Orca. Неизвестный статус блокирует dispatch. Wayfinder map/decision issues доступны для просмотра, не для выполнения через implementation handoff. |
| M06 | Передача координатору | Пользователь выбирает тикет и чат-координатора. Сервер перечитывает конкретный feature, сравнивает revision с просмотренной, проверяет готовность, отправляет поручение с абсолютным путём canonical tracker, без дублирования содержимого в локальной базе. Это запрос на согласованную работу, не прямой запуск worker, не подтверждение реализации. |
| M07 | Защита и согласованность | Только read-only файлы, UTF-8, ограничение размеров и количества, отказ от traversal и ссылок наружу, не исполнять Markdown/HTML, не читать git credentials или исходники. Host/Origin/CSRF сохраняются, журнал без текста. Без автоматического claim/resolve, автоматического commit/push/merge и доступа GitLab API. |
| M08 | Режимы работы | По умолчанию синтетическое демо. При явно установленном конфиге можно смотреть реальный локальный tracker даже без Orca; отправки в таком demo отключены для реальных проектов. Live только после подключения Orca. |
| M09 | Тестирование | Parser fixtures, дубликаты/цикл/нет ссылки, нет completion по checkboxes, разные feature с одинаковыми номерами, stale revision, read-only и symlink/traversal, подтверждение и журнал, отсутствие изменений в исходных файлах. |
| M10 | Multi-worktree | Один trackerRoot на проект; он не вычисляется из активной ветки. Общий root вне worktree разрешён только при явном указании. Агенты должны видеть тот же путь и соблюдать docs/agents/issue-tracker.md; панель не переписывает файл конфигурации скиллов. |

## Отдельные уровни
GitLab хранит Git; .scratch является источником истины для issue metadata; Orca является источником исполнения Run/Task/Dispatch. Панель не превращает received receipt или готовые критерии в выполненный issue. 

Не реализуется в 0.3: автоматическая синхронизация GitLab Issues, запись в Markdown, автоматический scheduler, автоматический merge, авторизация в LAN/VPN. Проверка с настоящим Windows/GitLab/Orca остаётся отдельной процедурой. 
