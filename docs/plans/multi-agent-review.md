# Plan: Multi-Agent Review (SPEC-06)
Status: approved (by the user, 2026-12-18, via /run-plan)

## Overview
Source: `specs/multi-agent-review.md` (SPEC-06, Status: approved). Worktree A лабы L07, ветка от `lab-L07`
после contracts-first коммита `fe507fb`. Execution mode: **multi-agent** (выбран пользователем: "Prefer
multi-agent mode with disjoint owned paths, implementers on model sonnet, at most 5 agents at once").
План выполняют `implementer` агенты (модель `sonnet`) после того, как пользователь одобрит план: 13 задач
в 3 волнах (5 / 5 / 3). `/run-plan` запускается только после того, как главная сессия подтвердит готовность
окружения (`server/.env`, `client/.env.local`, `node_modules` в `server/`, `client/`, `mcp/`, `reviewer-core/`, `e2e/`).

Что строится:
- server (`modules/reviews`):
  - старт `POST /pulls/:id/review` с `agentIds`/`retryOf`: строка `multi_agent_runs` и все `agent_runs`
    в одной транзакции;
  - исполнитель: не больше 4 агентов одного запроса одновременно, очередь в памяти, отмена, которая
    не теряется, `completed_at`, текст reaper'а;
  - атрибуция находок;
  - 4 новых маршрута: чтение мульти-прогона, список по PR, Cancel all, оценки.
- client:
  - пикер агентов в "Run Review" и ссылка "Multi-agent run" в таймлайне PR;
  - страница Configure run;
  - страница результатов: Columns / Tabs, "Where agents disagree", Retry, Cancel all, a11y.
- e2e: флоу `11-multi-agent-review`.

Заморожено. Ни одна задача это не правит:
- обе копии `@devdigest/shared` (`server/src/vendor/shared/**`, `client/src/vendor/shared/**`);
- `server/src/db/schema/**` и `server/src/db/migrations/**` (0019 применена);
- `client/src/vendor/ui/nav.ts`, `client/messages/en/shell.json`, `client/messages/en/ci.json`;
- `server/src/modules/ci/**`, `agent-runner/**`, `reviewer-core/**`;
- seed (`server/src/db/seed.ts`), три onion-baseline файла, lockfiles.

Если задаче не хватает изменения в общем контракте, она останавливается и сообщает, чего именно не хватает
(D3). Общие файлы, которые разрешено только дополнять: `server/src/modules/index.ts` (план его не трогает),
`server/src/platform/container.ts`, `client/src/components/showcase/Showcase.tsx`. Ещё два, `server/README.md`
и `docs/design/README.md`, обновляет doc-writer после `/run-plan`, не реализаторы.

## Acceptance criteria (from the spec, ids unchanged)
Старт `POST /pulls/:id/review`:
- AC-1: `agentIds` (1–8) → строки `agent_runs` и `runs` в ответе в порядке списка → T6.
- AC-2: запрос на ≥2 агента (`agentIds` или `all`) → строка `multi_agent_runs`, её id в `multi_agent_run_id` → T1, T6.
- AC-3: `agent_runs.multi_agent_run_id` = id этой строки → T6.
- AC-4: один агент без `retryOf` → строки нет, `multi_agent_run_id: null` → T1, T6.
- AC-5: один `batch_id` на запрос → T6.
- AC-6: parent и все `agent_runs` в одной транзакции → T6.
- AC-7: не ровно одно из `agentId`/`agentIds`/`all:true` → 400 `invalid_run_request` → T1, T6.
- AC-8: плохой `agentIds` → 422 `validation_error` → T6.
- AC-9: `all:true` > 8 → 422 `too_many_agents` → T1, T6.
- AC-10: чужой agent id → 404 → T6.
- AC-11: чужой PR → 404 → T6.
- AC-12: `retryOf` без `agentIds` → 400 → T1, T6.
- AC-13: `retryOf` чужого workspace или другого PR → 404 → T6.
- AC-14: `agentIds` + `retryOf` → новая строка с `retry_of_id` → T1, T6.
- AC-15: выключенный агент в `agentIds` разрешён → T6.
- AC-16: поля `pr_id`, `runs`, `reviews` сохраняются → T6.
- AC-17: 429 после 10 запросов в минуту → T6.

Исполнение:
- AC-18: не больше 4 агентов запроса одновременно → T6.
- AC-19: ожидающий агент стартует в порядке запроса → T6.
- AC-20: diff и intent один раз на запрос → T6.
- AC-21: падение одного агента не останавливает остальных → T6.
- AC-22: отмена одного не останавливает остальных → T6.
- AC-23: отменённый ожидающий не стартует и не зовёт модель → T6.
- AC-24: diff не загрузился → все `failed` с одним текстом → T6.
- AC-25: в трейсе токены, cost, grounding и строки отброшенных находок → T6.
- AC-26: в трейсе и Live log нет строк чужого агента → T6.
- AC-27: `completed_at` пишется, когда последний прогон в терминальном статусе → T6.
- AC-28: рестарт → `failed` + "Interrupted: the API restarted before this run finished" → T6.

Чтение:
- AC-29: `GET /multi-agent-runs/:id` → `MultiAgentRun` → T11.
- AC-30: поля колонки → T11.
- AC-31: `queued` в колонке, пока ждёт слот → T1, T11.
- AC-32: `GET /runs/:id` для ожидающего → `running` → T6.
- AC-33: правило статуса мульти-прогона → T1, T11.
- AC-34: `wall_clock_ms` → T1, T11.
- AC-35: `total_tokens` → T1, T11.
- AC-36: `total_cost_usd` → T1, T11.
- AC-37: `GET /pulls/:id/multi-agent-runs`, новые первыми → T11.
- AC-38: 404 для чужого или несуществующего id → T11.
- AC-39: не-uuid → 422 → T11.
- AC-40: только `source='local'` → T11.
- AC-41: чтения без модели и GitHub → T11.

Атрибуция:
- AC-42: `FindingAttribution` в `GET /pulls/:id/reviews`, `GET /runs/:id`, `GET /multi-agent-runs/:id` → T2, T11.
- AC-43: вне мульти-прогона `multi_agent_run_id: null` → T2.
- AC-44: недостающие поля null, ответ валиден → T2.
- AC-45: старый `FindingRecord` без полей парсится → T2.

Оценки:
- AC-46: по одной `AgentRunEstimate` на агента → T11.
- AC-47: медиана длительности последних 10 done/local прогонов на текущей модели → T1, T11.
- AC-48: медиана стоимости → T1, T11.
- AC-49: `sample_size`, медианы null при 0 → T1, T11.

Cancel all и список прогонов PR:
- AC-50: отменить queued и running, вернуть число → T6 (ядро отмены), T11.
- AC-51: done и failed не трогать → T11.
- AC-52: `GET /pulls/:id/runs` отдаёт `multi_agent_run_id` → T2.

Сайдбар:
- AC-53: пункт "Multi-Agent Review" (Users) в GLOBAL → T5.
- AC-54: активен на `/multi-agent` → T5.

Дропдаун "Run Review":
- AC-55: заголовок "Pick agents to run" и чекбокс на каждого включённого агента → T7.
- AC-56: выключенных нет → T7.
- AC-57: при первом открытии все отмечены → T7.
- AC-58: "Select all" отмечает всех и меняет текст на "Clear" → T7.
- AC-59: "Clear" снимает все и меняет текст на "Select all" → T7.
- AC-60: "~N.Ns" / "no estimate yet" → T5 (формат), T7.
- AC-61: подписи кнопки запуска → T7.
- AC-62: >8 → кнопка недоступна + подсказка → T7, T8.
- AC-63: один агент → таб Agent runs → T7.
- AC-64: ≥2 → страница результатов → T7.
- AC-65: "Configure run…" → T7.
- AC-66: "Configure agents…" остаётся → T7.
- AC-67: "Running…" и повторный клик игнорируется → T7, T8.
- AC-68: нет включённых агентов → T7.
- AC-69: предупреждение merged → T7.
- AC-70: ошибка старта → toast → T7, T8.

Страница Configure run:
- AC-71: заголовок и два шага → T8.
- AC-72: список PR без stale → T8.
- AC-73: `?pr=` выбирает PR, в том числе stale → T8.
- AC-74: `?pr=` не из репо → notice → T8.
- AC-75: без PR → "Pick a pull request first" → T8.
- AC-76: карточки агентов → T5, T8.
- AC-77: без `?agents=` все отмечены → T8.
- AC-78: `?agents=` → T8.
- AC-79: "Select all" / "Clear all" → T8.
- AC-80: подписи кнопки → T8.
- AC-81: итоговая оценка → T5, T8.
- AC-82: "+ k without estimate" → T5, T8.
- AC-83: ≥2 → страница результатов → T8.
- AC-84: 1 → таб Agent runs → T8.
- AC-85: нет агентов → T8.
- AC-86: нет PR → T8.
- AC-87: ошибка загрузки + Retry → T8.
- AC-88: оценки не загрузились → T8.

Страница результатов:
- AC-89: шапка → T12.
- AC-90: meta-строка → T12.
- AC-91: "Configure run" ведёт с `?pr&agents` → T12.
- AC-92: `?view=` → T12.
- AC-93: обновление без перезагрузки → T3, T12.
- AC-94: loading → T12.
- AC-95: not found → T12.
- AC-96: 5xx → error + Retry → T12.
- AC-97: прогонов не осталось → T12.

Columns view:
- AC-98: колонка на каждый прогон, в порядке создания → T9.
- AC-99: шапка колонки, "Deleted agent" → T5, T9.
- AC-100: duration, cost и score для done → T9.
- AC-101: failed/cancelled → ошибка → T9.
- AC-102: сортировка находок → T5, T9.
- AC-103: "No findings." → T9.
- AC-104: футер колонки → T9.
- AC-105: >5 колонок → горизонтальный скролл → T9.
- AC-106: View trace → drawer (Live log или trace) → T4, T9, T12.

Tabs + detail:
- AC-107: таб на каждый прогон → T9.
- AC-108: открыт первый таб → T9.
- AC-109: summary card → T9.
- AC-110: полные карточки находок → T4, T9.
- AC-111: Accept/Dismiss видны на обеих страницах → T3, T9, T12.
- AC-112: Learn недоступен → T4, T9.
- AC-113: "Turn into eval case" от агента находки → T4, T9.
- AC-114: failed-таб → T9.

Where agents disagree:
- AC-115: блок в обоих видах → T10, T12.
- AC-116: правило совпадения → T1.
- AC-117: построение групп → T1.
- AC-118: каждая находка ровно в одной группе → T1, T11.
- AC-119: детерминизм → T1, T11.
- AC-120: карточка группы → T1, T10.
- AC-121: ячейка с находкой → T1, T10.
- AC-122: "did not flag" → T1, T10.
- AC-123: "no result" → T1, T10.
- AC-124: что такое конфликт → T1, T10.
- AC-125: порядок групп → T1, T10.
- AC-126: switch выключен при открытии → T10, T12.
- AC-127: фильтр → T10.
- AC-128: пустой фильтр → T10.
- AC-129: ссылка "Multi-agent run" в таймлайне. В спеке стоит после AC-130, id не меняются → T7.
- AC-130: "No findings from any agent." → T10.
- AC-131: решения по находкам не меняют группы → T1, T11.

Also flagged by:
- AC-132: чипы → T9.
- AC-133: чип → показать группу и дать ей фокус → T10, T12.

Retry и Cancel all:
- AC-134: кнопка Retry → T12.
- AC-135: запуск retry → T12.
- AC-136: "Retry of" → T12.
- AC-137: "Cancel all" → T12.
- AC-138: объявление об отмене → T12.

Доступность и цвета:
- AC-139: radiogroup со стрелками → T12.
- AC-140: switch → T10.
- AC-141: статус и severity текстом → T5, T9, T10.
- AC-142: live region о статусах → T12.
- AC-143: фокус возвращается после drawer → T4, T12.
- AC-144: имя чекбокса = имя агента → T7, T8.
- AC-145: `aria-disabled` + `aria-describedby` → T7, T8.
- AC-146: палитра из 8 цветов по позиции → T5, T8, T9, T10.
- AC-147: строки из next-intl → T5 и все UI-задачи (T4, T7, T8, T9, T10, T12).

e2e:
- AC-148: флоу → T13.
- AC-149: детерминированные локаторы, без запуска ревью → T13.

## Plan-readiness
Спека `Status: approved`, `[NEEDS CLARIFICATION]` нет (grep: 0), "Open questions: None". У каждого AC стабильный id.
Контракты contracts-first коммита покрывают всё, что нужно планy (проверено по `fe507fb`).

| AC | Criterion | Verdict | Evidence / note |
|---|---|---|---|
| AC-1…AC-6 | старт: строки в порядке, parent, `multi_agent_run_id`, `batch_id`, транзакция | OK | `RunRequest.agentIds` (`server/src/vendor/shared/contracts/platform.ts:328-341`); схема `agent_runs.multi_agent_run_id`, `multi_agent_runs.completed_at/retry_of_id` (`server/src/db/schema/runs.ts:50-82`); batch уже есть (`server/src/modules/reviews/service.ts:124`). Порядок требует D6: `now()` в транзакции один |
| AC-7…AC-17 | валидация, ошибки, rate limit | OK | правило "ровно одно поле" сервис проверяет по appendix п.1; конверт ошибок `server/src/app.ts:145-193`; `AppError` с произвольным кодом уже используется (`service.ts:60`); 10/min уже стоит (`routes.ts:32`) |
| AC-18…AC-28 | пул 4, FIFO, изоляция, отмена, `completed_at`, reaper | OK | сейчас агенты идут по одному (`run-executor.ts:128-165`); diff и intent один раз (`run-executor.ts:104-126`); строки "grounding dropped" шлёт reviewer-core (`reviewer-core/src/review/run.ts:208-209`); reaper `run.repo.ts:126-133`. AC-22/23/50 требуют D5: `RunBus.complete` стирает флаг отмены (`server/src/platform/sse.ts:79`) |
| AC-29…AC-41 | чтения | OK | `MultiAgentRun`, `AgentColumn`, `FindingGroup`, `MultiAgentRunSummary`, `MultiAgentCancelResult` (`observability.ts`); `IdParams` = uuid → 422 (`server/src/modules/_shared/schemas.ts:11`) |
| AC-42…AC-45 | атрибуция | OK | `FindingAttribution`, все поля nullish (`review-api.ts:16-35`) |
| AC-46…AC-49 | оценки | OK | `AgentRunEstimate` (`observability.ts`); округление медианы см. D14 |
| AC-50…AC-52 | Cancel all, `RunSummary.multi_agent_run_id` | OK | `trace.ts` `RunSummary.multi_agent_run_id` nullish |
| AC-53, AC-54 | сайдбар | OK | уже сделано замороженными файлами: `client/src/vendor/ui/nav.ts:38-44`, `resolveHref` `nav.ts:79-82`, `activeKeyFor` `client/src/components/app-shell/helpers.ts:28`. Остаётся тест |
| AC-55…AC-70 | дропдаун | OK | `RunReviewDropdown.tsx`; предупреждение `client/messages/en/prReview.json:45`; kit `Checkbox` с `ariaLabel` |
| AC-71…AC-88 | Configure run | OK | `usePulls` (`client/src/lib/hooks/core.ts:100-110`), `useAgents`, `formatUsd` по правилам run-cost (`client/src/vendor/ui/primitives/CostBadge.tsx:14-22`); прочтение AC-81/82 см. D14 |
| AC-89…AC-97 | страница результатов | OK | `useParams`/`useSearchParams` как в `pulls/page.tsx` |
| AC-98…AC-114 | Columns / Tabs | OK | у `FindingCard` нет Learn, его добавляет T4; `CircularScore` (`client/src/vendor/ui/primitives/CircularScore.tsx`) |
| AC-115…AC-131 | группы (AC-129 стоит в спеке после AC-130) | OK | детерминированный алгоритм; прочтение "shorter title" см. D14 |
| AC-132…AC-138 | чипы, Retry, Cancel all | OK | — |
| AC-139…AC-147 | доступность | OK | kit `Toggle` `role="switch"` + `aria-checked` (`client/src/vendor/ui/primitives/Toggle.tsx:22-24`); `Drawer trapFocus` возвращает фокус (`client/src/vendor/ui/kit/Drawer.tsx:45`, `focus-scope.ts:68,84`) |
| AC-148, AC-149 | e2e | OK | следующий свободный номер 11 (`e2e/specs/01…10`); SPEC-07 своих флоу не добавляет (`specs/export-to-ci.md:65`) |

Блокирующих Spec issues нет. Пять мест я прочитал буквально (D14). Если пользователь читает их иначе,
это правка спеки через `spec-creator` (REVISE) до `/run-plan`, а не правка плана.

## Decisions
- D1 — Режим исполнения: multi-agent, 13 задач, волны 5 / 5 / 3, у задач одной волны owned paths не
  пересекаются. (user)
- D2 — Реализаторы на модели `sonnet`, не больше 5 агентов одновременно. (user)
- D3 — Заморожены пути из Overview. Если нужно изменение в shared или schema, задача останавливается и
  сообщает точный дифф, который нужен. Главная сессия добавляет его в `lab-L07`, worktree делает rebase.
  Сейчас таких изменений не видно: все контракты и колонки есть в `fe507fb`. (user + caller)
- D4 — Весь серверный код остаётся в `server/src/modules/reviews` и раскладывается по папкам колец
  `domain/`, `application/`, `http/` и по файлам `repository/` (R1). (default, not confirmed)
- D5 — Отмена должна "держаться" (R2):
  - собственный набор отменённых run id в очереди `ReviewRunQueue`, одна на процесс;
  - финальные записи статуса идут с условием `WHERE status = 'running'`;
  - перед сохранением review исполнитель ещё раз проверяет отмену.
  (default, not confirmed)
- D6 — Порядок колонок: строки `agent_runs` вставляются в порядке запроса с `ran_at = clock_timestamp()`.
  Колонки, табы и группы читаются в порядке `ran_at ASC, id ASC`. Причина: `now()` один на всю транзакцию
  (`runs.ts:27` `defaultNow()`), и без этого все строки запроса получат одно и то же время.
- D7 — `FindingCard` и `RunTraceDrawer` переезжают в `client/src/components/{finding-card,run-trace-drawer}/`
  (спека это разрешает). Drawer получает `trapFocus` для AC-143 (R4). (default, not confirmed)
- D8 — Палитра агентов (R5): 8 оттенков, выведенных из `--accent` через CSS relative color
  (`hsl(from var(--accent) calc(h + k * 45) s l)`, k = 0…7). Файл маршрута
  `multi-agent/_lib/agent-palette.ts`, без hex-литералов и без правки `client/src/vendor/ui/styles.css`.
  (default, not confirmed)
- D9 — Владение строками (R6):
  - `client/messages/en/runs.json`. T5 (W1) пишет полный каталог из этого плана. В W2 файл только читают:
    если ключа нет, задача пишет об этом в отчёте и файл не правит. В W3 единственный, кто добавляет ключи,
    это T12.
  - `client/messages/en/prReview.json`. В W1 T4 добавляет один ключ, в W2 владелец T7.
  - Новых namespace-файлов нет: `client/src/i18n/request.ts:16-25` и так грузит все файлы.
  (default, not confirmed)
- D10 — Выбор PR на Configure делается через kit `SearchableSelect` с `ariaLabel` "Pull request". Опции у него
  кнопки, поэтому e2e находит их через `find role button` (R7). (default, not confirmed)
- D11 — Пока статус мульти-прогона `running`, страница результатов опрашивает `GET /multi-agent-runs/:id`
  каждые 2 с (NFR ≤ 3 с). Агрегированного SSE нет (R8). (default, not confirmed)
- D12 — Порядок проверок `POST /pulls/:id/review` (всё до первой вставки):
  1. схема тела → 422 `validation_error`;
  2. сочетание полей → 400 `invalid_run_request`;
  3. PR → 404;
  4. `retryOf` → 404;
  5. агенты → 404;
  6. лимит `all` → 422 `too_many_agents`.
  (default, not confirmed)
- D13 — `too_many_agents` бросается как `new AppError('too_many_agents', …, 422)` в сервисе,
  `platform/errors.ts` не меняется (так уже сделано в `service.ts:60`).
- D14 — Прочтения текста спеки. Их подтверждает пользователь, иначе REVISE:
  - (a) AC-81/82: T, C и N в `ceil(N/4)` считаются только по выбранным агентам с оценкой. Если оценки нет
    ни у одного, T и C показываются как "—" по правилу run-cost для неизвестного значения, а к ним
    добавляется "+ k without estimate".
  - (b) AC-81: медиана стоимости `null` при `sample_size > 0` в C не входит. Если неизвестны все, C = "—".
  - (c) AC-116:
    - "shorter title" = заголовок, в котором меньше разных слов, а порог = `shared ≥ min(|A|,|B|) / 2`
      (обычный overlap coefficient);
    - если в заголовке нет слов длиной ≥3, условие по словам выполняется (половина от 0 равна 0);
    - "at most 3 lines apart" = `max(start_a, start_b) − min(end_a, end_b) ≤ 3`.
  - (d) AC-47/48: медиана чётной выборки = среднее двух средних значений. `median_duration_ms` округляется
    `Math.round`.
  - (e) AC-89/90/138: числа во фразах через ICU plural ("1 selected agent", "1 agent",
    "Cancelled 1 agent run").
  - (f) AC-44:
    - `agent_id` = `run.agent_id ?? review.agent_id`;
    - `agent_name` берётся по этому агенту или `null`;
    - если строки прогона нет, `run_id`, `source` и `multi_agent_run_id` = `null`.
- D15 — Источник времени. `completed_at` ставится SQL `now()` в репозитории, `ran_at` = `clock_timestamp()`.
  В `service.ts` и `run-executor.ts` не появляется ни одного нового `Date.now()`, `new Date()` или
  `randomUUID()`: baseline `.onion-conventions-known.json:207-251` считает каждое вхождение.
- D16 — Дропдаун и Configure всегда шлют `agentIds`, в том числе для одного агента: путь один, и без
  `retryOf` по AC-4 строка `multi_agent_runs` не создаётся. `agentId` остаётся для MCP (AC-16).
  (default, not confirmed)
- D17 — `ReviewService` берёт `container.reviewRepo`, а не `new ReviewRepository(container.db)`. Поведение
  то же, а сервис и исполнитель можно тестировать на фейках.
- D18 — Тесты:
  - имя каждого теста начинается с `SPEC-06 AC-n`;
  - тесты с БД называются `*.it.test.ts` (testcontainers, своя Postgres);
  - LLM всегда фейковый, тесты, где идёт ревью, используют `offlineOverrides`.
- D19 — e2e-флоу `e2e/specs/11-multi-agent-review.flow.json`. Прогон `./scripts/e2e.sh` делается только после
  слияния A → B (раздел Verification спеки). До слияния это открытая строка матрицы plan-verifier.
- D20 — Новых зависимостей нет. Комментарии только `/** */` JSDoc, код и комментарии на английском.
  Реализаторы не коммитят: коммит делает главная сессия после явного "да" пользователя.
- D21 — Документацию (`server/README.md` API map, `client/README.md` route map, `docs/design/README.md`)
  реализаторы не трогают: её обновляет doc-writer после `/run-plan` (шаг 3 пользователя).
- D22 — Реализаторы не ставят зависимости, не мигрируют dev-БД и не поднимают API или web. Hermetic- и
  `.it`-тесты (своя Postgres через testcontainers) запускать можно.

## Recommendations
Adopted, все "default, not confirmed":
- R1 — Код сервера в `modules/reviews` по папкам колец, отдельного модуля нет.
  - Почему: `agent_runs`, `reviews` и `findings` принадлежат модулю reviews. Чужой модуль, который читает эти
    таблицы, это onion major (`server/INSIGHTS.md`, 2026-11-27, skill-usage). Папки `domain/`,
    `application/`, `http/` и `repository/` checks понимают (`server/.onion-rings.cjs`), так уже устроен eval.
  - Цена: в reviews legacy-файлы будут лежать рядом с папками колец.
- R2 — Отмена, которая держится (D5).
  - Почему: `ReviewService.cancelRun` вызывает `runBus.complete()` сразу после `cancel()`
    (`service.ts:89-94`), а `complete` стирает флаг (`sse.ts:79`). Работающий прогон этот флаг больше не
    видит, допишет `done` поверх `cancelled`, а ожидающий стартует. Это ломает AC-22, AC-23, AC-50 и AC-51.
  - Цена: меняется и отмена одиночного прогона. Ревью, которое закончилось в окне гонки, отбрасывается, а
    деньги за модель уже потрачены.
- R4 — Переезд `FindingCard` и `RunTraceDrawer` в `src/components` и `trapFocus` у drawer.
  - Почему: маршрут результатов не может импортировать `_components` маршрута PR (frontend-ui-architecture
    §7). Drawer сейчас не возвращает фокус.
  - Цена: на странице PR drawer начнёт закрываться по Escape и держать фокус внутри.
- R5 — Палитра из `--accent` (D8).
  - Почему: в `styles.css` есть только семантические переменные (`--crit`, `--warn`…). Hex-литералы
    запрещает `client/CLAUDE.md`. `vendor/ui/styles.css` не входит в пути A.
  - Цена: нужен CSS relative color, это Chrome ≥119. В jsdom проверяется индекс цвета, а не сам цвет.
- R6 — Каталог строк заранее и владельцы по волнам (D9).
  - Почему: два агента в одном JSON-файле в одной волне затирают друг друга. Так уже делали в eval (D23 плана
    eval-pipeline).
  - Цена: задача W2, которой не хватило ключа, ждёт W3.
- R7 — `SearchableSelect` для выбора PR (D10).
  - Почему: у него есть `ariaLabel` и клавиатура, а опции это кнопки, и e2e находит их детерминированно.
  - Цена: строка kit "No matches" захардкожена по-английски (это уровень kit, видна только при пустом поиске).
- R8 — Опрос каждые 2 с (D11).
  - Почему: проще, чем объединять несколько SSE-потоков, и укладывается в NFR 3 с.
  - Цена: до 30 GET в минуту, пока страница открыта и прогон идёт.

Not adopted, это альтернативы:
- отдельный модуль `server/src/modules/multi-agent/` (против R1);
- 8 токенов `--agent-1…8` в `client/src/vendor/ui/styles.css` (против R5). Это чище, но файл вне путей A,
  нужно явное "да";
- SSE для страницы результатов (против R8).

## Architecture changes
Server (`server/src/modules/reviews/`):
- `domain/` (новые, кольцо domain):
  - `run-request.ts`;
  - `multi-agent-status.ts`;
  - `finding-groups.ts`;
  - `run-estimates.ts`.
- `application/` (новые, кольцо application):
  - `run-queue.ts`: `ReviewRunQueue` и пул FIFO;
  - `run-control.ts`: `ReviewRunControl.cancel`;
  - `multi-agent-ports.ts`;
  - `multi-agent-runs.ts`: `MultiAgentRunsService`;
  - `run-estimates.ts`: `RunEstimatesService`.
- `repository/`:
  - новые: `start.repo.ts`, `unit-of-work.ts` (`DrizzleReviewStartUnitOfWork`), `multi-agent-read.repo.ts`
    (`MultiAgentRunsRepository`);
  - меняются: `run.repo.ts`, `review.repo.ts`.
- `http/multi-agent-routes.ts` (новый), его регистрирует `routes.ts`.
- Меняются: `service.ts`, `routes.ts`, `run-executor.ts`, `ports.ts`, `repository.ts`, `helpers.ts`.
- `server/src/platform/container.ts`, только новые getters:
  - `reviewRunQueue`, `reviewStartUow`, `reviewRunControl` (T6);
  - `multiAgentRunsRepo` (T11).
- Маршруты:
  - `POST /pulls/:id/review` меняется: `agentIds`, `retryOf`, `multi_agent_run_id`, response-схема
    `ReviewRunResponse`;
  - новые `GET /multi-agent-runs/:id`, `GET /pulls/:id/multi-agent-runs`, `POST /multi-agent-runs/:id/cancel`,
    `GET /agents/run-estimates`;
  - `GET /pulls/:id/runs`, `GET /pulls/:id/reviews`, `GET /runs/:id` получают новые поля.
- Контракты и миграции не меняются: всё уже в `fe507fb`.

Client:
- `client/src/lib/hooks/multi-agent.ts` (новый). Меняются `reviews.ts` и `index.ts` в той же папке.
- `client/src/lib/run-estimates.ts` (новый).
- `client/src/components/finding-card/**` и `client/src/components/run-trace-drawer/**`: компоненты переезжают
  сюда со страницы PR.
- `client/src/app/repos/[repoId]/multi-agent/` (новые):
  - `page.tsx`;
  - `_lib/**`;
  - `_components/{AgentMarker,RunStatusLabel,ConfigureRun}/**`;
  - `[runId]/page.tsx`;
  - `[runId]/_components/{MultiAgentResults,ColumnsView,TabsView,AlsoFlaggedBy,AgentDisagreements}/**`.
- Страница PR:
  - `RunReviewDropdown` переписывается;
  - `RunHistory` получает ссылку;
  - `PrDetailHeader` и `page.tsx` меняются только в проводке.
- Сообщения: `client/messages/en/runs.json`, `client/messages/en/prReview.json`.
- Showcase: `client/src/components/showcase/RunsShowcase.tsx` (новый) и одна строка в `Showcase.tsx`.

e2e: `e2e/specs/11-multi-agent-review.flow.json`.

## Tasks

### Phase 1 (W1) — фундамент: домен, атрибуция, хуки, перенос компонентов, каталог строк

#### T1 — Server domain: правила запроса, статусы и итоги, группы находок, медианы
- Action: создать чистые модули в `server/src/modules/reviews/domain/` (новая папка, кольцо domain по
  `^src/modules/[^/]+/domain(\.ts$|/)`). Импортировать можно только `zod` и типы `@devdigest/shared` через
  `import type`. Нельзя: I/O, часы, случайные числа, `ports.ts`.
  1. `run-request.ts`:
     - `MAX_AGENTS_PER_RUN = 8`, `MAX_PARALLEL_AGENTS = 4`.
     - `classifyRunRequest(body: RunRequest)` → `{ kind: 'single'; agentId } | { kind: 'list'; agentIds; retryOf: string | null } | { kind: 'all' } | { kind: 'invalid'; reason: 'none_or_many' | 'retry_without_list' }`.
     - Поле считается заданным, если `agentId !== undefined`, `agentIds !== undefined` или `all === true`.
       `all: false` = не задано (AC-7).
     - `retryOf` при `agentId`, при `all` или без всего → `retry_without_list` (AC-12).
     - `needsMultiAgentRun(count, retryOf)` = `count >= 2 || retryOf !== null` (AC-2, AC-4, AC-14).
     - `exceedsAgentCap(count)` = `count > 8` (AC-9).
  2. `multi-agent-status.ts`:
     - `columnStatus(dbStatus: string | null, queued: boolean): MultiAgentColumnStatus`. `running` + `queued`
       → `queued` (AC-31). Неизвестное значение → `throw new Error(…)`, `parse` не используется
       (`server/INSIGHTS.md`, 2026-11-25).
     - `multiAgentRunStatus(statuses)` по AC-33. Пустой список и "все cancelled" → `failed`.
     - `wallClockMs(ranAt: Date, completedAt: Date | null)` → целое число или `null` (AC-34).
     - `totalTokens(cols)` (null считается 0, AC-35).
     - `totalCostUsd(cols)`: только `done`, только не-null, если ничего нет → `null` (AC-36).
  3. `finding-groups.ts`:
     - `titleWords(title)`: lower-case куски `/[\p{L}\p{N}]+/gu` длиной ≥3, в Set (AC-116).
     - `findingsMatch(a, b)` по AC-116 и D14(c).
     - `buildFindingGroups(columns: { run_id; agent_id; agent_name; status: MultiAgentColumnStatus; findings: FindingRecord[] }[]): FindingGroup[]`:
       - порядок построения по AC-117: severity CRITICAL > WARNING > SUGGESTION, file, start_line, индекс
         колонки, затем исходный индекс в колонке;
       - находка присоединяется к первой группе, у которой с ней совпадает ПЕРВАЯ находка и в которой ещё
         нет находки того же `run_id`, иначе открывает новую группу;
       - поля группы: `id` = id первой находки; `file`; `start_line` = min, `end_line` = max (AC-120); `title`
         первой находки; `max_severity`; `flagged_count`;
       - `findings` идут без изменений, с атрибуцией (AC-118);
       - `takes` по одной на колонку в порядке колонок (AC-121…AC-123): `flagged` (`finding_id`, `severity`),
         `did_not_flag` (колонка `done` без находки в группе), `no_result` (queued, running, failed,
         cancelled); `run_status` = статус колонки;
       - `is_conflict`: есть `did_not_flag` или больше одной severity (AC-124);
       - итоговая сортировка по AC-125: `max_severity` по убыванию, `flagged_count` по убыванию, file,
         start_line, затем порядок построения;
       - строки сравниваются через `<`/`>`, без `localeCompare`;
       - `accepted_at` и `dismissed_at` не используются (AC-131).
  4. `run-estimates.ts`:
     - `median(values)` по D14(d).
     - `estimateFromRuns(agentId, model, runs: { duration_ms: number | null; cost_usd: number | null }[]): AgentRunEstimate`.
       На вход уже приходят ≤10 последних done/local прогонов на текущей модели. `sample_size = runs.length`
       (AC-49); `median_duration_ms` округлённо (AC-47); `median_cost_usd` по не-null значениям (AC-48). Если
       выборка пустая, обе медианы `null`.
- Satisfies: AC-7, AC-9, AC-12, AC-31, AC-33, AC-34, AC-35, AC-36, AC-47, AC-48, AC-49, AC-116, AC-117,
  AC-118, AC-119, AC-120, AC-121, AC-122, AC-123, AC-124, AC-125, AC-131. Enables: AC-2, AC-4, AC-14 (T6),
  AC-29, AC-30 (T11). · Decisions: D4, D14, D15
- Module: server
- Type: core
- Skills to use: onion-architecture, typescript-expert, zod, security
- Owned paths:
  - `server/src/modules/reviews/domain/**`;
  - `server/test/reviews-domain-run-request.test.ts`;
  - `server/test/reviews-domain-multi-agent-status.test.ts`;
  - `server/test/reviews-domain-finding-groups.test.ts`;
  - `server/test/reviews-domain-run-estimates.test.ts`.
- Depends-on: —
- Known gotchas:
  - `domain.ts`/`domain/` не может импортировать `ports.ts` даже ради типов (`server/INSIGHTS.md`, 2026-12-03).
  - Включён `noUncheckedIndexedAccess`; ESM-импорты со суффиксом `.js`.
  - Время приходит значениями `Date`. Внутри не создавать `new Date()` и не вызывать `Date.now()`, иначе
    сработает conventions check `core-no-ambient-io`.
- Acceptance:
  - `cd server && pnpm exec vitest run reviews-domain` проходит. В свежем worktree, если там
    `ERR_PNPM_IGNORED_BUILDS`: `node node_modules/vitest/vitest.mjs run reviews-domain` (`server/INSIGHTS.md`,
    2026-11-29). Каждое имя теста начинается с `SPEC-06 AC-n`. Что доказывается:
    - AC-7, AC-12: все сочетания — пусто; два поля; три поля; `all:false`; `retryOf` с `agentId`, с `all` и
      один;
    - AC-9: 8 — можно, 9 — нельзя;
    - AC-31, AC-33: смеси статусов, в том числе пусто, все cancelled, done+cancelled → `partial`;
    - AC-34, AC-35, AC-36: стоимость failed-прогона не учитывается, все `null` → `null`;
    - AC-47…AC-49: выборки 0, 1, чётная, нечётная, null-стоимости;
    - AC-116: каждое условие отдельно, зазор 3 против 4, граница половины слов, слова короче 3 символов;
    - AC-117: вторая находка того же агента открывает свою группу; присоединение только через первую
      находку;
    - AC-118: на входе и на выходе одинаковое число находок, объекты deep-equal;
    - AC-119: два вызова на одном входе дают одинаковый результат; перестановка находок внутри колонки не
      меняет группы и их порядок;
    - AC-120…AC-125;
    - AC-131: перевёрнутые `accepted_at`/`dismissed_at` дают те же группы.
  - `cd server && pnpm typecheck` проходит.
  - `bash .claude/skills/onion-architecture/scripts/check-boundaries.sh` из корня репо: новых нарушений нет.

#### T2 — Server: атрибуция находок на чтениях и `multi_agent_run_id` в списке прогонов
- Action:
  1. `server/src/modules/reviews/helpers.ts`:
     - `ReviewDtoFinding` получает 5 полей `FindingAttribution` (тип `import type { FindingAttribution }`);
     - чистая `attributionFor(review, run | undefined, agentName | undefined)` по D14(f);
     - `findingRowToDto` и `reviewToDto` принимают необязательную атрибуцию и проставляют её каждой
       находке. Без атрибуции все 5 полей `null` (AC-43, AC-44).
  2. `server/src/modules/reviews/repository/run.repo.ts`:
     - `attributionByRunIds(db, workspaceId, runIds)` → `Map<runId, { agent_id; agent_name; run_id; multi_agent_run_id; source }>`
       (left join `agents`, фильтр по `workspace_id`);
     - `listRunsForPull` возвращает `multi_agent_run_id` (AC-52);
     - `getRunDetailBase` возвращает `multi_agent_run_id`.
  3. `server/src/modules/reviews/repository.ts` (фасад): открыть `attributionByRunIds`; `getRunDetail` передаёт
     атрибуцию, чтобы находки `GET /runs/:id` её несли (AC-42).
  4. `server/src/modules/reviews/service.ts` `reviewsForPull`: имена агентов брать одним вызовом
     `attributionByRunIds` вместо запроса на каждый review (`agent_name` у review остаётся как сейчас) и
     передавать атрибуцию в `reviewToDto` (AC-42).
  5. Не добавлять response-схемы к существующим маршрутам. Сериализатор молча выкидывает поля, которых нет
     в схеме (`server/INSIGHTS.md`, 2026-11-25).
- Satisfies: AC-42 (для `GET /pulls/:id/reviews` и `GET /runs/:id`), AC-43, AC-44, AC-45, AC-52. Enables:
  AC-42 для `GET /multi-agent-runs/:id` (T11), AC-129 (T7). · Decisions: D14(f), D18
- Module: server
- Type: backend
- Skills to use: onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod, typescript-expert, security
- Owned paths:
  - `server/src/modules/reviews/helpers.ts`;
  - `server/src/modules/reviews/repository.ts`;
  - `server/src/modules/reviews/repository/run.repo.ts`;
  - `server/src/modules/reviews/repository/review.repo.ts`;
  - `server/src/modules/reviews/service.ts`;
  - `server/test/reviews-attribution.test.ts`, `server/test/reviews-attribution.it.test.ts` (новые);
  - существующие фикстуры в `server/test/**`, которые ломаются из-за нового DTO, и только они.
- Depends-on: —
- Known gotchas:
  - `service.ts` и `routes.ts` с CRLF/смешанными концами строк: править Edit-инструментом и проверить
    `git diff --stat` (`server/INSIGHTS.md`, 2026-12-02).
  - Фасад повторяет inline-типы `run.repo.ts`, синхронизировать оба места (2026-11-21).
  - `server/test/**` не входит в typecheck: прогрепать фикстуры `reviewToDto`/`findingRowToDto`/`RunSummary`
    (2026-12-08).
  - Smart Diff читает `reviewsForPull` через `pickLatestReviewPerAgent`, его поведение не должно измениться.
  - MCP проверяет `Assert<Fits<FindingRecord, FindingView>>` (`mcp/src/infrastructure/api-views.ts:226`).
- Acceptance:
  - `cd server && pnpm exec vitest run reviews-attribution` проходит. Каждое имя теста начинается с
    `SPEC-06 AC-n`:
    - unit: AC-43, AC-44, AC-45 (`FindingRecord.safeParse` старой находки без 5 полей успешен);
    - `.it` (вставка строк напрямую, без запуска ревью):
      - AC-42 на `GET /pulls/:id/reviews` и `GET /runs/:id`. Набор: строка `multi_agent_runs` с local-прогоном,
        review без run, прогон удалённого агента;
      - AC-52: `GET /pulls/:id/runs` отдаёт id и `null`.
    - Без Docker `.it` пропускается, это нужно указать в отчёте.
  - `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` проходит;
    `pnpm exec vitest run reviews.it runs-detail.it` проходит.
  - `cd mcp && npm run typecheck && npm test` проходит.
  - check-boundaries: новых нарушений нет.

#### T3 — Client data layer: старт и retry, мульти-прогон, оценки, Cancel all
- Action:
  1. `client/src/lib/hooks/reviews.ts`:
     - `RunReviewInput` = `{ prId; agentId?; agentIds?: string[]; all?: boolean; retryOf?: string }`. В тело идут
       только заданные поля, ответ типизирован `ReviewRunResponse`.
     - `onSuccess` инвалидирует `["reviews", prId]`, `["pr-runs", prId]` и `["pr-active-runs", prId]`.
     - `useFindingAction` дополнительно инвалидирует `["multi-agent-run"]`, все id (AC-111).
  2. `client/src/lib/hooks/multi-agent.ts` (новый):
     - `multiAgentKeys = { all: ["multi-agent-run"], run: (id) => ["multi-agent-run", id], estimates: ["agent-run-estimates"] }`.
     - `useMultiAgentRun(runId)`:
       - GET `/multi-agent-runs/:id`;
       - `refetchInterval: (q) => q.state.data?.status === "running" ? MULTI_AGENT_POLL_MS : false`,
         `MULTI_AGENT_POLL_MS = 2000` (AC-93, D11);
       - на 404 не ретраит.
     - `useRunEstimates()`: GET `/agents/run-estimates` → `AgentRunEstimate[]`.
     - `useCancelMultiAgentRun()`: POST `/multi-agent-runs/:id/cancel` → `MultiAgentCancelResult`, инвалидирует
       `multiAgentKeys.run(id)`.
  3. `client/src/lib/hooks/index.ts`: экспорт нового файла (SPEC-07 этот barrel не трогает).
- Satisfies: AC-93, AC-111. Enables: AC-60, AC-63, AC-64, AC-76, AC-83, AC-84, AC-88, AC-135, AC-138. ·
  Decisions: D11, D16
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - `client/src/lib/hooks/reviews.ts`;
  - `client/src/lib/hooks/multi-agent.ts`;
  - `client/src/lib/hooks/multi-agent.test.ts`;
  - `client/src/lib/hooks/index.ts`.
- Depends-on: —
- Known gotchas:
  - Из `@devdigest/shared` импортировать только типы (`import type`), значения ломают `next dev`
    (`client/INSIGHTS.md`, 2026-11-22).
  - `refetchInterval` с фейковыми таймерами: `vi.useFakeTimers({ shouldAdvanceTime: true })` +
    `advanceTimersByTimeAsync` (2026-12-05).
  - В `lib/hooks` бывают CRLF-файлы, после правок проверить `git diff --stat` (2026-12-05).
  - Существующие вызовы `useRunReview` должны компилироваться.
- Acceptance:
  - `cd client && pnpm exec vitest run multi-agent` проходит. Тесты:
    - `SPEC-06 AC-93`: опрос каждые ≤3 с, пока `running`; остановка на `done`, `partial` и `failed`;
    - 404 не ретраится;
    - путь оценок;
    - cancel инвалидирует свой ключ;
    - `useRunReview` шлёт `{ agentIds, retryOf }` и возвращает `multi_agent_run_id`;
    - `SPEC-06 AC-111`: `useFindingAction` инвалидирует `["multi-agent-run", …]`.
  - `cd client && pnpm typecheck && pnpm test` проходит.

#### T4 — Client: перенос FindingCard и RunTraceDrawer, недоступный Learn, возврат фокуса
- Action:
  1. Перенести через `git mv`:
     - `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/**` (с `_components/EvalCaseAction`)
       → `client/src/components/finding-card/`;
     - `…/_components/RunTraceDrawer/**` → `client/src/components/run-trace-drawer/`.

     Имена файлов не менять, barrel `index.ts` с именованными экспортами. Обновить импорты в
     `pulls/[number]/page.tsx`, `_components/FindingsPanel/FindingsPanel.tsx`, `_components/DiffTab/DiffTab.tsx`
     и пути во всех `vi.mock`.
  2. `FindingCard`, новый необязательный проп `learn?: "unavailable"`:
     - кнопка "Learn" с `aria-disabled="true"`;
     - видимая подсказка "Memory is not available yet", привязана через `aria-describedby`;
     - клик ничего не делает и запросов не шлёт (AC-110, AC-112);
     - без пропа карточка такая же, как сейчас: страница PR не меняется.
  3. `RunTraceDrawer` передаёт `trapFocus` в kit `Drawer` (AC-143: фокус возвращается на кнопку, которая его
     открыла, Escape закрывает). Проверить, что вложенный `Modal` у `PromptBlock` по-прежнему работает (стек
     ловушек фокуса).
  4. `client/messages/en/prReview.json`: ключ `finding.learnUnavailable` = "Memory is not available yet".
  5. Showcase:
     - новый `client/src/components/showcase/RunsShowcase.tsx` со своими провайдерами: `NextIntlClientProvider`
       с `prReview` + `eval` + `runs`, засеянный `QueryClient`, заглушка `AppRouterContext`
       (`client/INSIGHTS.md`, 2026-12-05);
     - в нём `FindingCard`: обычная, решённая, с `learn="unavailable"`;
     - одна строка `<RunsShowcase />` в `Showcase.tsx`.

     Drawer — это портальный оверлей, его в галерею не монтировать (см. Risks).
- Satisfies: AC-106 (drawer: Live log при `running`, иначе trace), AC-110, AC-112, AC-113 (карточка передаёт
  `agentId` в `EvalCaseAction`, по SPEC-05 AC-1…AC-3), AC-143, AC-147. · Decisions: D7
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - старые папки `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/**` и
    `…/RunTraceDrawer/**` (удаляются);
  - `client/src/components/finding-card/**`, `client/src/components/run-trace-drawer/**`;
  - `client/src/app/repos/[repoId]/pulls/[number]/page.tsx` (только импорты);
  - `…/pulls/[number]/_components/FindingsPanel/**`, `…/pulls/[number]/_components/DiffTab/**`;
  - `client/src/components/showcase/Showcase.tsx` (одна строка), `client/src/components/showcase/RunsShowcase.tsx`;
  - `client/messages/en/prReview.json`.
- Depends-on: —
- Known gotchas:
  - После переноса обновить пути в `vi.mock` (frontend-ui-architecture §7).
  - Тесты `FindingCard` и `DiffTab` требуют `QueryClientProvider`, сообщения `eval` и мок `next/navigation`
    (`client/INSIGHTS.md`, 2026-12-12).
  - Оверлеи остаются порталами (2026-12-13).
  - Заблокированное действие: `aria-disabled` + `aria-describedby`. Проверять
    `toHaveAttribute("aria-disabled","true")` и `toHaveAccessibleDescription`, а не `toBeDisabled()` (2026-12-12).
  - У drawer нельзя добавлять `onKeyDown` на панель (2026-12-12).
  - vitest фильтровать по имени файла, путь со скобками ничего не найдёт (2026-12-05).
  - smoke-тест монтирует Gallery без провайдеров.
- Acceptance:
  - `cd client && pnpm exec vitest run FindingCard RunTraceDrawer EvalCaseAction FindingsPanel DiffTab smoke`
    проходит. Новые тесты:
    - `SPEC-06 AC-110, AC-112`: Learn с `aria-disabled`, видимая подсказка является accessible description,
      клик не вызывает `fetch`;
    - `SPEC-06 AC-143`: кнопка открывает drawer; после Close и после Escape фокус возвращается на кнопку;
    - `SPEC-06 AC-106`: `running` → таб Live log, иначе trace.
  - `git grep -n "_components/FindingCard\|_components/RunTraceDrawer" client/src` ничего не находит.
  - `cd client && pnpm typecheck && pnpm test` проходит.

#### T5 — Client foundation: каталог строк, оценки, общие хелперы и компоненты маршрута, тест сайдбара
- Action:
  1. `client/messages/en/runs.json`:
     - Оставить ключи, которые используются: `viewTrace`, `finding`, `trace`, `drawer`, `stats`, `severity`,
       `column`, `conflicts`, `tabs`.
     - Объект `page` никто не использует. Перед удалением проверить: `git grep -n "\"page\.\|t(\"page" client/src`.
       Заменить его каталогом ниже: тексты спеки дословно, счётчики через ICU plural.

     Это минимальный каталог. Задачи W2 используют только его ключи (D9):
     ```json
     {
       "deletedAgent": "Deleted agent",
       "status": { "queued": "Queued", "running": "Running", "done": "Done", "failed": "Failed", "cancelled": "Cancelled" },
       "column": {
         "noFindings": "No findings.",
         "findingsCount": "{count, plural, one {# finding} other {# findings}}",
         "region": "{agent} column",
         "duration": "{seconds}s",
         "score": "Score {score}",
         "location": "{file}:{line}"
       },
       "tabs": { "noSummary": "No summary.", "list": "Agents", "durationCost": "{seconds}s · {cost}" },
       "alsoFlagged": { "label": "Also flagged by", "chip": "Go to the group also flagged by {agent}" },
       "conflicts": {
         "title": "Where agents disagree",
         "onlyConflicts": "Show only conflicts",
         "empty": "No conflicts — the agents agree on every flagged location.",
         "didNotFlag": "did not flag",
         "noResult": "no result",
         "noFindings": "No findings from any agent.",
         "location": "{file}:{start}–{end}",
         "showRationale": "Show rationale",
         "hideRationale": "Hide rationale"
       },
       "configure": {
         "title": "Run a Multi-Agent Review",
         "step1": "Pull request",
         "step2": "Agents to run",
         "prLabel": "Pull request",
         "prPlaceholder": "Select a pull request…",
         "prItem": "#{number} · {title}",
         "prNotInRepo": "PR #{number} is not in this repository",
         "pickPrFirst": "Pick a pull request first",
         "selectAll": "Select all",
         "clearAll": "Clear all",
         "estimate": "{seconds}s · {cost}",
         "noEstimate": "no estimate yet",
         "total": "≈ {seconds}s · {cost} · up to 4 in parallel",
         "totalWithout": "+ {count} without estimate",
         "runNone": "Select agents",
         "runOne": "Run 1 agent",
         "runMany": "Run multi-agent review ({count})",
         "running": "Running…",
         "maxHint": "At most 8 agents per run",
         "noAgents": {
           "title": "Enable agents to run reviews",
           "body": "Multi-agent review runs a PR through the agents you pick, up to 4 in parallel. You have no agents enabled yet.",
           "cta": "Go to Agents"
         },
         "noPulls": "No pull requests in this repository",
         "openPulls": "Open Pull Requests",
         "loadError": "Could not load pull requests or agents.",
         "retry": "Retry"
       },
       "results": {
         "title": "Multi-Agent Review",
         "configureRun": "Configure run",
         "subtitle": "{count, plural, one {# selected agent} other {# selected agents}} · up to 4 in parallel",
         "view": { "label": "View", "columns": "Columns", "tabs": "Tabs" },
         "meta": {
           "agents": "{count, plural, one {# agent} other {# agents}}",
           "wallClock": "{seconds}s",
           "running": "running",
           "tokens": "{tokens} tokens"
         },
         "loading": "Loading multi-agent run…",
         "notFound": "Multi-agent run not found",
         "toConfigure": "Configure a run",
         "loadError": "Could not load the multi-agent run.",
         "retry": "Retry",
         "noRunsLeft": "This multi-agent run has no agent runs left",
         "retryFailed": "Retry failed agents ({count})",
         "retryOf": "Retry of",
         "retryOfLink": "the original run",
         "cancelAll": "Cancel all",
         "cancelled": "{count, plural, one {Cancelled # agent run} other {Cancelled # agent runs}}",
         "announce": "{agent}: {status}",
         "announceDone": "{agent}: {status}, {count, plural, one {# finding} other {# findings}}"
       }
     }
     ```
  2. `client/src/lib/run-estimates.ts` (+ `run-estimates.test.ts`). Общий для дропдауна PR и Configure:
     - константы `MAX_AGENTS_PER_RUN = 8`, `MAX_PARALLEL_AGENTS = 4`;
     - `formatSeconds(ms)` → строка с одним знаком после запятой (`"6.2"`);
     - `totalEstimate(selected: (AgentRunEstimate | undefined)[])` → `{ seconds: number | null; costUsd: number | null; withoutEstimate: number }`
       по AC-81, AC-82 и D14(a), (b). Стоимость форматирует `formatUsd` из `@devdigest/ui`.
  3. `client/src/app/repos/[repoId]/multi-agent/_lib/`, каждый файл с тестом:
     - `agent-palette.ts`: `agentColor(index)` по D8, 8 записей, AC-146;
     - `status.ts`: статус колонки → имя иконки (`Clock`, `RefreshCw` с `ddspin`, `CheckCircle`, `XCircle`,
       `Slash`) + ключ `runs.status.*`, AC-99, AC-141;
     - `finding-order.ts`: компаратор по AC-102;
     - `groups.ts`: `groupByFindingId(groups)`, `otherAgentsInGroup(group, runId)` для AC-132;
     - `format.ts`: wall-clock "N.N" и число токенов.
  4. Общие компоненты маршрута, используются и в Configure, и в результатах:
     - `client/src/app/repos/[repoId]/multi-agent/_components/AgentMarker/`: цветная метка (`aria-hidden`) +
       имя агента текстом, никогда не один цвет (AC-146, AC-141);
     - `…/_components/RunStatusLabel/`: иконка + текст статуса (AC-99, AC-141).
  5. Тесты:
     - `client/src/test/multi-agent-messages.test.ts` (`createTranslator`, как `eval-messages.test.ts`): все ключи
       каталога есть, plural "1 finding"/"3 findings", тексты спеки дословно (AC-147);
     - `client/src/test/multi-agent-nav.test.tsx`:
       - AC-53: в `NAV` группа `GLOBAL` идёт после `SKILLS LAB`, в ней `multi-agent`, иконка `Users`, подпись
         `shell.json` "Multi-Agent Review", `resolveHref` → `/repos/r1/multi-agent`;
       - AC-54: `activeKeyFor` для `/repos/r1/multi-agent` и `/repos/r1/multi-agent/<id>` возвращает
         `multi-agent`;
       - если реально, отрендерить `NavItem` и проверить активное состояние.
       - Замороженные файлы тест только читает.
- Satisfies: AC-53, AC-54, AC-60 (формат), AC-76 (формат), AC-81, AC-82 (расчёт), AC-99, AC-102 (порядок), AC-141,
  AC-146, AC-147. · Decisions: D8, D9, D14(a), (b), (e)
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - `client/messages/en/runs.json`;
  - `client/src/lib/run-estimates.ts`, `client/src/lib/run-estimates.test.ts`;
  - `client/src/app/repos/[repoId]/multi-agent/_lib/**`;
  - `client/src/app/repos/[repoId]/multi-agent/_components/AgentMarker/**`;
  - `client/src/app/repos/[repoId]/multi-agent/_components/RunStatusLabel/**`;
  - `client/src/test/multi-agent-messages.test.ts`, `client/src/test/multi-agent-nav.test.tsx`.
- Depends-on: —
- Known gotchas:
  - Никаких hex-цветов, только CSS-переменные (`client/CLAUDE.md`).
  - Иконок `RotateCcw`, `Loader` и `ChevronUp` нет. Спиннер делается так: `Icon.RefreshCw` +
    `animation: "ddspin 1s linear infinite"`.
  - Счётчики только через ICU plural (`client/INSIGHTS.md`, 2026-11-29).
  - `nav.ts`, `shell.json` и `app-shell` не принадлежат A, тест их только читает.
  - Проверить, с какими концами строк записан `runs.json`, и сохранить их.
- Acceptance:
  - `cd client && pnpm exec vitest run run-estimates multi-agent-messages multi-agent-nav agent-palette finding-order groups`
    проходит. Тесты называются `SPEC-06 AC-53`, `AC-54`, `AC-81`, `AC-82`, `AC-102`, `AC-141`, `AC-146`, `AC-147`.
    `AC-81` и `AC-82` проверяются для 1, 4, 5 и 8 агентов, без оценок и с null-стоимостью.
  - `node -e "JSON.parse(require('fs').readFileSync('client/messages/en/runs.json','utf8'))"` проходит.
  - `cd client && pnpm typecheck && pnpm test` проходит.

### Phase 2 (W2) — старт и исполнение на сервере, страница PR, Configure, виды результатов

#### T6 — Server: старт мульти-прогона и его исполнение
- Action:
  1. Порты в `server/src/modules/reviews/ports.ts`:
     - `ReviewStartStore`: `createMultiAgentRun({ workspaceId, prId, retryOfId }): Promise<string>`,
       `createAgentRun({ …, batchId, multiAgentRunId }): Promise<string>`;
     - `ReviewStartUnitOfWork { run<T>(work: (s: ReviewStartStore) => Promise<T>): Promise<T> }`;
     - `RunSignals` (`publish`, `cancel`, `complete`, `isCancelled`): `RunBus` подходит структурно, ядро не
       импортирует `platform/sse.ts`;
     - `RunStatusStore`: `cancelRunIfRunning`, `multiAgentRunIdOf`, `completeMultiAgentRunIfDone`.
  2. Infrastructure:
     - `repository/start.repo.ts`:
       - `createMultiAgentRun`;
       - `createAgentRun` с `ranAt: sql\`clock_timestamp()\`` (D6) и `multiAgentRunId`;
       - `findMultiAgentRunRef(workspaceId, id)` → `{ id, prId } | undefined`;
       - `multiAgentRunIdOf(runId)`;
       - `completeMultiAgentRunIfDone(id)`: `UPDATE multi_agent_runs SET completed_at = now() WHERE id = $1 AND completed_at IS NULL AND NOT EXISTS (SELECT 1 FROM agent_runs WHERE multi_agent_run_id = $1 AND status = 'running')`.
     - `repository/unit-of-work.ts`: `DrizzleReviewStartUnitOfWork` (`db.transaction((tx) => work(store(tx)))`).
     - `repository/run.repo.ts`:
       - `completeAgentRun` пишет с условием `WHERE id = $1 AND status = 'running'` и возвращает `boolean` (D5);
       - `reapStaleRunningRuns` ставит `error = 'Interrupted: the API restarted before this run finished'` (AC-28),
         `completed_at` не трогает.
     - Фасад `repository.ts` открывает новые методы.
  3. Application:
     - `application/run-queue.ts`:
       - класс `ReviewRunQueue`, один на процесс: `enqueue(runIds)`, `start(runId)`, `isQueued(runId)`,
         `markCancelled(runId)`, `isCancelled(runId)`, `settle(runId)`;
       - чистый `runWithLimit(items, limit, worker)`: FIFO, ограничивает число одновременных задач (AC-18, AC-19).
     - `application/run-control.ts`: `ReviewRunControl` с узкими зависимостями `{ bus: RunSignals; queue; store: RunStatusStore }`.
       Метод `cancel(runId): Promise<boolean>`:
       1. `publish('info', 'Cancellation requested — stopping…')`;
       2. `queue.markCancelled`;
       3. `bus.cancel`;
       4. `store.cancelRunIfRunning`;
       5. `completeMultiAgentRunIfDone` для мульти-прогона этого run;
       6. `bus.complete`.

       Возвращает `true`, если прогон был в очереди или выполнялся (D5).
  4. `server/src/platform/container.ts`, только новые getters: `reviewRunQueue` (singleton), `reviewStartUow`,
     `reviewRunControl`.
  5. `service.ts`:
     - конструктор берёт `container.reviewRepo` (D17);
     - новый `startReview(workspaceId, prId, body: RunRequest, logger)` → `ReviewRunResponse`, порядок по D12:
       1. `classifyRunRequest` → 400 `invalid_run_request` (AC-7, AC-12);
       2. PR → 404 (AC-11);
       3. `retryOf` должен быть в том же workspace и на том же PR, иначе 404 (AC-13);
       4. агенты:
          - `agentIds`: `agentsRepo.getById` по списку в его порядке; хоть одного нет → 404 (AC-10); выключенный
            агент разрешён (AC-15);
          - `all`: `listEnabled`; больше 8 → `new AppError('too_many_agents', 'At most 8 agents per run', 422)`
            (AC-9, D13);
       5. `uow.run`: если `needsMultiAgentRun` → `createMultiAgentRun` (AC-2, AC-14); потом `createAgentRun` на
          каждую цель по порядку с общими `batchId` и `multiAgentRunId` (AC-1, AC-3, AC-5, AC-6);
       6. запустить исполнитель без await;
       7. вернуть `{ pr_id, runs, multi_agent_run_id, reviews: [] }` (AC-4, AC-16).
     - `cancelRun` делегирует в `container.reviewRunControl.cancel`.
     - Существующий `randomUUID()` для `batchId` переиспользовать, новых не добавлять (D15).
  6. `routes.ts`, `POST /pulls/:id/review`:
     - вызывает `service.startReview`;
     - тело разбирается `RunRequest.parse(req.body ?? {})`. Либо `schema.body: RunRequest.nullish()`
       (`server/INSIGHTS.md`, 2026-12-12). Ошибка Zod → 422 (AC-8);
     - добавить `response: { 200: ReviewRunResponse }`;
     - `config.rateLimit` 10 в минуту не менять (AC-17).
  7. `run-executor.ts`. `executeRuns(workspaceId, pull, repo, jobs, logger, opts?: { multiAgentRunId?: string | null })`:
     - последний параметр необязательный, чтобы `server/test/reviews-project-context.test.ts:94` и
       `project-context-grouping-parity.test.ts:191` не сломались;
     - diff и intent один раз на запрос, как сейчас (AC-20);
     - все `jobs` → `queue.enqueue`, затем `runWithLimit(jobs, MAX_PARALLEL_AGENTS)` в порядке запроса;
     - перед стартом задачи: если `queue.isCancelled(runId)`, провайдер не резолвится и модель не вызывается
       (AC-23). Trace сохраняется из буфера со строкой "Cancelled before start", статус остаётся `cancelled`;
     - `checkCancelled` смотрит и `RunBus`, и очередь. После `reviewPullRequest` отмена проверяется ещё раз до
       `insertReview` (D5);
     - изоляция ошибок по агентам (AC-21, AC-22) сохраняется;
     - `failAll` (AC-24) пишет тот же текст для всех;
     - после каждой финальной записи и после `failAll` → `completeMultiAgentRunIfDone(multiAgentRunId)` (AC-27);
     - работа агента пишется только в `parentLog.forRun(runId)` (AC-26). Строки reviewer-core
       `grounding dropped "<title>": <reason>` и stats (tokens, cost, grounding) остаются в trace (AC-25);
     - новых `Date.now()` нет (D15).
- Satisfies: AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15,
  AC-16, AC-17, AC-18, AC-19, AC-20, AC-21, AC-22, AC-23, AC-24, AC-25, AC-26, AC-27, AC-28, AC-32. Enables:
  AC-31 (очередь), AC-50, AC-51 (`ReviewRunControl`) в T11. · Decisions: D5, D6, D12, D13, D15, D16, D17, D18
- Module: server
- Type: backend
- Skills to use: onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod, typescript-expert, security
- Owned paths:
  - `server/src/modules/reviews/{service,routes,run-executor,ports,repository}.ts`;
  - `server/src/modules/reviews/repository/{run.repo,start.repo,unit-of-work}.ts`;
  - `server/src/modules/reviews/application/{run-queue,run-control}.ts`;
  - `server/src/platform/container.ts` (только новые getters);
  - новые тесты: `server/test/reviews-multi-agent-executor.test.ts`, `server/test/reviews-run-control.test.ts`,
    `server/test/reviews-review-route.test.ts`, `server/test/reviews-multi-agent-start.it.test.ts`;
  - существующие `server/test/reviews-project-context.test.ts` и `server/test/project-context-grouping-parity.test.ts`,
    только если они перестанут компилироваться.
- Depends-on: T1 (`domain/run-request.ts`), T2 (до T6 владеет `service.ts`, `repository.ts`, `run.repo.ts`)
- Known gotchas:
  - Hermetic-тест исполнителя строить по образцу `server/test/reviews-project-context.test.ts`
    (`server/INSIGHTS.md`, 2026-12-05). `MockLLMProvider` проверяет фикстуру против `Review`, verdict в
    нижнем регистре.
  - Прогон с середины (отмена, очередь) ловить через "ворота" считающего фейка LLM и его `reached(n)`, а не
    короткими таймаутами (2026-12-12).
  - В `.it` с ревью нужен `offlineOverrides` (2026-12-12), а также `waitForPrRuns`.
  - Реальный 429 (AC-17) делается на голом `Fastify()` с `@fastify/rate-limit { global: false }`, зарегистрированным
    до `routes`, и `setErrorHandler` как в `app.ts` (2026-12-08, 2026-12-12). `buildApp` в тестах этот плагин
    не регистрирует.
  - Trace сохраняется ДО финального статуса на всех путях (2026-11-27).
  - `withTimeout` ничего не отменяет (2026-11-21).
  - CRLF в `service.ts` и `routes.ts` (2026-12-02).
  - `ReviewService` строят и `app.ts:103` (reaper), и `routes.ts`, поэтому общее состояние живёт только в
    getters контейнера (так уже сделано в eval, 2026-12-12).
  - SPEC-07 тоже добавляет getter в `container.ts`: дописывать в конец, ничего не переставлять.
  - Дерево зависимостей onion: `application/*` не импортирует `repository`, `db`, `drizzle-orm`, `platform/sse.ts`.
- Acceptance:
  - Hermetic: `cd server && pnpm exec vitest run reviews-multi-agent-executor reviews-run-control reviews-review-route`
    проходит. Тесты `SPEC-06 AC-n`:
    - AC-18, AC-19: 6 агентов с "воротами" — одновременно не больше 4, порядок старта = порядок запроса;
    - AC-20: `loadDiff` и `intentForReview` вызваны по разу на 3 агента;
    - AC-21: у одного агента `container.llm` бросает "missing key", у другого 429; остальные `done`;
    - AC-22: отмена работающего — остальные `done`, отменённый остаётся `cancelled`;
    - AC-23: отмена ожидающего — 0 вызовов модели для него;
    - AC-24: diff падает — все `failed` с одним текстом;
    - AC-25: в trace агента A есть stats и строка `grounding dropped`;
    - AC-26: в trace A нет `Starting review with agent "B"`;
    - AC-27: `completeMultiAgentRunIfDone` вызван после последней финальной записи;
    - AC-17: запросы 1–10 проходят мимо лимита, 11-й получает 429.
  - `.it`: `cd server && pnpm exec vitest run reviews-multi-agent-start` проходит (без Docker пропускается, это
    нужно указать). Покрывает:
    - AC-1: строки и ответ в порядке списка из 3 агентов, `ran_at` строго растёт;
    - AC-2, AC-3, AC-4, AC-5;
    - AC-6: `DrizzleReviewStartUnitOfWork.run` с бросающей работой после вставок → 0 строк;
    - AC-7, AC-8, AC-9 (9 включённых агентов), AC-10, AC-11, AC-12, AC-13 (чужой workspace и другой PR),
      AC-14, AC-15, AC-16 — каждый с проверкой "ни одной строки" для отказов;
    - AC-27: `completed_at` ≥ `ran_at` после всех финальных статусов;
    - AC-28: строки `running` + `reapStaleRuns` → `failed`, текст Interrupted, `completed_at IS NULL`;
    - AC-32: пятый из 5 агентов ждёт, `GET /runs/:id` → `running`.
  - `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` проходит;
    `pnpm exec vitest run .it.test` проходит.
  - `cd mcp && npm run typecheck && npm test` проходит (AC-16, MCP пользуется `POST /pulls/:id/review`).
  - check-boundaries: новых нарушений нет, baseline-файлы не изменены (`git diff --stat server/.*known*.json`
    пустой).

#### T7 — Страница PR: пикер агентов в "Run Review" и ссылка "Multi-agent run" в таймлайне
- Action:
  1. Переписать `RunReviewDropdown` как пикер. У kit `Dropdown` пункты без чекбоксов, поэтому поповер свой,
     внутри папки компонента: кнопка-триггер, панель, закрытие по клику снаружи и по Escape, при открытии
     фокус на первый элемент.
     - Заголовок "Pick agents to run" (AC-55).
     - Kit `Checkbox` на каждого ВКЛЮЧЁННОГО агента, `ariaLabel` и подпись = имя агента (AC-55, AC-56, AC-144).
     - Справа оценка "~N.Ns" или "no estimate yet" из `useRunEstimates` + `formatSeconds` (AC-60).
     - При первом открытии за просмотр страницы отмечены все (AC-57). Повторное открытие отметки сохраняет.
     - "Select all" / "Clear" (AC-58, AC-59).
     - Кнопка запуска (AC-61):
       - 0 агентов: "Select an agent", недоступна;
       - 1 агент: "Run <name>";
       - 2–8 агентов: "Run multi-agent review (N)".
     - Больше 8: кнопка недоступна, подсказка "At most 8 agents per run" через `aria-disabled` + `aria-describedby`
       (AC-62, AC-145).
     - Пока запрос висит, кнопка показывает "Running…" и клики игнорируются (AC-67).
     - "Configure run…" → `/repos/:repoId/multi-agent?pr=<number>` (AC-65); "Configure agents…" → `/agents` (AC-66).
     - Нет включённых агентов: один пункт "No enabled agents — open Agents" → `/agents`, кнопки запуска нет (AC-68).
     - Предупреждение merged/closed (AC-69).
     - Старт всегда `useRunReview({ prId, agentIds })` (D16):
       - один агент: таб Agent runs и живой статус. Используются существующие `onRunStart` → `setTab("findings")`
         и инвалидация active runs (AC-63);
       - два и больше: `router.push(/repos/${repoId}/multi-agent/${multi_agent_run_id})` (AC-64);
       - ошибка: глобальный toast с сообщением конверта, страница остаётся (AC-70); `skipToast` не ставить.
     - Удалить захардкоженные строки "No agents yet — create one" и "· disabled".
  2. `PrDetailHeader` и `page.tsx` передают `repoId` и номер PR. Нужно для AC-64 и AC-65.
  3. `RunHistory`: при `r.multi_agent_run_id` показать `next/link` "Multi-agent run" →
     `/repos/:repoId/multi-agent/:id` (AC-129). `repoId` брать из `useParams` или пропом из `FindingsTab`.
  4. `client/messages/en/prReview.json`, ключи:
     - `runReview.pickAgents`, `runReview.selectAll`, `runReview.clear`;
     - `runReview.estimate` = "~{seconds}s", `runReview.noEstimate`;
     - `runReview.runNone` = "Select an agent", `runReview.runOne` = "Run {agent}",
       `runReview.runMany` = "Run multi-agent review ({count})";
     - `runReview.maxHint`, `runReview.configureRun` = "Configure run…";
     - `runReview.noEnabledAgents` = "No enabled agents — open Agents";
     - `timeline.multiAgentRun` = "Multi-agent run".

     Существующие ключи `runReview.*` остаются.
- Satisfies: AC-55, AC-56, AC-57, AC-58, AC-59, AC-60, AC-61, AC-62, AC-63, AC-64, AC-65, AC-66, AC-67, AC-68,
  AC-69, AC-70, AC-129, AC-144, AC-145, AC-147. · Decisions: D9, D16
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - `client/src/app/repos/[repoId]/pulls/[number]/_components/RunReviewDropdown/**`;
  - `…/pulls/[number]/_components/RunHistory/**`;
  - `…/pulls/[number]/_components/PrDetailHeader/**`;
  - `…/pulls/[number]/_components/FindingsTab/**` (только проброс `repoId`, если он нужен);
  - `client/src/app/repos/[repoId]/pulls/[number]/page.tsx`;
  - `client/messages/en/prReview.json`.
- Depends-on: T3 (хуки), T4 (до этого владеет `page.tsx` и `prReview.json`), T5 (`run-estimates.ts`)
- Known gotchas:
  - В тестах лучше держать хуки настоящими и мокать только `fetch` (`client/INSIGHTS.md`, 2026-12-05): мок
    собственных хуков pr-self-review считал major.
  - `aria-disabled`, а не `disabled`, для кнопки с причиной (2026-12-12).
  - Escape в собственном поповере не должен перехватываться, когда открыт drawer (стек ловушек).
  - Вкладка Agent runs имеет ключ `findings` (`page.tsx:66-81`).
- Acceptance:
  - `cd client && pnpm exec vitest run RunReviewDropdown RunHistory` проходит. Тесты `SPEC-06 AC-n` на каждый
    AC из Satisfies:
    - для AC-64: `router.push` с id;
    - для AC-63: `setTab("findings")`;
    - для AC-70: toast с сообщением конверта на 429 и 500, страница остаётся;
    - для AC-145: `toHaveAccessibleDescription("At most 8 agents per run")`.
  - `cd client && pnpm typecheck && pnpm test` проходит.

#### T8 — Страница Configure run `/repos/:repoId/multi-agent`
- Action:
  1. `client/src/app/repos/[repoId]/multi-agent/page.tsx`: тонкий `"use client"`, читает `repoId`, `?pr` и `?agents`,
     рендерит `<ConfigureRun key={repoId} …/>`.
  2. `…/multi-agent/_components/ConfigureRun/**` (с приватными `_components`). Данные: `usePulls`, `useAgents`,
     `useRunEstimates`, `useRunReview`.
     - Заголовок "Run a Multi-Agent Review", шаги "Pull request" и "Agents to run" (AC-71).
     - `SearchableSelect`, `ariaLabel` "Pull request", опции "#<number> · <title>" без `stale` (AC-72).
     - `?pr=`: выбирает PR, даже stale (AC-73). Если PR нет в репо, notice "PR #<n> is not in this repository"
       и ничего не выбрано (AC-74).
     - Без PR: "Pick a pull request first", кнопка недоступна (AC-75).
     - Карточка на каждого включённого агента (AC-76):
       - `Checkbox` с `ariaLabel` = имя (AC-144);
       - `AgentMarker` с цветом по индексу (AC-146);
       - имя, описание;
       - "N.Ns · <cost>" или "no estimate yet".
     - Отметки:
       - выбран PR, а `?agents` нет → все (AC-77);
       - `?agents=` → только перечисленные включённые (AC-78);
       - "Select all" / "Clear all" (AC-79).
     - Кнопка запуска (AC-80):
       - 0 агентов: "Select agents";
       - 1 агент: "Run 1 agent";
       - 2–8 агентов: "Run multi-agent review (N)".
     - Больше 8: `aria-disabled` + `aria-describedby` подсказка (AC-62, AC-145).
     - Пока запрос висит: "Running…", клики игнорируются (AC-67).
     - Итог "≈ Ts · C · up to 4 in parallel" и "+ k without estimate" через `totalEstimate` (AC-81, AC-82).
     - Старт `agentIds` (D16):
       - ≥2 → `/repos/:repoId/multi-agent/:id` (AC-83);
       - 1 → `/repos/:repoId/pulls/:number?tab=findings` (AC-84);
       - ошибка → toast, страница остаётся (AC-70).
     - Пустые и ошибочные состояния:
       - нет включённых агентов → EmptyState "Enable agents to run reviews" / "Go to Agents" (AC-85);
       - нет PR → "No pull requests in this repository" + ссылка на `/repos/:repoId/pulls` (AC-86);
       - ошибка PR или агентов → inline-ошибка + Retry (`refetch`) (AC-87);
       - ошибка оценок → везде "no estimate yet", кнопка работает (AC-88).
     - Заглушка репо `_`: как в `pulls/page.tsx` (`useRepoNotFound`).
- Satisfies: AC-62, AC-67, AC-70, AC-71, AC-72, AC-73, AC-74, AC-75, AC-76, AC-77, AC-78, AC-79, AC-80, AC-81,
  AC-82, AC-83, AC-84, AC-85, AC-86, AC-87, AC-88, AC-144, AC-145, AC-146, AC-147. · Decisions: D9, D10, D14(a), (b), D16
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - `client/src/app/repos/[repoId]/multi-agent/page.tsx`;
  - `client/src/app/repos/[repoId]/multi-agent/_components/ConfigureRun/**`.
- Depends-on: T3, T5
- Known gotchas:
  - Тест страницы по образцу: настоящие хуки + заглушка `fetch` по ключу `METHOD pathname+search`, свой
    `QueryClient` (`client/INSIGHTS.md`, 2026-12-05).
  - В jsdom нет popover API, в kit уже есть защита.
  - Опции `SearchableSelect` — это `<button>`, по ним ходит e2e T13, подписи не менять.
  - `usePulls` опрашивает каждые 60 с.
  - Подпись кнопки — константа каталога, e2e сверяет её дословно.
  - EmptyState CTA всегда с иконкой `Plus`, это допустимо.
- Acceptance:
  - `cd client && pnpm exec vitest run ConfigureRun` проходит. Тесты `SPEC-06 AC-n` на каждый AC из Satisfies,
    в том числе:
    - AC-73: stale PR через `?pr`;
    - AC-74: notice;
    - AC-81: 5 агентов → `ceil(5/4) = 2` раунда;
    - AC-82: k без оценки;
    - AC-88: estimates 500 → кнопка доступна.
  - `cd client && pnpm typecheck && pnpm test` проходит.

#### T9 — Результаты: Columns view, Tabs view, "Also flagged by"
- Action: в `client/src/app/repos/[repoId]/multi-agent/[runId]/_components/`:
  1. `ColumnsView/`, props `{ run: MultiAgentRun; onViewTrace: (runId: string) => void; onShowGroup: (groupId: string) => void }`:
     - колонка на каждый `run.columns` в их порядке (AC-98);
     - шапка: `AgentMarker` по индексу (AC-146), имя или "Deleted agent", `RunStatusLabel` (AC-99, AC-141);
     - у `done` также "{s}s", `formatUsd` и `CircularScore` с числом (AC-100);
     - тело:
       - failed/cancelled → текст ошибки или статус, простым текстом (AC-101);
       - `done` без находок → "No findings." (AC-103);
       - находки по `finding-order`: иконка + текст severity, заголовок, `file:line`, всё простым текстом (AC-102);
       - "Also flagged by" (AC-132);
     - футер: "View trace" + plural-счётчик (AC-104);
     - больше 5 колонок → `overflowX: auto`, `minWidth: 220` (AC-105).
  2. `TabsView/`, те же props:
     - доступный tablist (`role="tablist"`/`tab`/`tabpanel`, `aria-selected`, стрелки), таб на каждую колонку. На
       табе имя + score у `done`, иначе текст статуса (AC-107). Цвет табу даёт `AgentMarker` (AC-146);
     - при открытии выбран первый (AC-108);
     - summary card: `CircularScore`, имя, summary или `tabs.noSummary`, "View trace", "{s}s · cost" (AC-109);
     - ниже `FindingCard` из `@/components/finding-card` в порядке AC-102 (AC-110):
       - `learn="unavailable"` (AC-112);
       - `agentId = finding.agent_id ?? column.agent_id` (AC-113);
       - `onAction` → `useFindingAction().mutate({ findingId, action, prId: run.pr_id })` (AC-111);
       - "Also flagged by" (AC-132);
     - failed/cancelled → статус, ошибка, "View trace" вместо находок (AC-114).
  3. `AlsoFlaggedBy/`, props `{ run; runId; findingId; onShowGroup }`:
     - подпись "Also flagged by" и чип на каждого другого агента группы (`AgentMarker` + имя, `aria-label` из
       `alsoFlagged.chip`);
     - активация → `onShowGroup(group.id)` (AC-132). Фокус и фильтр делают T10 и T12 (AC-133);
     - если других агентов нет, ничего не рендерит.
  - "View trace" — это `<button>`: drawer с `trapFocus` запоминает, кто был в фокусе при открытии (AC-106, AC-143).
- Satisfies: AC-98, AC-99, AC-100, AC-101, AC-102, AC-103, AC-104, AC-105, AC-106 (триггер), AC-107, AC-108,
  AC-109, AC-110, AC-111 (вызов мутации), AC-112, AC-113, AC-114, AC-132, AC-141, AC-146, AC-147. · Decisions: D8, D9
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - `client/src/app/repos/[repoId]/multi-agent/[runId]/_components/ColumnsView/**`;
  - `…/[runId]/_components/TabsView/**`;
  - `…/[runId]/_components/AlsoFlaggedBy/**`.
- Depends-on: T3, T4, T5
- Known gotchas:
  - Severity в тестах искать по тексту DOM ("Critical"), не по CSS uppercase (`client/INSIGHTS.md`, 2026-11-22).
  - У `CircularScore` пороги 75/50 (`CircularScore.tsx:14`). Отличие от дизайна (70) не исправлять.
  - Текст находок (LLM-вывод) в мини-карточках и чипах только простым текстом. Markdown только внутри
    `FindingCard` (раздел Untrusted inputs спеки).
  - Колонка с `overflowX: auto` и sr-only меткой → `position: relative` (2026-12-13).
  - `FindingCard` требует провайдеров `eval` (2026-12-12).
  - Только `import type` из shared.
- Acceptance:
  - `cd client && pnpm exec vitest run ColumnsView TabsView AlsoFlaggedBy` проходит. Тесты `SPEC-06 AC-n` на
    каждый AC из Satisfies, фикстуры `MultiAgentRun`, в том числе:
    - 6 колонок → скролл;
    - удалённый агент;
    - failed-колонка;
    - AC-111: клик Accept шлёт POST `/findings/:id/accept` и инвалидирует ключ.
  - `cd client && pnpm typecheck && pnpm test` проходит.

#### T10 — Результаты: блок "Where agents disagree"
- Action: `client/src/app/repos/[repoId]/multi-agent/[runId]/_components/AgentDisagreements/`, props
  `{ run: MultiAgentRun; onlyConflicts: boolean; onOnlyConflictsChange: (on: boolean) => void; focusRequest: { groupId: string; nonce: number } | null }`:
  - `<section aria-labelledby>` со своим заголовком "Where agents disagree" (AC-115);
  - kit `Toggle` (`role="switch"`, `aria-checked`, `ariaLabel` "Show only conflicts") + видимая подпись
    (AC-126, AC-140);
  - фильтр по `is_conflict` (AC-127);
  - пустые состояния:
    - фильтр включён, конфликтов нет → "No conflicts — the agents agree on every flagged location." (AC-128);
    - во всех колонках 0 находок → "No findings from any agent." (AC-130);
  - карточки групп в порядке ответа API, клиент не пересортировывает (AC-125). У карточки `id="ma-group-<id>"`,
    `tabIndex={-1}`; в заголовке `file:start–end` + title (AC-120). Признак конфликта показывается текстом
    (AC-124, AC-141);
  - ячейки по `takes` в порядке колонок, `AgentMarker` по индексу колонки (AC-146):
    - `flagged` → текст severity + исходный title + rationale; rationale свёрнут, кнопка-раскрытие с
      `aria-expanded` (AC-121);
    - `did_not_flag` → только "did not flag" (AC-122);
    - `no_result` → "no result" + текст статуса (AC-123);
    - весь текст простой;
  - при изменении `focusRequest` → `scrollIntoView` + `focus()` карточки (AC-133). Фильтр выключает родитель (T12).
- Satisfies: AC-115, AC-120, AC-121, AC-122, AC-123, AC-124, AC-125, AC-126, AC-127, AC-128, AC-130, AC-133
  (прокрутка и фокус), AC-140, AC-141, AC-146, AC-147. · Decisions: D9
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths: `client/src/app/repos/[repoId]/multi-agent/[runId]/_components/AgentDisagreements/**`
- Depends-on: T5
- Known gotchas:
  - В jsdom заглушить `Element.prototype.scrollIntoView` (`client/INSIGHTS.md`, 2026-12-05).
  - Регион находят по accessible name, поэтому заголовок — собственный элемент с id (2026-12-05,
    `SectionLabel` id не принимает).
- Acceptance:
  - `cd client && pnpm exec vitest run AgentDisagreements` проходит. Тесты `SPEC-06 AC-n` на каждый AC из
    Satisfies, в том числе:
    - `getByRole("switch", { name: "Show only conflicts" })` с `aria-checked`;
    - фокус на карточке после `focusRequest`.
  - `cd client && pnpm typecheck && pnpm test` проходит.

### Phase 3 (W3) — чтения на сервере, сборка страницы результатов, e2e

#### T11 — Server: `GET /multi-agent-runs/:id`, `GET /pulls/:id/multi-agent-runs`, Cancel all, оценки
- Action:
  1. `server/src/modules/reviews/application/multi-agent-ports.ts`. Порты в словаре ядра, без типов Drizzle:
     - `MultiAgentRunReader`: `getRun(ws, id)`, `listForPull(ws, prId)`, `pullExists(ws, prId)`. Возвращают
       мульти-прогон, PR (id, repo id, number, title) и local-колонки с уже собранными `FindingRecord`;
     - `RecentRunsReader`: `agentsWithModel(ws)` и `lastDoneLocalRuns(ws, pairs, 10)`;
     - `QueuedRunsReader`: `isQueued`;
     - `RunCanceller`: `cancel`.
  2. `application/multi-agent-runs.ts`, `MultiAgentRunsService` с узкими зависимостями
     `{ store, queue, control, evalLinks: EvalCaseLinkReader }`:
     - `getRun(ws, id)`:
       - нет такого → `NotFoundError` (AC-38);
       - колонки только из `source='local'` (AC-40), в порядке `ran_at, id` (AC-29, D6);
       - статус колонки = `columnStatus` + очередь (AC-31);
       - поля колонки по AC-30, у находок атрибуция и `eval_case_id` (AC-42; SPEC-05 через `evalLinks`);
       - `groups` = `buildFindingGroups` (AC-116…AC-125);
       - `status`, `wall_clock_ms`, `total_tokens`, `total_cost_usd` из домена (AC-33…AC-36);
       - `agent_count` = число колонок;
       - ни модели, ни GitHub (AC-41).
     - `listForPull(ws, prId)`: PR не в workspace → 404; `MultiAgentRunSummary[]`, сначала новые по `ran_at`, без
       пагинации (AC-37, AC-38).
     - `cancelAll(ws, id)`: 404 если нет; `control.cancel` по каждой колонке, у которой в БД `running` (это и
       queued, и running); вернуть `{ cancelled }` = число `true` (AC-50). `done` и `failed` не трогаются (AC-51).
  3. `application/run-estimates.ts`, `RunEstimatesService.list(ws)`:
     - по одной оценке на каждого агента workspace, в том числе выключенного (AC-46);
     - выборка: последние 10 прогонов `done` + `source='local'` + `agent_runs.model = agents.model` по всем PR
       workspace;
     - результат через `estimateFromRuns` (AC-47…AC-49).
  4. `repository/multi-agent-read.repo.ts`, класс `MultiAgentRunsRepository` (Drizzle):
     - каждый запрос фильтруется по `workspace_id`;
     - row → контракт маппится здесь же (находки через `findingRowToDto` и `attributionFor` из T2);
     - оценки одним запросом с `row_number() over (partition by agent_id order by ran_at desc) <= 10`;
     - читать таблицу `agents` разрешено, как это уже делает `run.repo.ts`. Альтернатива — порт над
       `container.agentsRepo`.
  5. `http/multi-agent-routes.ts`. Каждый handler: `getContext` → один вызов use case.
     - `GET /multi-agent-runs/:id` (`IdParams`, response `MultiAgentRun`);
     - `GET /pulls/:id/multi-agent-runs` (`IdParams`, `z.array(MultiAgentRunSummary)`);
     - `POST /multi-agent-runs/:id/cancel` (`IdParams`, `MultiAgentCancelResult`);
     - `GET /agents/run-estimates` (`z.array(AgentRunEstimate)`).

     Не-uuid → 422 через `IdParams` (AC-39).
  6. Проводка: в `server/src/modules/reviews/routes.ts` одна строка `await app.register(multiAgentRoutes)`. Use
     case собирается в plugin из getters контейнера: `container.multiAgentRunsRepo` (новый getter),
     `reviewRunQueue`, `reviewRunControl`, `evalCaseLinks`.
- Satisfies: AC-29, AC-30, AC-31, AC-33, AC-34, AC-35, AC-36, AC-37, AC-38, AC-39, AC-40, AC-41, AC-42 (для
  `GET /multi-agent-runs/:id`), AC-46, AC-47, AC-48, AC-49, AC-50, AC-51, AC-118, AC-119, AC-131 (сквозная
  проверка). · Decisions: D4, D6, D14(d), D18
- Module: server
- Type: backend
- Skills to use: onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod, typescript-expert, security
- Owned paths:
  - `server/src/modules/reviews/application/{multi-agent-ports,multi-agent-runs,run-estimates}.ts`;
  - `server/src/modules/reviews/http/**`;
  - `server/src/modules/reviews/repository/multi-agent-read.repo.ts`;
  - `server/src/modules/reviews/routes.ts` (одна строка регистрации);
  - `server/src/platform/container.ts` (только новые getters);
  - новые тесты: `server/test/reviews-multi-agent-runs-service.test.ts`, `server/test/reviews-run-estimates-service.test.ts`,
    `server/test/reviews-multi-agent-read.it.test.ts`.
- Depends-on: T1, T2, T6
- Known gotchas:
  - Ответ должен проходить response-схему. `.int()` для мс и токенов: `wall_clock_ms` округлять. Сериализатор
    выкидывает лишние поля, а ошибка превращается в 500 (`server/INSIGHTS.md`, 2026-11-25).
  - `/agents/run-estimates` и `/agents/:id` (uuid): статический путь в find-my-way выигрывает. Проверить
    `inject`-ом, что ответ 200, а не 422.
  - Rows не выходят из репозитория.
  - AC-41 доказывать proxy, который ломается на запрещённом порте (`server/INSIGHTS.md`, 2026-12-08: записывать
    только вызовы, а не доступ к свойствам), или `.it` с бросающими `github` и `llm` overrides.
  - Чтобы увидеть `queued` в `.it`: "ворота" фейка LLM и 5 агентов, иначе hermetic-тест с фейковой очередью.
  - В `.it` с ревью использовать `offlineOverrides` и `waitForPrRuns`.
  - Строки `source='ci'` вставлять напрямую, чтобы проверить AC-40 и AC-47.
- Acceptance:
  - `cd server && pnpm exec vitest run reviews-multi-agent-runs-service reviews-run-estimates-service` проходит.
    На фейках: AC-31, AC-33…AC-36, AC-38, AC-46…AC-51, AC-41 (запрещённые порты).
  - `cd server && pnpm exec vitest run reviews-multi-agent-read` (`.it`) проходит. Покрывает:
    - AC-29, AC-30: порядок колонок = порядку запроса;
    - AC-37, AC-38, AC-39: 422 на `/multi-agent-runs/not-a-uuid` и `/pulls/not-a-uuid/multi-agent-runs`;
    - AC-40: ci-строка не попадает ни в колонки, ни в оценки;
    - AC-42: атрибуция в колонках и группах;
    - AC-46…AC-49: 12 прогонов → используются 10; прогон на другой модели не считается;
    - AC-50, AC-51: done и failed не тронуты, `cancelled` = n;
    - AC-118, AC-119: два GET дают одинаковые `groups`;
    - AC-131: accept находки не меняет `groups`.
  - `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` проходит;
    `pnpm exec vitest run .it.test` проходит; `pnpm verify:l06` проходит.
  - check-boundaries: новых нарушений нет. У каждого нового маршрута есть response-схема.

#### T12 — Результаты: сборка страницы `/repos/:repoId/multi-agent/:runId`
- Action:
  1. `client/src/app/repos/[repoId]/multi-agent/[runId]/page.tsx`: тонкий, `<MultiAgentResults key={runId} …/>`
     (`client/INSIGHTS.md`, 2026-12-13), читает `?view`.
  2. `…/[runId]/_components/MultiAgentResults/**`. Данные из `useMultiAgentRun(runId)`.
     - Состояния:
       - первая загрузка → loading (AC-94);
       - 404 → "Multi-agent run not found" + ссылка на Configure (AC-95);
       - 5xx или сеть → error + Retry (`refetch`) (AC-96);
       - колонок 0 → "This multi-agent run has no agent runs left" + ссылка (AC-97).
     - Шапка:
       - кнопка "Configure run" → `/repos/:repoId/multi-agent?pr=<pr_number>&agents=<agent_id колонок>`. Ссылки
         строятся от `run.repo_id` (AC-91);
       - заголовок, подзаголовок "<N> selected agents · up to 4 in parallel" (AC-89);
       - переключатель Columns/Tabs: `role="radiogroup"`, roving tabindex, стрелки (AC-139);
       - `?view=columns|tabs`, по умолчанию `columns`, пишется через `router.replace` (AC-92).
     - Meta-строка "#n title · N agents · <wall-clock | running | —> · <tokens> tokens · <cost>" (AC-90).
     - "Retry of" + ссылка, если есть `retry_of_id` (AC-136).
     - "Retry failed agents (k)", когда статус не `running` и есть failed/cancelled колонки с `agent_id` (AC-134).
       Нажатие → `useRunReview({ prId: pr_id, agentIds, retryOf: run.id })` → `router.push` новой страницы (AC-135).
     - "Cancel all", пока есть queued/running (AC-137). Нажатие → `useCancelMultiAgentRun` → polite live region
       "Cancelled n agent runs" (AC-138).
     - Сборка:
       - `ColumnsView` или `TabsView` + `AgentDisagreements` под обоими (AC-115);
       - состояние `onlyConflicts` (по умолчанию выключено, AC-126) и `focusRequest`;
       - `onShowGroup(groupId)`: если фильтр включён, а группа не конфликт → выключить фильтр; поставить
         `focusRequest` (AC-133).
     - Хост `RunTraceDrawer`: `traceRunId`; `running` = статус колонки queued или running (AC-106). Возврат фокуса
       через `trapFocus` (AC-143).
     - Объявления: polite live region, сравнение статусов колонок с прошлым опросом (`useRef`) →
       "<agent>: <status>", для `done` ещё и находки (AC-142). Первую загрузку не объявлять.
     - Accept и Dismiss на странице видны после инвалидации T3 (AC-111).
     - Ключи `runs.json`, которых не хватило задачам W2, добавляет только эта задача (D9).
- Satisfies: AC-89, AC-90, AC-91, AC-92, AC-93, AC-94, AC-95, AC-96, AC-97, AC-106 (хост), AC-111 (на странице),
  AC-115 (оба вида), AC-126, AC-133 (фильтр и запрос фокуса), AC-134, AC-135, AC-136, AC-137, AC-138, AC-139,
  AC-142, AC-143, AC-147. · Decisions: D9, D11, D14(e)
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - `client/src/app/repos/[repoId]/multi-agent/[runId]/page.tsx`;
  - `client/src/app/repos/[repoId]/multi-agent/[runId]/_components/MultiAgentResults/**`;
  - `client/messages/en/runs.json` (только добавление ключей).
- Depends-on: T3, T4, T5, T9, T10
- Known gotchas:
  - Тест страницы: настоящие хуки + заглушка `fetch` (2026-12-05).
  - Опрос и фейковые таймеры (2026-12-05).
  - Сообщения о мутации держать в компоненте, который не размонтируется (2026-12-08).
  - Не добавлять `onKeyDown` на панель drawer (2026-12-12).
  - App Router не перемонтирует страницу при смене `[runId]`, отсюда `key`.
- Acceptance:
  - `cd client && pnpm exec vitest run MultiAgentResults` проходит. Тесты `SPEC-06 AC-n` на каждый AC из
    Satisfies, в том числе:
    - AC-93: статус меняется на следующем опросе ≤ 3 с без перезагрузки;
    - AC-139: стрелки двигают выбор;
    - AC-142: объявление после смены статуса;
    - AC-143: фокус возвращается на "View trace";
    - AC-135: тело `{ agentIds, retryOf }`;
    - AC-133: скрытая группа → фильтр выключается и группа получает фокус.
  - `cd client && pnpm typecheck && pnpm test` проходит.

#### T13 — e2e-флоу Multi-Agent Review
- Action: `e2e/specs/11-multi-agent-review.flow.json`. Только детерминированные локаторы, без `chat`, без клика по
  кнопке запуска. Шаги по AC-148:
  1. `open {BASE}/`;
  2. `wait --url /pulls`;
  3. `wait --load networkidle`;
  4. `find role link click --name "Multi-Agent Review"`;
  5. `wait --url /multi-agent`;
  6. `wait --text "Run a Multi-Agent Review"`;
  7. `wait --text "Pick a pull request first"`;
  8. `wait --load networkidle`;
  9. `find role button click --name "Pull request"`;
  10. `wait --text "#482 · Add rate limiting to public API endpoints"`;
  11. `find role button click --name "#482 · Add rate limiting to public API endpoints"`;
  12. `wait --text` для "General Reviewer", "Security Reviewer", "Performance Reviewer" и "Test Quality Reviewer";
  13. `find role button hover --name "Run multi-agent review (4)"`, только hover (AC-149).

  У каждого шага есть `label`. `description` объясняет, что флоу только читает seed и не вызывает модель.
- Satisfies: AC-148, AC-149. · Decisions: D10, D19
- Module: e2e
- Type: test
- Skills to use: typescript-expert, security
- Owned paths: `e2e/specs/11-multi-agent-review.flow.json`
- Depends-on: T5 (тексты каталога), T8 (страница Configure)
- Known gotchas:
  - Кликать только по элементам с ролью (`e2e/INSIGHTS.md`, 2026-11-27).
  - Список PR появляется после network idle, потому что синхронизация с GitHub для seed-репо отдаёт 404
    (2026-12-05): перед действием нужен `wait --text`.
  - Если `find role button` не находит опцию `SearchableSelect`, проверить через `agent-browser --session dbg`
    на поднятом hermetic-стеке. Это только после слияния A → B (D19).
  - Флоу 02/04/05 падают и до этой работы, не путать с регрессией.
- Acceptance:
  - `node -e "JSON.parse(require('fs').readFileSync('e2e/specs/11-multi-agent-review.flow.json','utf8'))"` проходит.
  - `git grep -n '"chat"' e2e/specs/11-multi-agent-review.flow.json` ничего не находит.
  - Единственное действие над кнопкой запуска — `hover`: `git grep -n 'Run multi-agent review' e2e/specs/11-*.json`
    находит только `hover`/`wait`.
  - `cd e2e && npm run typecheck` проходит.
  - AC-148 (флоу проходит) доказывает `./scripts/e2e.sh` после слияния A → B. До этого строка в матрице
    plan-verifier открыта (D19).

## Parallel waves (multi-agent only)
Каждая задача — один `implementer` на модели `sonnet`. Внутри волны owned paths не пересекаются, одновременно не
больше 5 агентов.
- **W1:** T1 ‖ T2 ‖ T3 ‖ T4 ‖ T5 (5 агентов).
  - T1: `server/.../reviews/domain/**`.
  - T2: `reviews/{helpers,repository,service}.ts`, `repository/{run,review}.repo.ts`.
  - T3: `client/src/lib/hooks/{reviews,multi-agent,index}.ts`.
  - T4: перенос двух компонентов, страница PR (`page.tsx`, `FindingsPanel`, `DiffTab`), showcase, `prReview.json`.
  - T5: `runs.json`, `lib/run-estimates.ts`, `multi-agent/_lib/**`, `multi-agent/_components/{AgentMarker,RunStatusLabel}/**`,
    `src/test/multi-agent-*`.
- **W2:** T6 ‖ T7 ‖ T8 ‖ T9 ‖ T10 (5 агентов).
  - T6: единственная серверная задача волны (`reviews/*` + `container.ts`).
  - T7: `RunReviewDropdown`, `RunHistory`, `PrDetailHeader`, `FindingsTab`, `page.tsx`, `prReview.json`.
  - T8: `multi-agent/page.tsx` + `ConfigureRun/**`.
  - T9: `[runId]/_components/{ColumnsView,TabsView,AlsoFlaggedBy}/**`.
  - T10: `[runId]/_components/AgentDisagreements/**`.
  - `runs.json` в W2 никто не правит.
- **W3:** T11 ‖ T12 ‖ T13 (3 агента).
  - T11: `reviews/{application,http}/**`, `multi-agent-read.repo.ts`, `routes.ts`, `container.ts`.
  - T12: `[runId]/page.tsx`, `MultiAgentResults/**`, `runs.json` (добавление).
  - T13: `e2e/specs/11-…`.
- DAG:
  - T1, T2 → T6;
  - T1, T2, T6 → T11;
  - T3 → T7, T8, T9, T12;
  - T4 → T7, T9, T12;
  - T5 → T7, T8, T9, T10, T12, T13;
  - T8 → T13;
  - T9, T10 → T12.

  Циклов нет.
- Контрольные точки главной сессии после каждой волны:
  - `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'`;
  - `bash .claude/skills/onion-architecture/scripts/check-boundaries.sh`;
  - `cd client && pnpm typecheck && pnpm test`;
  - после W1 и W2 ещё `cd mcp && npm run typecheck && npm test`.
- После W3 `/run-plan` запускает:
  1. `architecture-reviewer` по полному диффу;
  2. одну волну исправлений и повторный review (правило пользователя);
  3. `plan-verifier` (матрица AC → task → test → commit по 149 AC; AC-148 остаётся открытым до слияния A → B).
- Закрытие делает главная сессия: `test-writer` для AC без теста, затем `doc-writer`, затем `/engineering-insights`
  (`server/`, `client/`, `e2e/`). Коммит — только после явного "да" пользователя.

## Testing
- Имена тестов начинаются с `SPEC-06 AC-n` (можно несколько id через запятую). Матрица строится по
  `git grep -n "SPEC-06 AC-"`.
- Server, hermetic:
  - `reviews-domain-*` (T1);
  - `reviews-attribution` (T2);
  - `reviews-multi-agent-executor`, `reviews-run-control`, `reviews-review-route` (T6);
  - `reviews-multi-agent-runs-service`, `reviews-run-estimates-service` (T11).
- Server, `.it`:
  - `reviews-attribution.it` (T2);
  - `reviews-multi-agent-start.it` (T6);
  - `reviews-multi-agent-read.it` (T11).

  Без Docker они пропускаются, это нужно указывать в отчёте.
- Client:
  - `lib/hooks/multi-agent.test.ts` (T3);
  - тесты `FindingCard`, `RunTraceDrawer`, `EvalCaseAction`, smoke (T4);
  - `run-estimates`, `_lib/*`, `multi-agent-messages`, `multi-agent-nav` (T5);
  - `RunReviewDropdown`, `RunHistory` (T7);
  - `ConfigureRun` (T8);
  - `ColumnsView`, `TabsView`, `AlsoFlaggedBy` (T9);
  - `AgentDisagreements` (T10);
  - `MultiAgentResults` (T12).
- e2e: `11-multi-agent-review` (T13), прогон после слияния A → B.
- Проверка нетронутых модулей:
  - `cd mcp && npm test && npm run typecheck` (потребитель `POST /pulls/:id/review` и `GET /runs/:id`);
  - `cd reviewer-core && npm test && npm run typecheck` (эта работа его не меняет);
  - `cd server && pnpm verify:l06` ("Turn into eval case" переиспользуется).
- Ручная проверка после одобрения и `/run-plan` (окружение готовит главная сессия):
  1. API на 3011, web на 3010;
  2. 3 агента на реальном PR с непустыми патчами (seed PR #482 даёт пустой diff, `server/INSIGHTS.md`, 2026-12-02);
  3. живые колонки, группы, "did not flag", "Show only conflicts", View trace, Retry, Cancel all;
  4. замер 1 агент против 3 агентов (NFR Measurement). Цифры записывает пользователь в описание PR и в
     `docs/retros/ledger.md`, это не задача плана.

## Risks
- **Объём T6.** Это самая большая задача: старт, транзакция, пул, очередь, отмена, reaper. Если реализатор не
  уложится, главная сессия делит её на "старт" и "исполнитель" внутри W2 последовательно, не параллельно, потому
  что файлы общие.
- **Полнота каталога строк.** Задача W2 не может добавить ключ в `runs.json` (D9). Недостающие ключи
  добавляет T12 в W3. До этого тест W2 с недостающим ключом не пройдёт, поэтому каталог в T5 сделан с запасом.
- **Прочтения D14.** Если пользователь читает AC-81/82, AC-116 или AC-47 иначе, нужна правка спеки (REVISE) до
  `/run-plan`. По буквальному AC-116 заголовок без слов длиной ≥3 совпадает по словам с любой соседней
  находкой в том же файле. Это может склеивать лишнее.
- **Гонка отмены (D5).** Ревью, которое закончилось сразу после отмены, отбрасывается, а модель уже оплачена.
  Отмена одиночного прогона на странице PR тоже начинает "держаться" — это изменение поведения.
- **Очередь в памяти.** Рассчитана на одну инстанцию API на БД (корневой `CLAUDE.md`, Gotchas). После рестарта
  прогоны становятся `failed` с текстом Interrupted, `completed_at` остаётся пустым, wall-clock показывает "—"
  (AC-28, AC-34).
- **Порядок колонок при `all: true`.** `listEnabled` не сортирует (`server/src/modules/agents/repository.ts:134-139`,
  модуль не наш). Спека задаёт порядок только для `agentIds` (AC-1).
- **Drawer на странице PR** после `trapFocus` закрывается по Escape и держит фокус. Существующие тесты и e2e
  drawer не открывают (проверит T4).
- **Showcase.** `RunTraceDrawer` в галерею не монтируется (портальный оверлей, нужны данные). Если
  architecture-reviewer потребует его в showcase, это отдельная правка.
- **Слияние с B.** `container.ts` дописывают обе ветки, конфликт при rebase разрешает B (спека, Merge order).
  e2e-флоу 11 проверяется только после слияния A → B.
- **Вне scope**, кандидаты в follow-up, задачами не являются:
  - захардкоженные английские строки в `PrDetailHeader` и `FindingsTab`;
  - delete-`span role="button"` без клавиатуры в `RunHistory`;
  - kit `Tabs` и `Dropdown` без ARIA-ролей и Escape;
  - строка "No matches" в kit `SearchableSelect`;
  - два форматтера стоимости не по run-cost (`components/eval-run/format.ts:30`, `components/brief/BriefSection/helpers.ts:8`);
  - открытый вопрос из `server/INSIGHTS.md`: `GET /runs/:id/trace` не ограничен workspace.

## Success criteria
- Все AC-1…AC-149 доказаны тестами `SPEC-06 AC-n` или проверками из Acceptance. В матрице plan-verifier нет
  MISSING. Строка AC-148 закрывается прогоном `./scripts/e2e.sh` после слияния A → B.
- Server: hermetic-набор, `.it` (при Docker), `pnpm typecheck` и `pnpm verify:l06` проходят. check-boundaries
  без новых нарушений, три baseline-файла не изменены.
- Client: `pnpm test` (со smoke) и `pnpm typecheck` проходят.
- `mcp` и `reviewer-core`: тесты и typecheck проходят, код не изменён.
- Замороженные пути не изменены:
  `git diff --stat lab-L07 -- server/src/vendor/shared client/src/vendor/shared server/src/db client/src/vendor/ui/nav.ts client/messages/en/shell.json client/messages/en/ci.json server/src/modules/ci agent-runner reviewer-core`
  пустой.

## Red-flags check
- [x] Every AC maps to >=1 task, and every task has `Satisfies:` with >=1 AC id that exists in the spec
- [x] Every AC is proven by an Acceptance command or a test task that names it
- [x] No task creates, edits, approves or re-statuses a spec, and no requirement was added or clarified here
- [x] The spec passed the plan-readiness check (no open NEEDS CLARIFICATION)
- [x] The execution mode is the user's choice and the plan's shape matches it
- [x] Dependencies form a DAG
- [x] multi-agent: no overlapping owned paths inside a wave
- [x] Every Acceptance is measurable
- [x] No task touches a do-not-touch path
- [x] Nothing was executed: no code edits, no implementer or reviewer runs, no test runs; Status is still draft
