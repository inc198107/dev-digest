# Plan: Blast Radius (M4, домашка L04)

Статус: **утверждён 2026-12-03**. Ответы пользователя: D1 — расширяем `BlastRadius`; D5 — обход на глубину
`BFS_DEPTH` в объёме; D12 — Graph view (T11) только если к 2026-12-05 всё остальное зелёное, Prior PRs вне объёма;
демо — состояние «неполный индекс» на видео **не показываем** (бейдж и кнопка Resync всё равно реализуются и
покрываются RTL-тестами; шаг 5 «Подготовки» и вторая половина строки e сценария видео отменены).
Ветка: `homework-04` (текущая). Дедлайн сдачи: **2026-12-06 23:45**.
Spec: `specs/blast-radius.md` пишется задачей T1 (сейчас её нет).
Исполнение: каждую задачу делает отдельный subagent `implementer` (модель sonnet), не больше 5 параллельно;
после реализации `architecture-reviewer` ∥ `plan-verifier`, один раунд исправлений и один повторный ревью.

## Overview

Ревьюер видит дифф, но не видит, что ещё в репозитории может сломать изменение. Blast Radius показывает:
(1) символы, объявленные в изменённых файлах PR; (2) кто их вызывает (`file:line`); (3) какие HTTP-эндпоинты и
cron/job-задачи могут зависеть от изменённого кода. Две поставки:

- **(a) UI**: блок «Blast radius» на вкладке Overview страницы PR (под `IntentCard`): сводка сверху (символы,
  вызовы, эндпоинты, cron/jobs), под каждым символом его вызывающие как ссылки `file:line` на GitHub и ниже чипы
  эндпоинтов и cron-задач; понятный текст, когда вызывающих нет; отдельный бейдж с причиной, когда индекс неполный.
- **(b) MCP**: настоящий `get_blast_radius` в нашем `mcp/` (вместо заглушки): тот же маршрут API, та же карта текстом.

Поток данных: `GET /pulls/:id/blast` → новый модуль `server/src/modules/blast/` → PR и его `pr_files` (через порт в
контейнере) → **один** вызов фасада `container.repoIntel.getBlastRadius(repoId, changedFiles)` → чистая функция
группирует плоский `callers` по символу в `downstream[]`, приписывает эндпоинты/cron из `factsByFile` (+ обход
обратных импортов на глубину `BFS_DEPTH`), строит `summary` из чисел → ответ валидируется контрактом `BlastRadius`.
Без LLM. На пути persistent-индекса читается только Postgres (символы, resolved references, `file_rank`,
`file_facts`, `file_edges`), клон не читается, AST и граф импортов не перестраиваются.

Перед планом проверены в нашем коде три дефекта фасада (наши собственные находки, исправляются в T3):

- **QUIRK A** (`repo-intel/service.ts:372-386`): лимит `MAX_CALLERS_PER_SYMBOL` применяется ко всему плоскому
  списку (`callers.sort(...)`, `callers.slice(0, 20)`), а не к каждому символу; символы с меньшим рангом теряют
  всех вызывающих.
- **QUIRK B** (`service.ts:320`, `repository.ts:215-218`): при статусе индекса `partial` persistent-путь отдаёт
  `degraded: false`, поэтому «неполный индекс» никогда не доходит до UI. Это противоречит
  `repo-intel/CLAUDE.md` («unindexed, partial or disabled → … `degraded: true`»). Кроме того, при `partial` из-за
  soft budget граф, резолв ссылок, ранги и facts не строятся (`pipeline/full.ts:209-248`), а
  `getResolvedCallers` делает `innerJoin(file_rank)`, так что вызывающих нет совсем.
- **QUIRK C** (`repository.ts:503-531`): `getResolvedCallers` фильтрует `declFile IN changedFiles AND toSymbol IN
  names` без условия «вызывающий файл ≠ файл объявления», а группировка идёт только по имени; поэтому ссылка из
  файла, где символ объявлен, может попасть в его же вызывающие. Ripgrep-fallback это уже исключает
  (`service.ts:273`), persistent-путь нет. Нарушает P2 «declaring file is not among its own callers».

Ещё факты, на которые опирается план: `getBlastRadius` при выключенном флаге отдаёт `reason: 'no_data'`, а не
`flag_off` (`service.ts:223-234`); fallback не даёт `factsByFile` и ставит `rank: 0` (`service.ts:283-303`);
`BFS_DEPTH` используется только в `getCriticalPaths` (`service.ts:661-686`); `changedSymbols` = все символы
изменённых файлов, квалифицированные `Class.method` пропускаются (`service.ts:328-336`); других потребителей
`getBlastRadius` в коде нет (`grep` по `server/src`, `client/src`, `mcp/src`).

### Правила для всех исполнителей

- Каждый новый комментарий в коде: JSDoc-блок `/** … */` с `@param`/`@returns`; никаких `//`. Если понадобится
  исключение `// onion-allow <rule>` (единственная форма, которую понимает проверка), сначала спросить пользователя.
- Редактировать только свои Owned paths. Ошибки typecheck в чужих файлах (параллельная волна) не чинить, а
  сообщить. Находки вне задачи идут в отчёт, не в код.
- Не трогать: применённые миграции, `INDEXER_VERSION` (форма хранимых данных не меняется), `pipeline/*`,
  `reviewer-core/`, сиды (`acme/payments-api` PR #482), onion-baselines (`server/.dependency-cruiser-known-violations.json`,
  `.onion-conventions-known.json`, `.shared-parity-known.json`), lockfiles.
- Файлы с CRLF (`platform/container.ts`, `vendor/shared/contracts/*`, `reviews/*`) править только Edit-инструментом
  и проверять `git diff --stat` (server INSIGHTS 2026-12-02); многострочные скрипты с `\` писать через Write, не
  heredoc (server INSIGHTS 2026-11-27).
- Коммиты делает оркестратор после зелёной приёмки задачи, Conventional Commits, без `Co-Authored-By`. `git push`,
  `gh pr create` закрыты гейтом `/pr-self-review`; пушит только пользователь.

## Решения (утверждает пользователь)

| ID | Вопрос | Рекомендация | Альтернативы и компромиссы |
|---|---|---|---|
| D1 | Форма контракта для `degraded`/`reason` и доп. полей | **Расширить сам `BlastRadius`** (обе копии `brief.ts`): обязательные `totals`, `degraded`, `reason` (enum или `null`), `indexed_sha` (`string` или `null`), `limits`; в `DownstreamImpact` добавить `file` (файл объявления) и `total_callers` (до лимита). `summary` остаётся обязательной строкой. `BlastCaller.rank` не добавлять. Обоснование: всё, что нужно для отрисовки карты (качество индекса, sha для ссылок, применённые лимиты, итоги), является свойством самой карты; будущий `PrBrief` покажет тот же блок и тоже должен знать о неполном индексе; ответ маршрута буквально валидируется `BlastRadius` (P2); один тип для UI, MCP и `PrBrief`. `PrBrief` остаётся валидной схемой (производителей и потребителей нет, правится только фикстура в `server/test/contracts.test.ts`). Ранг не нужен клиентам: порядок уже несёт ранг, а PageRank (float) читателю ничего не говорит | (b) Отдельная обёртка `BlastRadiusResponse { data: BlastRadius, degraded, reason, … }`: `PrBrief.blast` остаётся «чистой картой», но ответ уже не `BlastRadius` целиком, клиентам два типа, итоги и статус живут вне карты. (c) Необязательные поля в `BlastRadius`: слабый контракт, везде проверки на `undefined`. (d) Схема только на сервере: клиент и MCP теряют общий тип; отклонено |
| D2 | QUIRK A (лимит на символ) | **Исправить в фасаде** (`tryPersistentBlast` и fallback): группировать по `(viaFile, viaSymbol)`, сортировать внутри группы (rank desc, file asc, line asc), брать `MAX_CALLERS_PER_SYMBOL` на группу; число до лимита отдавать в `BlastChangedSymbol.totalCallers`. Это ровно документированный смысл константы («Caller fan-out cap per changed symbol») | Снять лимит в фасаде и резать в мапере: из БД уходит больше строк, фасад перестаёт соблюдать свой контракт. Оставить как есть: «горячий» символ забирает все 20 мест, P1 «под каждым символом его вызывающие» ломается |
| D3 | QUIRK B (partial) | **Фасад сам помечает**: `full` → `degraded: false`; `partial` → данные индекса + `degraded: true, reason: 'index_partial'`; `failed` → fallback-скан + `index_failed`; `degraded` → fallback + `degradedReason` из состояния (иначе `no_data`); строки состояния нет → fallback + `no_data`. Плюс `leftJoin(file_rank)` с `coalesce(rank, 0)`, чтобы отсутствие ранга не выкидывало вызывающих. Так выполняется контракт из `repo-intel/CLAUDE.md`, остаётся один вызов фасада, нет гонки между двумя чтениями. `getIndexState` и `tryGetIndexState` не меняются (их семантику «partial ещё рабочий» использует другой UI) | Сервис blast дополнительно вызывает `getIndexState` и сливает: два чтения состояния (resync между ними даёт несогласованный ответ), фасад продолжает противоречить своему CLAUDE.md. Для `partial` без графа запускать ripgrep-скан: возвращает перепарсинг на горячий путь (против P2) и стоит десятки секунд |
| D4 | QUIRK C (файл объявления среди вызывающих) | **Три уровня**: (1) SQL в `getResolvedCallers`: выбирать `declFile`, добавить `from_path <> decl_file`; (2) фасад пропускает ссылку, если вызывающий файл сам объявляет символ с тем же именем среди изменённых файлов (затенение), и группирует по `(declFile, имя)`, а не по имени; (3) чистый мапер отбрасывает вызывающего с `caller.file === group.file` и это покрыто unit-тестом | Только фильтр в мапере: SQL продолжает возвращать мусор и тратить лимит 20 на ложных вызывающих. Join на `symbols` в SQL: тяжелее и сложнее, тот же эффект даёт множество `(path, name)` уже прочитанных символов изменённых файлов |
| D5 | Обход на глубину `BFS_DEPTH` для эндпоинтов/cron | **В объёме.** Шаг 1 = файлы вызывающих символа; шаги 2..`BFS_DEPTH` = файлы, импортирующие их (обратные рёбра `file_edges`, индекс `file_edges_repo_to_idx` уже есть). Фасад отдаёт `importersByFile` и `factsByFile` для всех достигнутых файлов; мапер приписывает эндпоинты/cron **каждому символу отдельно** по его собственным вызывающим. Зачем: обработчики маршрутов обычно зовут сервис, а не хелпер напрямую; без второго шага изменение хелпера в `reviews/helpers.ts` (пример из задания) не показывает ни одного эндпоинта; лимит `BFS_DEPTH` из P2 становится реально применённым, а не декоративным | Только шаг 1 (ровно маппинг из текста курса): меньше кода, но `BFS_DEPTH` не используется (риск по P2), и для многих хелперов эндпоинтов не будет. Обход от изменённого файла с объединением в общий плоский список: теряется привязка «эндпоинт под символом» (P1) |
| D6 | Причина `flag_off` | При `REPO_INTEL_ENABLED=false` фасад ставит `reason: 'flag_off'` и по-прежнему делает best-effort скан (поведение для пользователя не ухудшается). UI показывает бейдж без кнопки resync | Не сканировать при выключенном флаге (пустая карта): пользователь теряет приблизительный результат. Оставить `no_data`: оператор не узнает, что выключено |
| D7 | Fallback без `factsByFile` | Фасад в fallback уже читает каждый файл вызывающего (`readClone` + `extractEndpoints`); добавить `extractCrons` и записывать `factsByFile[file]`. Тогда мапер один для обоих путей (привязка на шаге 1), `limits.bfsDepth = 1` (рёбер нет), `source: 'scan'` | Плоский список «неразнесённых» эндпоинтов в контракте: лишнее поле и отдельная ветка UI. Приписать все эндпоинты каждому символу: неверно |
| D8 | Какой sha получает `githubBlobUrl` | **`indexed_sha`** (строки вызывающих взяты из индекса этого коммита), если он `null` (скан) — `head_sha` PR. Ссылка тогда открывает ровно ту строку, которую видел индекс | Всегда `head_sha`: если PR правит файл вызывающего или ветка по умолчанию ушла вперёд от базы PR, строка съезжает. Имя ветки по умолчанию: ссылка «плывёт» со временем |
| D9 | Как выполнить P2 «логи показывают чтение готового индекса» | Фасад возвращает `source: 'index' \| 'scan'`. `BlastService` пишет **одну** info-строку через логгер запроса (`req.log`, передаётся портом `BlastLogger`): `event: 'blast_radius'`, `pr_id`, `repo_id`, `files`, `source`, `degraded`, `reason`, `indexed_sha`, `symbols`, `callers`, `endpoints`, `crons`, `duration_ms`; сообщение `blast radius read from the persistent repo-intel index (no parsing, no LLM)` или `blast radius from the best-effort clone scan (index unavailable)`. Без путей и имён символов. На демо: эта строка + `GET /repos/:id/index-state` с тем же `updatedAt` до и после + нет строк job `repo-intel-index` | Логировать внутри фасада: у `RepoIntelService` нет логгера, понадобился бы новый порт в legacy-классе. Debug-лог каждого SELECT: шумно и не нужно для критерия |
| D10 | Порядок | `downstream`: ранг лучшего вызывающего desc, затем `total_callers` desc, `file` asc, `symbol` asc. Вызывающие: rank desc, file asc, line asc. Эндпоинты и cron: уникальные, по алфавиту. `changed_symbols`: file asc, name asc. Ранг = `file_rank` файла вызывающего (PageRank); в скане ранги 0, решает число вызывающих. Сортирует сервер, UI и MCP сохраняют порядок | Сортировка по числу вызывающих: «важный» файл с одним вызовом уходит вниз. Сортировка на клиенте: дублирование правила в UI и MCP |
| D11 | Символы без вызывающих | Не входят в `downstream` (только в `changed_symbols`). UI: одна свёрнутая строка «N symbols without callers» со списком `name — file`; пустые состояния всего блока: нет символов → `noSymbols`, символы есть, вызывающих нет → `noDownstream`. MCP: массив `no_callers` | Скрыть: сводка «символов: N» не сходится с видимым. Отдельная пустая группа на каждый символ: шум (каждая локальная функция файла) |
| D12 | Какие P3 делать | **Делать:** сворачиваемое дерево (шеврон, `aria-expanded`, первые `DEFAULT_EXPANDED_GROUPS = 3` раскрыты), cron отдельно от эндпоинтов (янтарные чипы, эндпоинты синие), сортировка по рангу (D10), кнопка resync рядом с бейджем, все подписи в `client/messages/en/blast.json` (счётчики ICU plural). **Graph view** (`view.tree/graph`): опциональная T11 только по явному «да» пользователя и если к 2026-12-05 всё остальное зелёное. **Prior PRs: вне объёма** (обоснование в D17) | Сделать всё P3: Graph и Prior PRs вместе стоят примерно столько же, сколько вся UI-часть, при дедлайне через 3 дня; курс принимает простой список |
| D13 | Кэш и лимиты запросов | Клиент: ключ `["pr-blast", prId, headSha]` (новый head сам даёт новый запрос), `staleTime` 5 мин, `refetchOnWindowFocus: false`, `retry: 1`; после resync опрос `index-state` до продвижения `updatedAt`, затем invalidate `["pr-blast", prId]` (максимум 2 мин ожидания). Сервер: без кэша (несколько индексных SELECT; кэш спрятал бы обновление индекса и строку лога из D9). `config.rateLimit` маршрута: 60 в минуту (fallback-скан дорогой) | Серверный кэш по `(repoId, indexed_sha, files)`: сложность инвалидации ради нескольких мс. Без rate limit: скан по большому клону можно дёргать без ограничений |
| D14 | Формат ответа MCP («та же карта») | Поток: `resolvePull(sync)` → `loadPullDetail` (заполняет `pr_files`, как `run_agent_on_pr`) → `GET /pulls/:id/blast`. Ответ текстовый (правило L04): доверенный заголовок только из чисел, `repo` и номера PR («Blast radius of owner/name PR #N: 2 changed symbols · 3 callers · 3 endpoints · 0 cron/jobs.» + хвост про неполный индекс); данные в одном `<untrusted>`-блоке: `index {degraded, reason, indexed_sha}`, `totals`, `limits`, `symbols[{symbol, file, callers_total, callers: ["path:line name"], endpoints, crons}]` в порядке сервера, `no_callers`, `has_more`, `truncated_by_budget`; строка `Next:` (resync в UI при неполном индексе, иначе ссылка на Overview). Аргументы прежние `repo`, `pr`; `readOnlyHint: true`, `idempotentHint: true`, `destructiveHint: false`, `openWorldHint: false`; описание ≤ 300 символов «когда вызывать». Неизвестный PR → `pr_not_found`. Код ошибки `not_implemented` удаляется | Дерево строками в стиле UI внутри данных: читается лучше, но расходится с остальными инструментами (данные везде JSON) и хуже сравнивается. `structuredContent`/`outputSchema`: запрещено `mcp/CLAUDE.md` (Claude Code тогда показывает модели только JSON) |
| D15 | Как blast получает PR и файлы | Порт `BlastPullSource` в `blast/ports.ts`, реализация объектным литералом в геттере `container.blastPullSource` поверх `reviewRepo.getPull` / `getPrFiles`, возвращает простые объекты (паттерн `intentPullSource`; server INSIGHTS 2026-11-27). Порт фасада `BlastIntelSource` тоже свой (локальные типы в словаре blast), его структурно удовлетворяет `container.repoIntel` | Передавать `container.reviewRepo` структурно прямо в routes: через порт утекают Drizzle-строки (`PullRow`), против правила «rows never leave repositories». Импорт типов из `repo-intel/types.ts`: разрешено правилом фасада, но связывает T4 с T3 в одной волне |
| D16 | Пустой список файлов PR | Сервис всегда вызывает фасад ровно один раз; фасад при `[]` только читает состояние индекса и отдаёт пустой результат с правильными `degraded`/`indexedSha`/`limits`. Наполнение `pr_files` обеспечивают вызывающие: страница PR сначала грузит `GET /pulls/:id`, MCP вызывает `loadPullDetail` | Сервис сам тянет файлы из GitHub: тащит в blast логику модуля pulls (legacy SQL в routes) и GitHub-вызов |
| D17 | Prior PRs | **Вне объёма.** Справка по UI-референсу `upstream/lesson-4-lab/mcp-finish` (только как образец UI и источника данных): там аккордеон `PriorPrsAccordion` под списком символов, данные из локальной БД (join `pull_requests` × `pr_files` по пересечению путей, без текущего PR, `opened_at desc`, limit 5), строка `#number title · относительная дата`. У нас этот источник слаб: `pr_files` заполнены только у PR, открытых в UI; в `pull_requests` нет `merged_at`, а `PrHistory` требует `merged_at` и `notes`, значит нужен новый контракт; чтение чужих таблиц из blast нарушает onion-правило, нужен ещё порт в контейнере. GitHub-источник: новые вызовы API и rate limit | Если пользователь всё же хочет P3-пункт: опциональная задача по образцу локальной БД (новый контракт `PriorPrs` в обеих копиях, порт `BlastPriorPrSource` над `reviewRepo`, свёрнутый аккордеон); оценка ~0.5 дня |
| D18 | e2e-сценарий | Не добавлять: состояния покрыты RTL-тестами, маршрут integration-тестом, живой путь проверяется в T10 и на видео | Flow на сид-PR #482: показал бы только состояние `no_data` (клона нет) |

UI-решения, где сверялись с UI-референсом апстрима (`upstream/lesson-4-lab/mcp-finish`, `upstream/full-functionality`,
только UI): берём разбиение карточки на `SummaryBar` (счётчики + бейдж) и список/дерево символов
(`SymbolList`), строки вызывающих `↳ file:line`, янтарные чипы cron. Отличаемся: клик по `file:line` открывает
GitHub (P1), а не вкладку Diff; раскрываться могут несколько символов, а не один; карточка стоит под `IntentCard`
на всю ширину, а не в двухколоночной сетке (длинные пути файлов в узкой колонке не читаются); граф (если T11) это
переключатель Tree/Graph на месте, а не lightbox.

## Requirements

Трассировка к критериям курса: P1 = блокирующие, P2 = комментарии ментора, P3 = желательные.

- **R1** (P1) — На вкладке Overview под `IntentCard` есть секция «Blast radius»; сверху четыре числа из
  `totals`: символы, вызывающие, эндпоинты, cron/jobs.
- **R2** (P1, P3) — Под каждым изменённым символом с вызывающими: его вызывающие как `file:line` (+ имя
  вызывающей функции), ниже чипы эндпоинтов и отдельно чипы cron/jobs этого символа.
- **R3** (P1) — `file:line` это ссылка `githubBlobUrl(repoFullName, indexed_sha ?? head_sha, file, line)` в новой
  вкладке; `aria-label` содержит видимый текст `file:line`.
- **R4** (P1) — Нет вызывающих → понятный текст (`noDownstream` или `noSymbols`), никогда пустой блок.
- **R5** (P1, P2) — Неполный/деградированный индекс → отдельный бейдж с текстом причины; `degraded` и `reason`
  приходят из API.
- **R6** (P2) — `GET /pulls/:id/blast`: workspace-scoped, 404 `not_found` для неизвестного или чужого PR, 422 для
  не-uuid, `response: { 200: BlastRadius }`; контракт изменён в обеих копиях одинаково.
- **R7** (P2) — На запрос ровно один вызов `getBlastRadius`; на persistent-пути нет чтения клона и перестройки
  индекса; одна строка лога с `source: "index"` (D9).
- **R8** (P2) — Чистая функция «плоские callers → сгруппированный downstream» с unit-тестом; файл объявления
  никогда не среди своих вызывающих (QUIRK C).
- **R9** (P2) — Нет LLM в потоке; `summary` собирается из чисел.
- **R10** (P2) — Лимиты: `MAX_CALLERS_PER_SYMBOL` применяется на каждый символ (QUIRK A), `BFS_DEPTH` ограничивает
  обход для эндпоинтов/cron (D5); оба берутся из `server/src/modules/repo-intel/constants.ts`, отдаются в
  `limits`, в UI выводятся из ответа (в компоненте нет литералов 20 и 2).
- **R11** (P1, P2) — `partial` → `degraded: true, reason: 'index_partial'` (QUIRK B); выключенный флаг →
  `flag_off`; `failed` → `index_failed`; нет индекса → `no_data`.
- **R12** (P1, P2) — MCP `get_blast_radius` вызывает тот же маршрут и возвращает те же итоги, символы,
  вызывающих, эндпоинты и cron; соблюдает правила L04 (описание «когда вызывать» ≤ 300, ограниченная схема
  `repo`/`pr`, краткий текстовый ответ в бюджетах, полезная ошибка для неизвестного PR, `readOnlyHint: true`).
- **R13** (P3) — Порядок по рангу (D10) задаёт сервер, UI и MCP его сохраняют.
- **R14** (P3) — Дерево сворачивается (шеврон, справа «N callers» или «20 of 37 callers»); символы без
  вызывающих свёрнуты в одну строку.
- **R15** (P3) — Кнопка resync рядом с бейджем (`POST /repos/:id/resync`); блок перезагружается, когда индекс
  обновился.
- **R16** (P3) — Все подписи блока из `client/messages/en/blast.json`, счётчики ICU plural.
- **R17** — Документация: spec `specs/blast-radius.md`, карта API `server/README.md`, фасад
  `repo-intel/README.md` и `CLAUDE.md`, `client/README.md`, `mcp/README.md`, `mcp/docs/tools.md`,
  `specs/devdigest-mcp.md`.
- **R18** (P1, P2) — Открытый PR в форке `inc198107/dev-digest` с описанием (какой subagent что сделал) и видео
  1–3 мин по сценарию курса (раздел «Demo»).
- **R19** (P3, опционально, только по решению D12) — Graph view с переключателем Tree/Graph.

| R | Задачи |
|---|---|
| R1 | T2, T4, T6 |
| R2 | T3, T4, T6 |
| R3 | T3, T6 |
| R4 | T4, T6 |
| R5 | T2, T3, T6 |
| R6 | T2, T5, T8 |
| R7 | T3, T5, T8, T10 |
| R8 | T3, T4, T8 |
| R9 | T4, T5 |
| R10 | T3, T4, T6 |
| R11 | T3, T8 |
| R12 | T7, T10 |
| R13 | T4, T6, T7 |
| R14 | T6 |
| R15 | T6 |
| R16 | T6 |
| R17 | T1, T9 |
| R18 | T10, T12 |
| R19 | T11 |

## Architecture changes

### Контракт (T2, обе копии одинаково: сначала `server/src/vendor/shared/contracts/brief.ts`, затем `client/src/vendor/shared/contracts/brief.ts`)

```ts
/** Why a blast map is incomplete; same values as the repo-intel facade's DegradedReason. */
export const BlastDegradedReason = z.enum(['flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data']);

export const BlastTotals = z.object({
  symbols: z.number().int().nonnegative(),
  /** Sum of total_callers over downstream (a function calling two changed symbols counts twice). */
  callers: z.number().int().nonnegative(),
  endpoints: z.number().int().nonnegative(),
  crons: z.number().int().nonnegative(),
});

/** Limits the server actually applied to this map (from repo-intel constants). */
export const BlastLimits = z.object({
  max_callers_per_symbol: z.number().int().positive(),
  bfs_depth: z.number().int().positive(),
});

export const DownstreamImpact = z.object({
  symbol: z.string(),
  file: z.string(),                                   // NEW: declaring file
  callers: z.array(BlastCaller),                      // capped, ordered
  total_callers: z.number().int().nonnegative(),      // NEW: before the cap
  endpoints_affected: z.array(z.string()),
  crons_affected: z.array(z.string()),
});

export const BlastRadius = z.object({
  changed_symbols: z.array(ChangedSymbol),
  downstream: z.array(DownstreamImpact),
  summary: z.string(),
  totals: BlastTotals,                                // NEW
  degraded: z.boolean(),                              // NEW
  reason: BlastDegradedReason.nullable(),             // NEW
  indexed_sha: z.string().nullable(),                 // NEW
  limits: BlastLimits,                                // NEW
});
```

`ChangedSymbol`, `BlastCaller`, `PrBrief` не меняются (PrBrief компонует новый `BlastRadius`). Новые экспорты
(`BlastDegradedReason`, `BlastTotals`, `BlastLimits`) идут через существующий `export * from './contracts/brief.js'`.
(Комментарии `// NEW` в сниппете только для плана; в коде JSDoc.)

### Фасад repo-intel (T3): `types.ts`, `repository.ts`, `service.ts`

Сигнатура `RepoIntel.getBlastRadius(repoId, changedFiles)` не меняется, результат расширяется:

```ts
export interface BlastChangedSymbol { file: string; name: string; kind: string; /** Callers before the per-symbol cap. */ totalCallers: number }
export interface BlastCallerRow { file: string; symbol: string; viaSymbol: string; /** Declaring (changed) file of viaSymbol. */ viaFile: string; line: number; rank: number }
export interface BlastLimits { maxCallersPerSymbol: number; bfsDepth: number }
export interface BlastResult {
  changedSymbols: BlastChangedSymbol[];
  callers: BlastCallerRow[];                 // capped per (viaFile, viaSymbol)
  impactedEndpoints: string[];               // flat union, kept for compatibility
  factsByFile?: Record<string, { endpoints: string[]; crons: string[] }>;  // now on both paths
  /** Reverse import edges (file -> files importing it) for hops 2..bfsDepth; index path only. */
  importersByFile?: Record<string, string[]>;
  source: 'index' | 'scan';
  /** repo_index_state.last_indexed_sha; absent on the scan path. */
  indexedSha?: string;
  limits: BlastLimits;                       // bfsDepth = BFS_DEPTH on index, 1 on scan
  degraded?: boolean;
  reason?: DegradedReason;
}
```

`repository.ts`:
- `getResolvedCallers`: в select добавить `declFile`; условие `from_path <> decl_file`; `leftJoin(file_rank)` и
  `coalesce(rank, 0)`; `ORDER BY from_path, line` для детерминизма.
- новый `getImporters(repoId, files): Promise<{ fromFile: string; toFile: string }[]>` — `file_edges WHERE
  repo_id = $1 AND to_file IN (…)`, пустой вход → `[]`.

`service.ts` `getBlastRadius`: разбор состояния по D3/D6, фильтры D4, лимит D2, обход D5, facts в fallback D7,
`[]` по D16. `getIndexState`, `tryGetIndexState`, pipeline и `INDEXER_VERSION` не трогаются. Новых зависимостей
нет: `extractCrons` импортируется из того же `adapters/codeindex/extract.js`, что и `extractEndpoints` (то же ребро
модулей, новых нарушений dependency-cruiser нет).

### Новый модуль `server/src/modules/blast/` (T4, T5)

| Файл | Кольцо | Содержимое |
|---|---|---|
| `domain.ts` | domain | `toBlastRadius(read: BlastIndexRead): BlastRadius`, `reachableFiles(start, importersByFile, bfsDepth)`, `formatBlastSummary(totals)`; чистые, без I/O |
| `ports.ts` | application | `BlastIndexRead`, `BlastReadReason`, `BlastIntelSource`, `BlastPull`, `BlastPullSource`, `BlastLogger`, `BlastContext` (локальные типы, D15) |
| `constants.ts` | domain | `BLAST_LOG_EVENT = 'blast_radius'`, тексты лог-сообщений D9, `BLAST_RATE_LIMIT = { max: 60, timeWindow: '1 minute' }` |
| `service.ts` | application | `BlastService({ pulls, intel, now })`, метод `get(workspaceId, prId, ctx)` |
| `schemas.ts` | http | `BlastParams = IdParams` |
| `routes.ts` | http | `GET /pulls/:id/blast`, `{ params: BlastParams, response: { 200: BlastRadius } }`, `config.rateLimit` |

`repository.ts` модулю не нужен (своих таблиц нет). Регистрация: одна строка в `server/src/modules/index.ts`.
Композиция: геттер `blastPullSource` в `server/src/platform/container.ts`; сервис собирается в `routes.ts`
(`new BlastService({ pulls: container.blastPullSource, intel: container.repoIntel, now: () => Date.now() })`).
Миграций нет.

### Клиент (T6)

- `client/src/lib/hooks/blast.ts`: `usePrBlast(prId, headSha, enabled)`, `useBlastResync(repoId, prId)`,
  чистая `isResyncSettled(state, startedAtMs)`; строка `export * from "./blast";` в `client/src/lib/hooks/index.ts`.
- `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/`: `BlastRadiusCard.tsx`,
  `BlastRadiusCard.test.tsx`, `helpers.ts`, `helpers.test.ts`, `constants.ts`, `styles.ts`, `index.ts`,
  `_components/SummaryBar/{SummaryBar.tsx,index.ts}`, `_components/SymbolTree/{SymbolTree.tsx,index.ts}`.
- `OverviewTab/OverviewTab.tsx` (новые пропсы `repoId`, `repoFullName`, `headSha`), `[number]/page.tsx`
  (передаёт их), `client/messages/en/blast.json` (новые ключи).

### MCP (T7)

`mcp/src/application/ports.ts` (`BlastRadiusView`, метод `blastRadius(prId)` в `DevDigestApi`),
`mcp/src/infrastructure/api-views.ts` (zod 4 схема + `Assert<Fits<BlastRadius, BlastRadiusView>>`),
`mcp/src/infrastructure/http-api.ts` (`GET /pulls/:id/blast`), новый `mcp/src/domain/blast-payload.ts`,
`mcp/src/tools/get-blast-radius.ts`, `mcp/src/domain/messages.ts` и `outcome.ts` (без `not_implemented`),
`mcp/src/presentation/instructions.ts` (одна фраза о `get_blast_radius`, ≤ 600 символов).

### Маршруты

| Метод | Путь | Ответ | Ошибки |
|---|---|---|---|
| GET | `/pulls/:id/blast` | `BlastRadius` | 422 `validation_error` (не uuid), 404 `not_found` («Pull request not found»), 429 (60/мин) |

Без изменений: `GET /repos/:id/index-state`, `POST /repos/:id/resync`.

## Phased tasks

### Phase 1 — Spec и контракт

#### T1 — Spec `specs/blast-radius.md`
- Action: по `specs/_TEMPLATE.md` написать cross-module spec (Modules touched: server · client · mcp). Status
  `approved` после утверждения плана; Milestone M4. Goal; Scope In/Out (из D12, D17, D18 и раздела Out of scope);
  Contract changes (сниппет из «Architecture changes», маршрут, «миграций нет»); Behaviour: поток, D2–D11, D14,
  D16, состояния UI (loading, error, данные, нет символов, нет вызывающих, degraded по каждой причине, capped),
  edge cases (пустые `pr_files`, только не-TS файлы, новые файлы PR вне индекса, удалённые файлы, одноимённые
  символы в двух файлах, `partial` без графа); Acceptance criteria = R1–R18 с перечнем тестовых наборов; Open
  questions = открытые вопросы этого плана. Сценарий видео a–g включить в Acceptance.
- Why: R17; правило «новая фича начинается со spec».
- Module: docs (cross-module)
- Type: docs
- Skills to use: typescript-expert, security
- Owned paths: `specs/blast-radius.md`
- Depends-on: утверждение плана
- Known gotchas: спека повторяет утверждённые решения, а не изобретает новые; если пользователь изменил D-решение,
  писать утверждённый вариант.
- Acceptance: `test -f specs/blast-radius.md`; `grep -c "^## " specs/blast-radius.md` ≥ 6 (Goal, Scope,
  Contract changes, Behaviour, Acceptance criteria, Open questions); `grep -n "GET /pulls/:id/blast" specs/blast-radius.md` находит строку.

#### T2 — Контракт `BlastRadius` в обеих копиях
- Action: внести изменения из «Architecture changes → Контракт» в `server/src/vendor/shared/contracts/brief.ts`,
  затем байт-в-байт в `client/src/vendor/shared/contracts/brief.ts`. Обновить фикстуру `BlastRadius.parse(...)` в
  `server/test/contracts.test.ts` и добавить кейсы: полный валидный объект проходит; без `totals` не проходит;
  `reason: 'bogus'` не проходит; `indexed_sha: null` и `reason: null` проходят; `PrBrief.parse` с новым blast проходит.
- Why: R5, R6, R10, R1 (контракт первым).
- Module: server (vendor/shared) + client (vendor/shared)
- Type: core
- Skills to use: zod, typescript-expert, onion-architecture, security
- Owned paths: `server/src/vendor/shared/contracts/brief.ts`, `client/src/vendor/shared/contracts/brief.ts`,
  `server/test/contracts.test.ts`
- Depends-on: утверждение плана
- Known gotchas: менять обе копии (client INSIGHTS 2026-11-25, проверка parity падает на дрейф); `brief.ts` не
  числится в `.shared-parity-known.json`, baseline не трогать; клиент импортирует из shared только `import type`
  (client INSIGHTS 2026-11-22); файлы контрактов могут быть CRLF — Edit-инструментом.
- Acceptance: `diff server/src/vendor/shared/contracts/brief.ts client/src/vendor/shared/contracts/brief.ts` пуст;
  `node .claude/skills/onion-architecture/scripts/check-shared-parity.mjs` код 0; `cd server && pnpm exec vitest
  run test/contracts.test.ts` зелёный; `cd server && pnpm typecheck`, `cd client && pnpm typecheck`,
  `cd mcp && npm run typecheck` зелёные.

### Phase 2 — Фасад, домен, UI и MCP (параллельно)

#### T3 — repo-intel: `getBlastRadius` для M4 (QUIRK A/B/C, обход `BFS_DEPTH`, facts в fallback, `flag_off`)
- Action:
  1. `types.ts`: поля из «Architecture changes → Фасад» (`totalCallers`, `viaFile`, `BlastLimits`,
     `importersByFile`, `source`, `indexedSha`, `limits`); JSDoc у `factsByFile` «present on both paths».
  2. `repository.ts`: `getResolvedCallers` (select `declFile`, `from_path <> decl_file`, `leftJoin(file_rank)` +
     `coalesce(rank, 0)`, `ORDER BY from_path, line`); новый `getImporters(repoId, files)`.
  3. `service.ts` `getBlastRadius`:
     - флаг выключен → скан, `reason: 'flag_off'`;
     - прочитать состояние; `changedFiles.length === 0` → пустой результат с `degraded`/`reason`/`indexedSha`
       по состоянию, `source: 'index'`, `limits` (D16);
     - `full`/`partial` → persistent-путь, `partial` даёт `degraded: true, reason: 'index_partial'`;
       `failed` → скан + `index_failed`; `degraded` → скан + `degradedReason ?? 'no_data'`; нет строки → скан + `no_data`;
     - persistent: пропуск ссылки, если `fromPath === declFile` или вызывающий файл объявляет символ с тем же
       именем среди изменённых файлов (множество `path\0name` из уже прочитанных `declRows`); дедуп по
       `(fromPath, enclosing, declFile, toSymbol)` с минимальной строкой; группы `(declFile, toSymbol)`; сортировка
       rank desc, file asc, line asc; `totalCallers` = размер группы после фильтров; срез `MAX_CALLERS_PER_SYMBOL` на группу;
     - обход: frontier = файлы оставшихся вызывающих; для hop = 2..`BFS_DEPTH`: `getImporters(frontier)` →
       `importersByFile[toFile].push(fromFile)`, новые файлы в следующий frontier; `getFileFacts` по всем
       достигнутым файлам → `factsByFile`; `impactedEndpoints` = объединение;
     - вернуть `source: 'index'`, `indexedSha: state.lastIndexedSha || undefined`,
       `limits: { maxCallersPerSymbol: MAX_CALLERS_PER_SYMBOL, bfsDepth: BFS_DEPTH }`;
     - скан (fallback): `viaFile = sym.file`, ключ дедупа включает `sym.file`, `factsByFile[file] = { endpoints:
       extractEndpoints(content), crons: extractCrons(content) }`, тот же лимит на символ и `totalCallers`,
       `source: 'scan'`, `limits.bfsDepth = 1`, без `importersByFile`.
     - Обновить JSDoc `getBlastRadius`/`tryPersistentBlast` (убрать «always degraded in T1»).
  4. Новый hermetic-тест `server/test/repo-intel-blast.test.ts` (подмена приватного `svc.repo`, как в
     `repo-intel-facade-degraded.test.ts`; fallback-кейсы через временный каталог клона в `os.tmpdir()` и фейковый
     `codeIndex`): (a) символ A с 25 вызывающими высокого ранга и B с 3 низкого → у A 20 строк и `totalCallers` 25,
     у B 3 и 3 (на старом коде падает); (b) ссылка из файла, объявляющего одноимённый символ среди изменённых,
     исключена; (c) `partial` → `degraded: true`, `reason: 'index_partial'`, данные есть, `source: 'index'`;
     (d) `full` → `degraded` falsy, `indexedSha` из состояния, `limits` = `{20, 2}`; (e) `failed` → `index_failed`,
     `source: 'scan'`; флаг выключен → `flag_off`; (f) `getImporters` вызван ровно `BFS_DEPTH - 1` раз,
     `importersByFile` и `factsByFile` содержат файл второго шага; (g) fallback: `factsByFile` с эндпоинтом и cron
     из файла вызывающего, `limits.bfsDepth` 1; (h) две ссылки одной функции на строках 65 и 34 → одна строка 34;
     (i) `[]` → один вызов чтения состояния, ни одного чтения символов.
- Why: R2, R3, R5, R7, R8, R10, R11.
- Module: server / repo-intel
- Type: backend
- Skills to use: onion-architecture, drizzle-orm-patterns, typescript-expert, security
- Owned paths: `server/src/modules/repo-intel/service.ts`, `server/src/modules/repo-intel/types.ts`,
  `server/src/modules/repo-intel/repository.ts`, `server/test/repo-intel-blast.test.ts`,
  `server/test/repo-intel-facade-degraded.test.ts` (только если существующий тест ломается)
- Depends-on: T2 (не по коду, по утверждённой форме)
- Known gotchas: потребители читают только через фасад, фасад деградирует, а не бросает (`repo-intel/CLAUDE.md`);
  не трогать `pipeline/*` и `INDEXER_VERSION`; RepoIntel-тест-дубля нет (server INSIGHTS 2026-11-27), отсюда
  подмена `svc.repo`; `parseSymbols` синхронный, `withTimeout` не останавливает парсинг (repo-intel INSIGHTS) —
  на горячий путь парсинг не добавлять; drizzle 0.38: сравнение двух колонок через `ne(colA, colB)` или
  `sql\`${a} <> ${b}\``; пути в индексе с прямыми слэшами (repo-intel INSIGHTS 2026-11-27).
- Acceptance: `cd server && pnpm exec vitest run test/repo-intel-blast.test.ts test/repo-intel-facade-degraded.test.ts`
  зелёный; `cd server && pnpm typecheck` без ошибок в owned paths; `bash .claude/skills/onion-architecture/scripts/check-boundaries.sh`
  без новых нарушений; `git diff --stat -- server/src/modules/repo-intel/pipeline server/src/modules/repo-intel/constants.ts`
  пуст.

#### T4 — blast: порты и чистый мапер
- Action: создать `server/src/modules/blast/ports.ts` (типы из таблицы модуля; `BlastIndexRead` повторяет поля
  `BlastResult` из T3, массивы `readonly`), `domain.ts`, `constants.ts`.
  `toBlastRadius(read)`:
  1. `changed_symbols` = `read.changedSymbols` (file asc, name asc) → `{ name, file, kind }`;
  2. группы по `viaFile\0viaSymbol`; отбросить вызывающего с `file === viaFile`; дедуп `(file, symbol)` с
     минимальной строкой; сортировка rank desc, file asc, line asc; срез `limits.maxCallersPerSymbol`;
     `total_callers = max(changedSymbol.totalCallers, callers.length)`; группы без вызывающих в `downstream` не входят;
  3. эндпоинты/cron группы = объединение `factsByFile` по `reachableFiles(файлы вызывающих группы,
     importersByFile, limits.bfsDepth)`, уникальные, по алфавиту;
  4. порядок групп по D10;
  5. `totals` (`symbols` = длина `changed_symbols`, `callers` = Σ `total_callers`, `endpoints`/`crons` = число
     уникальных по всем группам), `summary = formatBlastSummary(totals)` вида `2 changed symbols · 3 callers ·
     3 endpoints · 0 cron/jobs` (единственное число для 1);
  6. `degraded = read.degraded === true`, `reason = degraded ? (read.reason ?? 'no_data') : null`,
     `indexed_sha` = непустой `read.indexedSha` или `null`, `limits` в snake_case.
  `reachableFiles(start, importersByFile, bfsDepth)`: start = шаг 1, ещё `bfsDepth - 1` шагов по
  `importersByFile`, без повторов, порядок детерминирован.
  Тест `server/test/blast-domain.test.ts`: группировка плоского списка по символу; одноимённые символы из двух
  файлов дают две группы; вызывающий из файла объявления отброшен; дедуп с минимальной строкой; лимит и
  `total_callers`; эндпоинты шага 1 и шага 2 приписаны только своему символу; при `bfsDepth: 1` шаг 2
  игнорируется; порядок групп и вызывающих; символ без вызывающих не в `downstream`, но в `changed_symbols`;
  `totals` и `summary` (включая все нули и единственное число); `degraded/reason/indexed_sha` для `full`,
  `index_partial`, `degraded` без `reason`; результат проходит `BlastRadius.safeParse`.
- Why: R1, R2, R4, R8, R9, R10, R13.
- Module: server / blast
- Type: backend
- Skills to use: onion-architecture, zod, typescript-expert, security
- Owned paths: `server/src/modules/blast/domain.ts`, `server/src/modules/blast/ports.ts`,
  `server/src/modules/blast/constants.ts`, `server/test/blast-domain.test.ts`
- Depends-on: T2
- Known gotchas: domain без I/O, часов и `process.env` (проверка conventions); модуль не импортирует
  `repo-intel/service.ts`, `repository.ts` и `constants.ts` (`no-cross-module-internals`), лимиты приходят во входе;
  сравнение строк для сортировки без локали (детерминизм тестов); скаффолд `new-module.mjs` можно не запускать —
  он создаёт `repository.ts`, который здесь не нужен.
- Acceptance: `cd server && pnpm exec vitest run test/blast-domain.test.ts` зелёный (≥ 12 кейсов);
  `cd server && pnpm typecheck` без ошибок в owned paths; `check-boundaries.sh` без новых нарушений;
  `grep -rniE "llm|openai|openrouter" server/src/modules/blast` пуст.

#### T6 — UI: блок Blast radius на Overview
- Action:
  1. `client/src/lib/hooks/blast.ts`: `usePrBlast(prId, headSha, enabled)` (D13: ключ `["pr-blast", prId,
     headSha]`, `api.get<BlastRadius>(\`/pulls/${prId}/blast\`)`, `enabled: !!prId && enabled`, `staleTime`
     5 мин, `refetchOnWindowFocus: false`, `retry: 1`); `useBlastResync(repoId, prId)` → `{ start, isPending,
     isWaiting, isError, timedOut }` поверх `useResyncRepoIntel` и `useRepoIntelStatus(waiting ? repoId : null,
     waiting)`: при `isResyncSettled` — invalidate `["pr-blast", prId]` и стоп; через 2 мин стоп с `timedOut`;
     чистая `isResyncSettled(state, startedAtMs)` (`Date.parse(state.updatedAt) >= startedAtMs`) + тест
     `client/src/lib/hooks/blast.test.ts`. Экспорт в `lib/hooks/index.ts`.
  2. `BlastRadiusCard` (`prId`, `repoId`, `repoFullName`, `headSha`, `enabled`): состояния — loading
     (скелетон, `role="status"`, `aria-label` = `t("loading")`), error без данных (`ErrorState` + retry; 4xx inline),
     данные. `SummaryBar`: четыре счётчика из `totals` с подписями `stat.*`, бейдж при `degraded` с текстом
     `degraded.reason.<reason>`, кнопка resync для `index_partial`/`no_data`/`index_failed` (не для `flag_off`,
     `repo_too_large`), короткий `indexed_sha` (7 символов). `SymbolTree`: строка символа = кнопка-шеврон
     (`<Icon.ChevronDown />`/`ChevronRight`, `aria-expanded`, `aria-label` `toggle.expand/collapse`) + `symbol()`
     моноширинным + файл + справа `callerCount` или `callerCountCapped` (если `total_callers > callers.length`);
     раскрыта: вызывающие `↳ file:line name` как ссылки (`target="_blank"`, `rel="noopener noreferrer"`,
     `aria-label` `openOnGithub` с видимым `file:line`), без `repoFullName` — простой текст; ниже группа чипов
     эндпоинтов (синие, `var(--accent)`) и отдельно cron (янтарные, `var(--warn)`); первые `DEFAULT_EXPANDED_GROUPS`
     раскрыты; в конце свёрнутая строка `noCallersGroup` со списком символов без вызывающих. Пустые: нет символов →
     `noSymbols`; нет `downstream` → `noDownstream` (+ строка без вызывающих). Сноска `limits` из
     `limits.max_callers_per_symbol` и `limits.bfs_depth`. Порядок не меняется. Цвета только CSS-переменные в `styles.ts`.
  3. `helpers.ts`: `symbolsWithoutCallers(blast)`, `callerLinkSha(blast, headSha)`, `canResync(reason)`,
     `isCapped(group)`; тесты в `helpers.test.ts`.
  4. `OverviewTab.tsx`: `<BlastRadiusCard …/>` сразу после `IntentCard`; `page.tsx`: передать `repoId`,
     `repoFullName`, `headSha={pr.head_sha}`.
  5. `client/messages/en/blast.json`: сохранить существующие ключи (`stat.*`, `view.*`, `graph.*`), перевести
     `callerCount` и `noDownstream` в ICU plural, добавить `title`, `loading`, `error.title`, `error.fallback`,
     `callerCountCapped` (`{shown} of {total} callers`), `noSymbols`, `noCallersGroup` (plural), `endpoints`,
     `crons`, `toggle.expand`, `toggle.collapse`, `openOnGithub` (`Open {location} on GitHub`), `indexedAt`,
     `limits` (`Top {max} callers per symbol · endpoints and cron jobs within {depth, plural, one {# import hop}
     other {# import hops}}`), `degraded.badge`, `degraded.reason.{index_partial,no_data,index_failed,flag_off,repo_too_large}`,
     `resync.cta`, `resync.waiting`, `resync.error`, `resync.timeout`.
  6. `BlastRadiusCard.test.tsx` (мок `@/lib/hooks/blast`, `NextIntlClientProvider` с `messages/en/blast.json`):
     loading; error + retry; полные данные (4 числа, порядок символов как в ответе, `href` =
     `https://github.com/o/r/blob/<indexed_sha>/<file>#L<line>`, эндпоинты и cron в разных группах); `indexed_sha:
     null` → sha из `headSha`; сворачивание меняет `aria-expanded` и прячет вызывающих; capped «20 of 37 callers»;
     нет вызывающих → текст `noDownstream`; нет символов → `noSymbols`; `index_partial` → бейдж + кнопка, клик
     зовёт `start`; `flag_off` → бейдж без кнопки; сноска с числами из `limits` (в компоненте нет литералов 20 и 2).
- Why: R1–R5, R10, R13–R16.
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library,
  typescript-expert, security
- Owned paths: `client/src/lib/hooks/blast.ts`, `client/src/lib/hooks/blast.test.ts`, `client/src/lib/hooks/index.ts`,
  `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/**`,
  `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/OverviewTab.tsx`,
  `client/src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/styles.ts`,
  `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`, `client/messages/en/blast.json`
- Depends-on: T2
- Known gotchas: только `import type` из `@devdigest/shared` и открыть страницу в `pnpm dev` после изменений
  (client INSIGHTS 2026-11-22, проверяется в T10); счётчики ICU plural (2026-11-29); `<Icon.ChevronDown />`, не
  `<Icon name>` (2026-11-29); `githubBlobUrl` + `aria-label` с видимым `path:line` (WCAG 2.5.3, 2026-11-27); данные
  только через hook, `fetch` не вызывать; 4xx не тостятся, рисовать inline; строки только через
  `useTranslations("blast")`; компонент route-local, в showcase не добавляется (это не `@devdigest/ui`).
- Acceptance: `cd client && pnpm exec vitest run BlastRadiusCard lib/hooks/blast` зелёный (≥ 12 кейсов в
  `BlastRadiusCard.test.tsx`); `cd client && pnpm test` и `pnpm typecheck` зелёные;
  `grep -nE "\b(20|2)\b" "client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/BlastRadiusCard.tsx"`
  не находит лимитов; `grep -rn "fetch(" "client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard"` пуст.

#### T7 — MCP: настоящий `get_blast_radius`
- Action:
  1. `application/ports.ts`: `BlastRadiusView` (поля контракта из T2) и `blastRadius(prId, options)` в `DevDigestApi`.
  2. `infrastructure/api-views.ts`: zod 4 `BlastRadiusViewSchema: z.ZodType<BlastRadiusView>` и
     `Assert<Fits<BlastRadius, BlastRadiusView>>`; `infrastructure/http-api.ts`: `GET /pulls/:id/blast`, route-метка
     `GET /pulls/:id/blast`, таймаут чтения, 404 → `not_found`.
  3. `domain/blast-payload.ts` (чистый): `buildBlastPayload(view, { repo, pr, maxChars })` → данные по D14
     (`callers` строками `"path:line name"`, `no_callers` строками `"name (file)"`), обрезка по
     `MAX_DATA_CHARS` с `has_more`/`truncated_by_budget`; `blastHeadline(...)` только из чисел, `repo`, номера PR и
     `reason`.
  4. `tools/get-blast-radius.ts`: описание ≤ 300 символов, например «Show what a PR can break: symbols it changes,
     their callers (file:line) and the HTTP endpoints and cron jobs that depend on them, from DevDigest's repo
     index. repo='owner/name', pr=number. Call before reviewing or merging a PR.»; схема `repo` (1..200), `pr`
     (int 1..1 000 000); аннотации D14; обработчик `resolvePull(sync: true)` → `loadPullDetail` → `blastRadius` →
     `ok(headline, data, next)`; `Next:` — resync на Overview при `degraded` с причиной resync, про флаг при
     `flag_off`, иначе ссылка `<webUrl>/repos/<repo_id>/pulls/<number>`; 404 маршрута → `prNotFound`; 429 →
     `rateLimited`.
  5. Удалить `notImplemented()` и код `not_implemented` (`domain/messages.ts`, `domain/outcome.ts`);
     `presentation/instructions.ts`: добавить «get_blast_radius(repo, pr) shows what a PR can break» в пределах 600.
  6. Тесты: переписать `test/tools/get-blast-radius.test.ts` (полная карта; заголовок без текста из репо;
     порядок символов сохранён; неизвестный PR → `pr_not_found` с шагом; репо не подключено → `repo_not_connected`;
     `index_partial` → ok с хвостом заголовка и `Next:` про resync; `flag_off`; пустая карта → объяснение;
     5xx/timeout/429; обрезка по бюджету); новый `test/domain/blast-payload.test.ts`; правки
     `test/contract/tools-list.test.ts` (вместо проверки заглушки: описание не начинается с «Not implemented»,
     ≤ 300, `readOnlyHint: true`), `test/domain/basics.test.ts`, `test/infrastructure/http-api.test.ts`,
     `test/fakes/fake-api.ts`, `test/fixtures/api-responses.ts`.
- Why: R12, R13.
- Module: mcp
- Type: mcp
- Skills to use: typescript-expert, zod, security
- Owned paths: `mcp/src/application/ports.ts`, `mcp/src/infrastructure/api-views.ts`,
  `mcp/src/infrastructure/http-api.ts`, `mcp/src/domain/blast-payload.ts`, `mcp/src/domain/messages.ts`,
  `mcp/src/domain/outcome.ts`, `mcp/src/tools/get-blast-radius.ts`, `mcp/src/presentation/instructions.ts`,
  `mcp/test/tools/get-blast-radius.test.ts`, `mcp/test/domain/blast-payload.test.ts`, `mcp/test/domain/basics.test.ts`,
  `mcp/test/contract/tools-list.test.ts`, `mcp/test/contract/budgets.test.ts`, `mcp/test/infrastructure/http-api.test.ts`,
  `mcp/test/fakes/fake-api.ts`, `mcp/test/fixtures/api-responses.ts`
- Depends-on: T2
- Known gotchas (`mcp/CLAUDE.md`, `mcp/INSIGHTS.md`): ответы только текстом, без `structuredContent` и
  `outputSchema`; данные из репо внутри одного `<untrusted>`-маркера; stdout только JSON-RPC, логи в stderr с id,
  статусами и длительностями; shared только `import type`, `zod` не маппить в `paths`; регистрация без побочных
  эффектов; бюджеты `tools/list` ≤ 8000, описание ≤ 300, инструкции ≤ 600, ответ ≤ 21000; id в фикстурах
  v4-формы (`11111111-1111-4111-8111-111111111111`); типы view проверять `Assert<Fits<…>>`; `rateLimited()` сейчас
  говорит про старт ревью — для blast нужна общая формулировка (параметр сообщения).
- Acceptance: `cd mcp && npm test && npm run typecheck` зелёные; `grep -rn "not_implemented\|notImplemented" mcp/src mcp/test`
  пуст; в выводе `tools-list.test.ts` размер `tools/list` ≤ 8000.

### Phase 3 — Сервис, маршрут и документация

#### T5 — blast: сервис, маршрут, проводка
- Action:
  1. `service.ts`: `BlastServiceDeps { pulls: BlastPullSource; intel: BlastIntelSource; now: () => number }`;
     `get(workspaceId, prId, ctx)`: `pulls.getPull` → нет → `NotFoundError('Pull request not found')`;
     `getChangedFiles` (уникальные пути) → ровно один `intel.getBlastRadius(pull.repoId, files)` →
     `toBlastRadius` → одна строка `ctx.log.info({...}, msg)` по D9 → результат.
  2. `schemas.ts` (`BlastParams`), `routes.ts`: `GET /pulls/:id/blast`, `{ params: BlastParams, response:
     { 200: BlastRadius } }`, `config: { rateLimit: BLAST_RATE_LIMIT }`, обработчик `getContext` →
     `service.get(workspaceId, req.params.id, { log: req.log })`.
  3. `server/src/modules/index.ts`: импорт и запись `blast`.
  4. `server/src/platform/container.ts`: геттер `blastPullSource` (объектный литерал над `reviewRepo.getPull` →
     `{ id, repoId, number, headSha }` и `reviewRepo.getPrFiles` → `path[]`), JSDoc.
  5. Тест `server/test/blast-service.test.ts` (фейки портов, без контейнера): PR не в workspace → `NotFoundError`,
     фасад не вызван; `getBlastRadius` вызван ровно один раз с путями PR (дубликаты схлопнуты), в том числе при
     пустом списке; результат проходит `BlastRadius.safeParse`; одна info-строка с `event: 'blast_radius'`,
     `source`, числами и `duration_ms` из `now`, в логе нет путей файлов и имён символов; при `source: 'scan'`
     другое сообщение.
- Why: R6, R7, R9.
- Module: server / blast + composition root
- Type: backend
- Skills to use: onion-architecture, fastify-best-practices, zod, typescript-expert, security
- Owned paths: `server/src/modules/blast/service.ts`, `server/src/modules/blast/routes.ts`,
  `server/src/modules/blast/schemas.ts`, `server/src/modules/index.ts`, `server/src/platform/container.ts`,
  `server/test/blast-service.test.ts`
- Depends-on: T3, T4
- Known gotchas: сервис не берёт `Container` и не создаёт репозитории (server CLAUDE.md); `reply.code()` для
  бизнес-ошибок нельзя — бросать `NotFoundError`; `response`-схема строже данных даёт 500
  `ResponseSerializationError` (server INSIGHTS 2026-11-25: `int`, `nullable`); `Date.now()` только в routes;
  `container.ts` CRLF — Edit-инструментом; если `container.repoIntel` не присваивается `BlastIntelSource`,
  остановиться и сообщить (расхождение T3/T4), не править чужие файлы; `GET /pulls/:id` заполняет `pr_files`
  (server INSIGHTS 2026-11-22).
- Acceptance: `cd server && pnpm exec vitest run test/blast-service.test.ts test/blast-domain.test.ts` зелёный;
  `cd server && pnpm typecheck` и `pnpm exec vitest run --exclude '**/*.it.test.ts'` зелёные;
  `bash .claude/skills/onion-architecture/scripts/check-boundaries.sh` без новых нарушений;
  `grep -n "response" server/src/modules/blast/routes.ts` находит `200: BlastRadius`.

#### T9 — Документация
- Action: `server/README.md` — узел `blast` в mermaid-карте API (`GET /pulls/:id/blast`), пункт в «Read routes
  for the MCP server» (контракт `BlastRadius`, ошибки 404/422/429, «calls GET /pulls/:id first»), короткий абзац
  о Blast Radius (persistent-путь без парсинга, `source` в логе); `server/src/modules/repo-intel/README.md` —
  семантика `getBlastRadius` (лимит на символ, причины degraded, `source`, `importersByFile` и `BFS_DEPTH`,
  facts в fallback); `server/src/modules/repo-intel/CLAUDE.md` — `getBlastRadius` больше не «reserved»: используется
  модулем `blast` (M4); `client/README.md` — карта маршрутов: страница PR вызывает `GET /pulls/:id/blast`;
  `mcp/README.md` и `mcp/docs/tools.md` — раздел `get_blast_radius` (поток, формат ответа, ошибки), убрать
  `not_implemented` из таблицы кодов; `specs/devdigest-mcp.md` — Behaviour `get_blast_radius`, R14 и строка
  Scope/Out приведены к реальной реализации.
- Why: R17.
- Module: docs (server, client, mcp, specs)
- Type: docs
- Skills to use: typescript-expert, security
- Owned paths: `server/README.md`, `server/src/modules/repo-intel/README.md`, `server/src/modules/repo-intel/CLAUDE.md`,
  `client/README.md`, `mcp/README.md`, `mcp/docs/tools.md`, `specs/devdigest-mcp.md`
- Depends-on: T1 (и утверждённые D-решения)
- Known gotchas: описывать утверждённое поведение, сверяясь с кодом T3/T5/T7 по мере готовности; не трогать
  `docs/plans/devdigest-mcp.md` (история L04).
- Acceptance: `grep -n "/pulls/:id/blast" server/README.md client/README.md mcp/README.md mcp/docs/tools.md specs/devdigest-mcp.md`
  находит каждый файл; `grep -n "not_implemented" mcp/README.md mcp/docs/tools.md` пуст;
  `grep -n "reserved" server/src/modules/repo-intel/CLAUDE.md` больше не упоминает `getBlastRadius`.

### Phase 4 — Интеграционный тест (и опциональный граф)

#### T8 — Integration-тест маршрута на реальном Postgres
- Action: `server/test/blast-route.it.test.ts` (Testcontainers, `startPg`/`dockerAvailable`, `seed`, `buildApp` +
  `app.inject`, аналоги `server/test/conventions.it.test.ts` и `pulls-lookup.it.test.ts`). Вставить: repo с
  `clonePath` на **несуществующий** каталог (доказывает, что клон не читается), PR + `pr_files`
  (`src/helpers.ts`), `repo_index_state` (`full`, `last_indexed_sha`), `symbols` (`rowsToX` экспортирован в
  `src/helpers.ts`), `references` с `decl_file` = `src/helpers.ts` из `src/routes.ts` и `src/models.ts`, плюс
  ссылка из самого `src/helpers.ts` с `decl_file` = `src/helpers.ts` (QUIRK C), 25 ссылок второго символа (лимит),
  `file_rank`, `file_facts` (`src/routes.ts`: `GET /x`, `PUT /x`; `src/app.ts`: `GET /health`), `file_edges`
  `src/app.ts → src/models.ts` (шаг 2). Кейсы: 200 и `BlastRadius.safeParse` ok; ≥ 2 вызывающих из двух файлов;
  `src/helpers.ts` не среди вызывающих; `GET /x` у символа, `GET /health` приписан через шаг 2; второй символ: 20
  вызывающих, `total_callers` 25; `limits` = `{20, 2}`; `indexed_sha` из состояния; статус `partial` →
  `degraded: true`, `reason: 'index_partial'`; случайный uuid → 404 `not_found`; `abc` → 422; PR другого
  workspace → 404 (если seed позволяет создать второй workspace, иначе пропустить с комментарием-JSDoc).
- Why: R6, R7, R8, R11.
- Module: server
- Type: test
- Skills to use: onion-architecture, drizzle-orm-patterns, fastify-best-practices, typescript-expert, security
- Owned paths: `server/test/blast-route.it.test.ts`
- Depends-on: T5
- Known gotchas: DB-тесты только `*.it.test.ts` (root CLAUDE.md); реальные ранги проще вставить строками
  `file_rank`, чем подменять `repoIntel` (server INSIGHTS 2026-11-27); в свежем worktree запускать
  `node node_modules/vitest/vitest.mjs run …` (2026-11-29); `"references"` — зарезервированное слово SQL, через Drizzle-схему.
- Acceptance: `cd server && pnpm exec vitest run test/blast-route.it.test.ts` зелёный при запущенном Docker
  (≥ 8 кейсов); `cd server && pnpm exec vitest run .it.test` без новых падений.

#### T11 — (опционально, только при «да» на D12) Graph view
- Action: в `BlastRadiusCard` переключатель Tree/Graph (`view.tree`/`view.graph`, `aria-pressed`), новый
  `_components/BlastGraph/BlastGraph.tsx`: SVG без новых зависимостей, три колонки (символ → файлы вызывающих →
  эндпоинты/cron), `role="img"` + `aria-label` `graph.ariaLabel`, пусто → `graph.empty`; тесты переключателя и
  пустого графа в `BlastRadiusCard.test.tsx`.
- Why: R19.
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library,
  typescript-expert, security
- Owned paths: `client/src/app/repos/[repoId]/pulls/[number]/_components/BlastRadiusCard/**`, `client/messages/en/blast.json`
- Depends-on: T6
- Known gotchas: те же, что у T6; новые зависимости и lockfile не трогать.
- Acceptance: `cd client && pnpm exec vitest run BlastRadiusCard` и `pnpm typecheck` зелёные.

### Phase 5 — Проверка, демо и сдача

#### T10 — Сквозная проверка и подготовка демо
- Action: прогнать все команды; живая проверка на dev-стеке по разделу «Demo» (шаги 1–6); заполнить таблицу
  «команда → результат» в отчёте; подготовить текст описания PR (таблица «задача → subagent → результат»,
  ссылки на spec и план, место для ссылки на видео). Код не меняется; найденные дефекты → в раунд исправлений.
- Why: R7, R12, R18.
- Module: все
- Type: meta
- Skills to use: typescript-expert, security
- Owned paths: нет (только чтение и команды)
- Depends-on: T1–T9 (и T11, если взята)
- Known gotchas: сид-PR #482 не годится для оценки (фейковый `head_sha`, пустые `patch`; server INSIGHTS
  2026-12-02) — использовать только как сценарий `no_data`; перед blast открыть PR в UI (заполнение `pr_files`).
- Acceptance: зелёные `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`,
  `cd server && pnpm exec vitest run .it.test`, `cd client && pnpm test && pnpm typecheck`,
  `cd mcp && npm test && npm run typecheck`, `bash .claude/skills/onion-architecture/scripts/check-boundaries.sh`,
  `node .claude/skills/onion-architecture/scripts/check-shared-parity.mjs`; живые проверки: `index-state.status ==
  "full"`; для фикстурного PR `totals.callers ≥ 2`, `totals.endpoints ≥ 1`; в логе API строка `blast_radius` с
  `"source":"index"`; `updatedAt` состояния индекса одинаков до и после запроса; страница PR открыта в `pnpm dev`
  без ошибок сборки; ответ `get_blast_radius` в Claude Code совпадает с блоком по числам и символам.

#### T12 — Insights
- Action: после ревью и исправлений запустить `/engineering-insights` для `server/`, `server/src/modules/repo-intel/`,
  `client/`, `mcp/` (обязательный шаг из root CLAUDE.md).
- Why: R18 (процесс).
- Module: server, repo-intel, client, mcp
- Type: meta
- Skills to use: engineering-insights
- Owned paths: `server/INSIGHTS.md`, `server/src/modules/repo-intel/INSIGHTS.md`, `client/INSIGHTS.md`, `mcp/INSIGHTS.md`
- Depends-on: T10 и ревью
- Known gotchas: одна запись = один проверенный факт с датой; не дублировать CLAUDE.md.
- Acceptance: `git diff --stat -- '*INSIGHTS.md'` показывает новые строки минимум в двух из четырёх файлов.

## Parallel waves

| Волна | Задачи | Почему без пересечений |
|---|---|---|
| W1 | T1, T2 | `specs/blast-radius.md` vs два `brief.ts` + `contracts.test.ts` |
| W2 | T3, T4, T6, T7 (4 агента) | `repo-intel/*` + `test/repo-intel-*` vs `blast/{domain,ports,constants}.ts` + `test/blast-domain.test.ts` vs `client/**` vs `mcp/**` |
| W3 | T5, T9 | `blast/{service,routes,schemas}.ts`, `modules/index.ts`, `container.ts`, `test/blast-service.test.ts` vs README/CLAUDE.md/specs |
| W4 | T8 (+ T11, если взята) | `test/blast-route.it.test.ts` vs `client/.../BlastRadiusCard/**` |
| W5 | T10 → `architecture-reviewer` ∥ `plan-verifier` → один раунд исправлений → повторный ревью → T12 | последовательно |

DAG: T2 → {T3, T4, T6, T7}; {T3, T4} → T5 → T8; T1 → T9; T6 → T11; все → T10 → ревью → T12.
Ориентир по времени: W1 и W2 — 2026-12-04, W3 и W4 — 2026-12-05, W5 + видео + PR — до 2026-12-06 вечера.
Если к утру 2026-12-06 есть красные проверки, T11 не делается.

Коммиты (оркестратор, после приёмки): T2 `feat(shared): extend the blast radius contract`, T3 `fix(repo-intel):
cap blast callers per symbol and report partial indexes`, T4+T5 `feat(api): add the blast radius route`, T8
`test(api): cover the blast radius route on postgres`, T6 `feat(web): show the blast radius on the pr overview`,
T7 `feat(mcp): implement get_blast_radius`, T1+T9 `docs: document blast radius`.

## Testing

| Слой | Файл | Что доказывает |
|---|---|---|
| Контракт | `server/test/contracts.test.ts` | новые поля обязательны, enum причин, `PrBrief` валиден |
| Фасад (hermetic) | `server/test/repo-intel-blast.test.ts` | QUIRK A/B/C, `flag_off`, обход `BFS_DEPTH`, facts в fallback, детерминизм |
| Домен (pure) | `server/test/blast-domain.test.ts` | плоские callers → downstream (P2), исключение файла объявления, порядок, итоги, summary |
| Use case (fakes) | `server/test/blast-service.test.ts` | 404, ровно один вызов фасада, строка лога D9, нет LLM |
| Маршрут (Postgres) | `server/test/blast-route.it.test.ts` | схема ответа, SQL-фильтр QUIRK C, лимит, шаг 2, `partial`, 404/422, клон не читается |
| UI (RTL) | `BlastRadiusCard.test.tsx`, `helpers.test.ts`, `lib/hooks/blast.test.ts` | loading, данные, нет вызывающих, нет символов, degraded/partial, flag_off, error, ссылки, сворачивание, resync |
| MCP | `get-blast-radius.test.ts`, `blast-payload.test.ts`, `tools-list.test.ts`, `http-api.test.ts`, `basics.test.ts` | та же карта, ошибки, бюджеты, аннотации |
| Живая | T10 | индекс `full`, ≥ 2 вызывающих и ≥ 1 эндпоинт, лог `source: index`, MCP = UI |

## Demo и приёмка

### Фикстуры (ветки создаёт и пушит пользователь; гейт `/pr-self-review` действует и на них, `--no-verify` — только решение пользователя)

1. **Основная (≥ 2 вызывающих, ≥ 1 эндпоинт):** ветка `demo/blast-settings-helper` от `main` форка, PR в
   `inc198107/dev-digest` (не мержить). Изменение поведения `rowsToSettings` в
   `server/src/modules/settings/helpers.ts` (например, пропускать строки со значением `undefined`). Ожидаемо по
   коду: вызывающие `server/src/modules/settings/routes.ts` (обработчики `GET /settings` строка 34 и `PUT /settings`
   строка 65 → одна строка на функцию, строка 34) и `server/src/modules/settings/feature-models.ts:45`;
   эндпоинты из `file_facts` файла `settings/routes.ts`, где маршруты объявлены однострочно: `GET /settings`,
   `GET /settings/secrets-status`, `PUT /settings` (файловая привязка, см. Risks). Шаг 2: импортёры
   (`modules/index.ts`, `platform/container.ts`) однострочных маршрутов не имеют. Запасной вариант с
   демонстрацией шага 2 (пример из задания): `reviewToDto` в `server/src/modules/reviews/helpers.ts` → вызывающие
   `reviews/repository.ts`, `reviews/service.ts`, эндпоинты через `reviews/routes.ts` (импортирует `service.ts`),
   например `GET /pulls/:id/runs`, `GET /pulls/:id/reviews`.
2. **Нет вызывающих:** ветка `demo/blast-no-callers`, изменение `buildRunTrace` в
   `server/src/platform/trace-builder.ts` (файл никто не импортирует: server CLAUDE.md и `grep` по `server/src`,
   `server/test`). Ожидаемо: символы есть, `downstream` пуст, текст `noDownstream`.
   (`platform/model-router.ts` не брать: `file` определяет его как `data`, парсинг ненадёжен.)

### Подготовка

1. `./scripts/dev.sh` (Git Bash). Репозиторий `inc198107/dev-digest` подключён в UI; иначе добавить и дождаться клона.
2. `curl -s localhost:3001/repos/<repoId>/index-state` → `status: "full"`, `stats.edgesWritten > 0`. Иначе
   `curl -s -X POST localhost:3001/repos/<repoId>/resync` и повторять проверку (индекс ~600 файлов, бюджет 110 с).
3. В UI открыть список PR репозитория (синхронизация), открыть фикстурный PR (это заполняет `pr_files`).
4. `curl -s localhost:3001/pulls/<prId>/blast` → `totals.callers ≥ 2`, `totals.endpoints ≥ 1`, `degraded: false`.
   Если символов нет — проверить совпадение путей (`symbols.path` с прямыми слэшами против `pr_files.path`).
5. (Отменено решением пользователя 2026-12-03: на видео не показываем.) Сценарий «неполный индекс»: на dev-БД
   `docker compose exec postgres psql -U <user> -d <db> -c "UPDATE repo_index_state SET status='partial' WHERE repo_id='<repoId>'"`
   → обновить страницу → бейдж «Index incomplete» с причиной и кнопка Resync. Возврат: кнопка Resync (если статус
   остался `partial` из-за «нечего обновлять» в incremental — `UPDATE … SET status='full'`). Альтернатива без
   правки БД: сид-PR #482 `acme/payments-api` (только чтение): клона нет → бейдж причины `no_data`.
6. Claude Code из корня репо, сервер `devdigest` одобрен; запрос «Use DevDigest get_blast_radius for
   inc198107/dev-digest PR #<n>» → числа и символы совпадают с блоком.
7. Терминал API: строка `blast_radius` с `"source":"index"` и сообщением «read from the persistent repo-intel index
   (no parsing, no LLM)»; `index-state.updatedAt` не изменился.

### Сценарий видео (1–3 мин, порядок из «Як перевірити»)

| # | Время | Что показать |
|---|---|---|
| a | 0:00–0:20 | Фикстурный PR → Overview → блок Blast radius: сводка сверху (символы, вызывающие, эндпоинты, cron/jobs) |
| b | 0:20–0:40 | Под `rowsToSettings()` вызывающие `file:line` и под ними чипы эндпоинтов (cron отдельно) |
| c | 0:40–1:05 | Открыть в редакторе `settings/routes.ts:34` и `settings/feature-models.ts:45`: там вызывается именно изменённая функция, а не её зависимости |
| d | 1:05–1:15 | Клик по `file:line` → GitHub открывает ровно эту строку (sha индекса) |
| e | 1:15–1:45 | PR `demo/blast-no-callers` → текст «no downstream callers» (состояние «неполный индекс» на видео не показываем — решение пользователя 2026-12-03) |
| f | 1:45–2:20 | Claude Code: «покажи карту влияния этого PR» → `get_blast_radius`, числа и символы совпадают с блоком |
| g | 2:20–2:40 | Одна фраза: «Карта собирается из индекса repo-intel, построенного один раз при клоне или resync (символы, разрешённые ссылки, граф импортов, ранги, факты о маршрутах в Postgres), поэтому запрос — это несколько SELECT и детерминированная группировка: модели нечего спрашивать и нечего перепарсивать; строка лога `source: index` это подтверждает» |

### Сдача

PR из `homework-04` в `main` форка `inc198107/dev-digest` после PASS `/pr-self-review` (запускает пользователь).
Описание: что сделано, решения D1–D18 кратко, таблица «задача → subagent (implementer/sonnet, planner,
architecture-reviewer, plan-verifier) → результат», команды проверки, ссылка на видео, строка
`🤖 Generated with [Claude Code](https://claude.com/claude-code)`.

## Risks

- `extractEndpoints` видит только однострочные регистрации (`app.get('/path', …)` в одной строке); многострочные
  маршруты DevDigest (`app.get(\n '/pulls/:id/intent'`) невидимы, эндпоинтов меньше реального. Экстрактор и
  `INDEXER_VERSION` не меняем (вне объёма); фикстура выбрана с однострочными маршрутами.
- Привязка эндпоинтов файловая: символу приписываются все маршруты файла вызывающего (например,
  `GET /settings/secrets-status` для `rowsToSettings`), а шаг 2 через type-only импорты расширяет набор ещё. В UI
  это «may depend», сноска `limits` объясняет глубину.
- Эндпоинты считаются по показанным (≤ 20) вызывающим; у «горячего» символа часть маршрутов может не попасть.
- Индекс отражает ветку по умолчанию на `indexed_sha`: символы, добавленные PR, и новые файлы PR не видны;
  переименования видны по новому пути; символы удалённых файлов видны (это полезно).
- `partial` из-за soft budget не имеет графа и разрешённых ссылок: вызывающих не будет совсем; бейдж и Resync это
  объясняют. `getIndexState` по-прежнему считает `partial` не деградированным (другой UI на это опирается) —
  расхождение задокументировано, не исправляется.
- Завершение resync определяется по продвижению `updatedAt`; если incremental «без изменений» его не двигает,
  клиент перестанет ждать через 2 мин и перезапросит карту (`resync.timeout`).
- Пути индекса на Windows: `symbols.path` должны быть с прямыми слэшами, как `pr_files.path`; проверяется в
  T10 шаг 4.
- Тестовые файлы считаются вызывающими (они действительно зависят от кода).
- Уровень логгера API должен быть `info`, иначе строки D9 не видно (`LOG_LEVEL`).
- Fallback-скан на большом клоне дорогой (ripgrep на символ + чтение файлов): ограничение 60/мин.
- `get_blast_radius` вызывает `loadPullDetail` (GitHub): без токена или при rate limit — ошибка с шагом, как у
  `run_agent_on_pr`.
- Типы `BlastIndexRead` (T4) и `BlastResult` (T3) пишутся параллельно: расхождение ловит typecheck в T5
  (`container.repoIntel` → `BlastIntelSource`); при нём T5 останавливается и сообщает.
- `RepoIntelService` получает весь `Container` (известный долг, в baseline); задача его не исправляет и не
  добавляет новых нарушений.
- Дедлайн 2026-12-06 23:45: при отставании выпадает T11, видео пишется по P1-сценарию.

## Out of scope

- Prior PRs (D17), Graph view без явного согласия (D12), e2e-flow (D18).
- Изменение `extractEndpoints`/`extractCrons`, пайплайна индексации, `INDEXER_VERSION`, миграции.
- Эндпоинты, объявленные в самих изменённых файлах (видны в диффе), фильтр символов по затронутым hunk-ам.
- LLM-резюме, сохранение карты или `PrBrief` в БД.
- Смена семантики `getIndexState`/`tryGetIndexState`, рефакторинг DI-долга `RepoIntelService`.

## Success criteria

- Все Acceptance задач T1–T10 выполнены; `architecture-reviewer` и `plan-verifier` дают PASS после не более
  одного раунда исправлений.
- На живом стеке: блок на Overview с ≥ 2 реальными вызывающими и ≥ 1 эндпоинтом для фикстурного PR; клик по
  `file:line` открывает ту же строку на GitHub; состояния «нет вызывающих» и «неполный индекс» показаны; MCP
  отвечает той же картой; лог показывает `source: index`.
- Открыт PR в форке с описанием и видео 1–3 мин по сценарию a–g.

## Red-flags check

- [x] Every R maps to ≥ 1 task (таблица трассировки R → T)
- [x] Dependencies form a DAG (T2 → {T3,T4,T6,T7}; {T3,T4} → T5 → T8; T1 → T9; T6 → T11; всё → T10 → T12)
- [x] No overlapping owned paths inside a wave (таблица волн; `container.ts` и `modules/index.ts` только у T5,
  `brief.ts` только у T2, `BlastRadiusCard/**` у T6 и T11 в разных волнах)
- [x] Every Acceptance is measurable (команды, grep, число кейсов, наблюдаемые значения API)
- [x] No task touches a do-not-touch path (миграции, `INDEXER_VERSION`, `pipeline/*`, `reviewer-core/`, сиды,
  baselines, lockfiles не входят ни в одни Owned paths)
- [x] Shared contract меняется в обеих копиях и первым (T2 до кода)
- [x] Spec — задача T1

## Open questions

1. D1: расширяем `BlastRadius` (рекомендация) или обёртка `BlastRadiusResponse { data: BlastRadius, … }`?
   По умолчанию — расширяем.
2. D5: обход обратных импортов на глубину `BFS_DEPTH` в объёме (рекомендация) или только шаг 1? По умолчанию —
   в объёме.
3. D12/D17: Graph view (T11) делать при наличии времени? Prior PRs оставить вне объёма? По умолчанию — T11 только
   по вашему «да», Prior PRs вне объёма.
4. Демо «неполный индекс»: правка `repo_index_state` на dev-БД (рекомендация) или сид-PR #482 (`no_data`)? И
   устраивают ли имена веток `demo/blast-settings-helper` и `demo/blast-no-callers` (пушите вы)?
