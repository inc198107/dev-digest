# Plan: Eval Pipeline
Status: approved (by the user, 2026-12-12)

## Overview
Source: `specs/eval-pipeline.md` (SPEC-05, Status: approved, revision 2026-12-12 по S1–S7). Execution mode: multi-agent (chosen by the user).
Executed by `implementer` agents after the user approves this plan.

Что делаем:
- Принятая находка становится активным кейсом `must_find`, отклонённая становится черновиком `must_not_flag`. Кейс замораживает diff, собранный из `pr_files`, и мета PR. Действие стоит в FindingCard на странице PR.
- Таб Evals агента: список кейсов, редактор кейса, KPI, запуск прогонов.
- Прогон кейсов идёт в фоне через `reviewPullRequest` из reviewer-core и оценивается механически, кодом. Прогон хранит снимок конфигурации, хеш конфигурации и отпечаток датасета.
- Ручные вердикты по парам дают отдельные reviewed-метрики. Из вердикта предлагается диалог "Fix the case".
- История прогонов и Compare двух прогонов.
- Страницы `/eval` (обзор агентов) и `/eval/agents/:id` (KPI, тренд, история, результаты), пункт Eval Dashboard в сайдбаре.

Чего не делаем:
- не меняем reviewer-core (grounding gate, score formula, `INJECTION_GUARD`, `assemblePrompt`);
- не пишем в `agent_runs`, `reviews`, `findings`, `pr_files`, не меняем `pull_requests`;
- не трогаем seed (`acme/payments-api` PR #482 и остальное), MCP-инструменты, e2e-флоу;
- не меняем применённые миграции 0000–0016 и baseline-файлы onion;
- не правим документацию в задачах (это doc-writer, см. Documentation).

Все implementers работают на модели `sonnet`. Одновременно запускается не больше 5 агентов, задачи идут пятью волнами W1–W5.

## Acceptance criteria (from the spec, ids unchanged)
Сокращения в колонке "Где доказано" расшифрованы в разделе Testing. Проверено, что все 151 AC (AC-1…AC-151) покрыты задачами; удалённых AC в спеке нет.

| AC | Кратко | Задачи | Где доказано |
|---|---|---|---|
| AC-1 | действие "Turn into eval case" видно, если у ревью есть агент | T9 | C-pr |
| AC-2 | у ревью без `agent_id` действия нет | T9 | C-pr |
| AC-3 | у нерешённой находки действие disabled, tooltip и accessible description | T9 | C-pr |
| AC-4 | accepted → активный `must_find` кейс агента находки | T4, T8 | S-dom-expect, S-cases, S-cases.it |
| AC-5 | toast "Eval case created" с действиями Open и Undo | T3, T9 | C-kit (toast), C-pr |
| AC-6 | dismissed → draft `must_not_flag` | T4, T8 | S-cases, S-cases.it |
| AC-7 | после создания draft на странице PR открывается редактор с Confirm | T7, T9 | C-pr |
| AC-8 | замораживаются diff из сохранённых патчей и title, body, number, repo, head SHA | T4, T8 | S-dom-diff, S-cases.it |
| AC-9 | одно ожидание: file, start/end line, category, severity, title | T4, T8 | S-dom-expect, S-cases.it |
| AC-10 | `must_mention` из inline code spans (trim, без пустых, дедуп без учёта регистра, порядок) | T4, T8 | S-dom-expect, S-cases.it |
| AC-11 | имя кейса = title находки | T8 | S-cases, S-cases.it |
| AC-12 | пустой сохранённый diff → 422, кейс не создан | T4, T8 | S-dom-diff, S-cases.it |
| AC-13 | файл или строки находки вне new-side строк diff → 422 | T4, T8 | S-dom-diff, S-cases.it |
| AC-14 | повторное создание → 409 `conflict` с id существующего кейса | T6, T8 | S-store, S-cases.it |
| AC-15 | пока запрос в полёте, действие disabled | T9 | C-pr |
| AC-16 | при существующем кейсе вместо действия ссылка "In eval set" | T9 | C-pr |
| AC-17 | Open и "In eval set" ведут на `/agents/<agentId>?tab=evals&case=<caseId>` | T9 | C-pr |
| AC-18 | Undo удаляет созданный кейс | T8, T9 | S-cases.it, C-pr |
| AC-19 | после удаления кейса действие снова видно | T5, T9 | C-hooks, C-pr |
| AC-20 | создание не меняет находку, её ревью и данные PR | T8 | S-cases.it |
| AC-21 | находки PR несут `eval_case_id` или null | T1, T8 | S-con, S-cases.it |
| AC-148 | нерешённая находка → 422 на сервере | T8 | S-cases, S-cases.it |
| AC-149 | агента из ревью больше нет → 404 `not_found` | T8 | S-cases, S-cases.it |
| AC-150 | на 404 создания страница PR показывает error toast с сообщением конверта | T3, T5, T9 | C-kit (providers), C-pr |
| AC-22 | таб "Evals" после Context, выбирается `?tab=evals` | T10 | C-tab |
| AC-23 | список draft и active, новые сверху, при равенстве по id | T6, T8, T10 | S-store, C-tab |
| AC-24 | строка: имя и метка типа "must find" / "must not flag" | T10 | C-tab |
| AC-25 | category и severity первого ожидания и "+N" | T10 | C-tab |
| AC-26 | последний результат: иконка и текст; берётся из последнего прогона, который выполнил кейс | T6, T7, T8, T10 | S-store, S-cases.it, C-run, C-tab |
| AC-27 | строка-итог "expected N, matched M" / "N location(s), flagged V" и near-miss | T6, T10 | S-store, C-tab |
| AC-28 | Run, Edit, Delete видимы всегда, accessible name содержит имя кейса | T10 | C-tab |
| AC-29 | Delete после confirm-диалога удаляет кейс через API | T7, T8, T10 | C-run, S-cases.it, C-tab |
| AC-30 | пустое состояние про создание кейсов из находок | T10 | C-tab |
| AC-31 | состояние загрузки списка | T10 | C-tab |
| AC-32 | ошибка списка inline с Retry | T10 | C-tab |
| AC-33 | KPI headline-прогона, p / s, ошибки, invalid citations, дельты в pp | T4, T7, T10, T13 | S-dom-history, S-runs.it, C-run, C-tab |
| AC-34 | нет headline → "—" и "No eval runs yet" | T7, T10 | C-run, C-tab |
| AC-35 | заметка о механическом скоринге | T10 | C-tab |
| AC-36 | ссылка "View full dashboard" на `/eval/agents/<agentId>` | T10 | C-tab |
| AC-37 | Edit или `?case=<id>` открывает модалку редактора | T10 | C-tab |
| AC-38 | неизвестный или чужой `case` → список и inline "Eval case not found" | T8, T10 | S-cases.it, C-tab |
| AC-39 | поля Name, Notes, Expected output (JSON); тип только для чтения | T7 | C-editor |
| AC-40 | замороженный вход: вкладки Diff и PR meta только для чтения | T7 | C-editor |
| AC-41 | невалидный JSON → "invalid JSON", Save disabled | T7 | C-editor |
| AC-42 | валидный JSON → "valid JSON" | T7 | C-editor |
| AC-43 | "Finding skeleton" дописывает шаблон ожидания | T7 | C-editor |
| AC-44 | несоответствие схеме ожиданий → 422 с позицией ожидания | T4, T8 | S-dom-expect, S-cases.it |
| AC-45 | ожидание вне замороженного diff → 422 | T4, T8 | S-dom-diff, S-cases.it |
| AC-46 | пустое имя → 422 | T8 | S-cases, S-cases.it |
| AC-47 | после Save список показывает сохранённые значения | T5, T7, T10 | C-hooks, C-tab |
| AC-48 | draft: баннер "Negative case · seeded from a dismissed finding" и Confirm | T7 | C-editor |
| AC-49 | Confirm на валидном draft → status active | T7, T8 | S-cases.it, C-editor |
| AC-50 | у draft Run и "Run case" disabled, подсказка "Confirm the draft first" | T7, T10 | C-editor, C-tab |
| AC-51 | при несохранённых правках "Run case" disabled, подсказка "Save first" | T7 | C-editor |
| AC-52 | редактор показывает последний результат: статус, счётчики, near-miss, время, стоимость | T7 | C-editor |
| AC-53 | confirm-диалог: число активных кейсов, "at least N LLM calls", стоимость последнего eval-прогона с известной ценой | T4, T7, T10, T13, T14 | S-dom-history, S-runs.it, C-run, C-tab, C-agent |
| AC-54 | подтверждение → `POST /agents/:id/eval-runs` без case ids | T5, T7 | C-hooks, C-run |
| AC-55 | Run строки и "Run case" → POST с одним case id | T5, T7, T10 | C-hooks, C-editor, C-tab |
| AC-56 | 202 с прогоном в `running` до выполнения кейсов | T13 | S-runs, S-runs.it |
| AC-57 | состав прогона и заморозка копий кейсов | T13 | S-runs, S-runs.it |
| AC-58 | снимок конфигурации на старте | T4, T13 | S-dom-hash, S-runs.it |
| AC-59 | хеш конфигурации | T4 | S-dom-hash |
| AC-60 | отпечаток датасета и число кейсов | T4, T13 | S-dom-hash, S-runs.it |
| AC-61 | модель получает только замороженный diff, title, body, промпт, скиллы и стратегию снимка | T4, T13 | S-dom-task, S-exec |
| AC-62 | кейсы по одному, в порядке создания | T6, T13 | S-store, S-exec |
| AC-63 | нет строк и изменений в `agent_runs`, `reviews`, `findings`, `pr_files`, `pull_requests` | T13 | S-runs.it |
| AC-64 | уже есть `running` → 409 | T2, T13 | S-mig, S-runs.it |
| AC-65 | нет ключа провайдера → `config_error`, прогон не создан | T13 | S-runs.it |
| AC-66 | клиент показывает сообщение и ссылку на Settings → API Keys | T7 | C-run |
| AC-67 | нет активных кейсов и нет case ids → 422 | T13 | S-runs.it |
| AC-68 | нет активных кейсов → "Run all evals" и "Run eval" disabled | T10, T14 | C-tab, C-agent |
| AC-69 | больше 50 кейсов → 422 с упоминанием 50 | T13 | S-runs, S-runs.it |
| AC-70 | неизвестный или чужой case id → 404 | T13 | S-runs.it |
| AC-71 | draft case id → 422 | T13 | S-runs.it |
| AC-72 | больше 5 стартов в минуту → 429 с конвертом | T13 | S-rl |
| AC-73 | прогресс "k / N cases", обновление каждые 3 с | T5, T7, T10, T14 | C-hooks, C-run, C-tab, C-agent |
| AC-74 | пока прогон `running`, все действия запуска disabled | T7, T10, T14 | C-editor, C-tab, C-agent |
| AC-75 | Cancel останавливает прогон до следующего кейса, статус `cancelled`, результаты остаются | T7, T13 | C-run, S-exec, S-runs.it |
| AC-76 | сбой вызова модели → кейс `error` с сообщением, прогон продолжается | T13 | S-exec |
| AC-77 | после последнего кейса и хотя бы одного scored → `done` | T4, T13 | S-dom-status, S-exec |
| AC-78 | все кейсы `error` → `failed` | T4, T13 | S-dom-status, S-exec |
| AC-79 | рестарт API → `interrupted`, результаты сохранены | T6, T13 | S-store, S-runs.it |
| AC-80 | `GET /eval-runs/:id`: статус, k, N | T13 | S-runs.it |
| AC-81 | скорер видит только kept-находки | T4, T13 | S-dom-score, S-exec |
| AC-82 | в скорере нет LLM и сети | T4 | S-dom-score, onion check |
| AC-83 | правило совпадения: файл, пересечение строк, категория, must_mention | T4 | S-dom-score |
| AC-84 | пары один к одному, жадно по порядку | T4 | S-dom-score |
| AC-85 | near-miss | T4 | S-dom-score |
| AC-86 | unlabelled | T4 | S-dom-score |
| AC-87 | `must_find` passed / failed | T4 | S-dom-score |
| AC-88 | `must_not_flag`: violation и passed / failed | T4 | S-dom-score |
| AC-89 | recall | T4 | S-dom-metrics |
| AC-90 | precision | T4 | S-dom-metrics |
| AC-91 | citation accuracy = kept / returned | T4, T13 | S-dom-metrics, S-exec |
| AC-92 | invalid citations = dropped | T4, T13 | S-dom-metrics, S-exec |
| AC-93 | кейсы `error` исключены из метрик | T4 | S-dom-metrics |
| AC-94 | нулевой знаменатель → `null`, на экране "—" | T1, T4, T7 | S-con, S-dom-metrics, C-run |
| AC-95 | стоимость: сумма известных, `null` → "—", ноль → "$0.00" | T4, T7 | S-dom-metrics, C-run |
| AC-96 | вид результатов прогона по кейсам | T12 | C-res |
| AC-97 | детерминизм пар, статусов и метрик | T4 | S-dom-score, S-dom-metrics |
| AC-98 | "Wrong issue" на match/violation, "Actually correct" на near-miss | T12 | C-res |
| AC-99 | вердикт сохраняется на паре | T4, T12, T13 | S-dom-verdict, S-runs.it, C-res |
| AC-100 | undo убирает вердикт | T12, T13 | S-runs.it, C-res |
| AC-101 | вердикт не меняет механические пары, статусы, метрики | T4, T13 | S-dom-metrics, S-runs.it |
| AC-102 | reviewed recall | T4 | S-dom-metrics |
| AC-103 | reviewed precision | T4 | S-dom-metrics |
| AC-104 | reviewed-значения рядом с механическими, метка "Reviewed · k of n pairs" | T7, T12, T14 | C-run, C-res, C-agent |
| AC-105 | диалог "Fix the case" с предложением правки | T12 | C-res |
| AC-106 | подтверждение сохраняет правку через валидацию AC-44/45 | T8, T12 | S-cases.it, C-res |
| AC-107 | Skip или закрытие не меняют кейс | T12 | C-res |
| AC-108 | кейс удалён или изменён → "The case changed since this run" | T4, T12, T13 | S-dom-compare, S-runs.it, C-res |
| AC-109 | история прогонов агента, новые сверху | T6, T13, T14 | S-store, C-agent |
| AC-110 | поля строки истории | T13, T14 | S-runs.it, C-agent |
| AC-111 | открытая строка показывает результаты (AC-96) | T14 | C-agent |
| AC-112 | чекбокс у терминальных прогонов, имя с временем старта и версией | T14 | C-agent |
| AC-113 | третий выбор вытесняет более ранний | T14 | C-agent |
| AC-114 | Compare enabled ровно при двух выбранных | T14 | C-agent |
| AC-115 | Compare: раньше начатый = old, позже = new | T14 | C-agent |
| AC-116 | old, new, дельта recall/precision/citation в pp и cost в USD | T4, T13, T14 | S-dom-compare, S-runs.it, C-agent |
| AC-117 | всё считается только по кейсам, scored в обоих прогонах | T4, T13 | S-dom-compare, S-runs.it |
| AC-118 | по умолчанию механика, переключатель на reviewed | T4, T14 | S-dom-compare, C-agent |
| AC-119 | "Same dataset" / "Dataset changed: +a / −b / c edited" | T4, T14 | S-dom-compare, C-agent |
| AC-120 | "Same configuration" / line diff промптов и смена provider, model, strategy | T3, T13, T14 | C-kit (line-diff), S-runs.it, C-agent |
| AC-121 | скиллы added, removed, changed version | T4, T14 | S-dom-compare, C-agent |
| AC-122 | flips среди сопоставимых кейсов | T4, T14 | S-dom-compare, C-agent |
| AC-151 | список "Not comparable" со статусами в каждом прогоне | T4, T14 | S-dom-compare, C-agent |
| AC-123 | пункт "Eval Dashboard" в SKILLS LAB после Conventions → `/eval` | T3 | C-kit (nav) |
| AC-124 | пункт активен на путях `/eval*` | T3 | C-kit (helpers) |
| AC-125 | `/eval`: строка на агента в порядке списка Agents, headline "vN · date · p/s pass" | T11, T13 | S-runs.it, C-ov |
| AC-126 | sparkline recall и метрики последнего headline | T3, T11, T13 | C-kit (Sparkline), S-runs.it, C-ov |
| AC-127 | клик по строке → `/eval/agents/<agentId>` | T11 | C-ov |
| AC-128 | 6 последних прогонов по всем агентам | T11, T13 | S-runs.it, C-ov |
| AC-129 | страница агента: имя, модель, селектор, "Run eval", история | T14 | C-agent |
| AC-130 | KPI-карточки с дельтой и sparkline | T7, T14 | C-run, C-agent |
| AC-131 | график тренда из трёх серий по headline-прогонам | T3, T4, T14 | C-kit (LineChart), S-dom-history, C-agent |
| AC-132 | маркер "dataset changed" на точках со сменой отпечатка | T3, T4, T14 | C-kit (LineChart), S-dom-history, C-agent |
| AC-133 | нет агентов → пустое состояние со ссылкой на `/agents` | T11 | C-ov |
| AC-134 | у агента нет прогонов → "No eval runs yet" и "Run eval" | T14 | C-agent |
| AC-135 | состояние загрузки обеих страниц | T11, T14 | C-ov, C-agent |
| AC-136 | ошибка запроса → inline с Retry | T11, T14 | C-ov, C-agent |
| AC-137 | неизвестный или чужой агент → "Agent not found" со ссылкой на `/eval` | T14 | C-agent |
| AC-138 | все eval-маршруты ограничены workspace | T6, T8, T13 | S-store, S-cases.it, S-runs.it |
| AC-139 | чужие finding, case, run, agent → 404 | T8, T13 | S-cases.it, S-runs.it |
| AC-140 | все ошибки в конверте `{ error: { code, message } }` | T8, T13 | S-cases.it, S-runs.it |
| AC-141 | 4xx (кроме 404 создания) показываются inline в отправившем контроле | T5, T7, T9, T10 | C-hooks, C-editor, C-run, C-pr, C-tab |
| AC-142 | удаление агента удаляет кейсы, прогоны и результаты | T2, T13 | S-mig, S-runs.it |
| AC-143 | удаление исходной находки очищает ссылку, кейс сохраняется | T2, T8 | S-mig, S-cases.it |
| AC-144 | все новые строки из namespace `eval`, счётчики через ICU plural | T5, T7, T9, T10, T11, T12, T14 | C-msg, grep в Acceptance UI-задач |
| AC-145 | статусы кейсов и прогонов: иконка и текст | T7, T10, T11, T12, T14 | C-run, C-tab, C-ov, C-res, C-agent |
| AC-146 | диалоги держат фокус, закрываются по Escape, возвращают фокус | T3, T7, T12, T14 | C-kit (Modal), C-editor, C-run, C-res, C-agent |
| AC-147 | замороженный ввод, имена, notes, JSON как plain text; rationale и suggestion через Markdown | T7, T12 | C-editor, C-res |

## Plan-readiness
Pass 1 вернул NEEDS-SPEC-REVISION (S1–S7). Спека исправлена 2026-12-12 и снова `Status: approved`. Повторная проверка: у всех 151 AC вердикт OK, открытых `[NEEDS CLARIFICATION]` нет, раздел Open questions пуст. Ключевые основания:
- S1 (AC-26, AC-27, AC-52): "последний результат" = результат кейса в последнем начатом прогоне, который его выполнил. Это однозначный SQL-запрос по `eval_run_results` (T6).
- S2 (AC-117, AC-122, AC-151): Compare считает только кейсы, scored в обоих прогонах. Остальные пересекающиеся кейсы попадают в "Not comparable". Идентичность кейса берётся из замороженного `included_cases[position].case_id`, она переживает удаление кейса (D12).
- S3 (AC-33, AC-110, AC-125, AC-128): `s` = passed + failed, ошибки идут отдельно, дельта p / s в pp.
- S4, S5 (AC-148, AC-149, AC-150): серверные 422 и 404. `reviews.agent_id` без FK (`server/src/db/schema/reviews.ts:17`), поэтому агент проверяется через `agentsRepo`.
- S6 (AC-53): подсказка о цене строится только по eval-прогонам.
- S7 (Contracts): `EvalRun`, `EvalTrendPoint`, `EvalDashboard` пересобираются в обеих копиях. Сейчас их использует только `server/test/contracts.test.ts:196-216`, в `client/src` и `mcp/src` ссылок нет.
- Осуществимость:
  - grounding-проверка диапазона есть в `groundFindings` (`reviewer-core/src/grounding.ts:52-84`, экспорт `reviewer-core/src/index.ts:26`);
  - `reviewPullRequest` возвращает `review.findings` (kept), `dropped` и `costUsd` (`reviewer-core/src/review/run.ts:103-121,217-219`) и поддерживает `checkCancelled` (`run.ts:100`);
  - eval-таблицы пусты и зарезервированы (`server/src/db/schema/eval.ts:7-35`).

## Decisions
- D1 — Миграции? → Сначала правки схемы только добавляют, и `pnpm db:generate` даёт `0017_*` без единого DROP. Затем правки только удаляют `eval_runs.case_id`, `actual_output`, `pass`, и `pnpm db:generate` даёт `0018_*` без единого ADD. Зарезервированные таблицы расширяются, не удаляются. Добавляется новая таблица `eval_run_results`. (user, R1)
- D2 — Где живёт код? → Новый модуль `server/src/modules/eval/` с папками `domain/` (DOMAIN), `application/` (APPLICATION), `infrastructure/` (INFRA), `http/` (HTTP). Плюс `constants.ts` и корневой `routes.ts`, который регистрирует оба plugin-файла из `http/`.
  - Данные других модулей приходят через порты в `application/ports.ts`, реализованные object literal-ами в `platform/container.ts`.
  - Обратный порт `EvalCaseLinkReader` объявлен в `reviews/ports.ts` (AC-21).
  - Модули не импортируют друг друга. (user, R2)
- D3 — Как идёт прогон? → `POST` создаёт строку `eval_runs` (`running`) и передаёт цикл в injected `background`. Ответ 202 уходит сразу, JobRunner не используется. Состояние хранится только в Postgres.
  - Перед каждым кейсом цикл читает статус. Если строки нет (агент удалён) или статус не `running`, цикл останавливается.
  - Результат кейса и агрегаты пишутся в одной транзакции с условием `status = 'running'`.
  - Cancel по варианту A: статус сразу становится `cancelled` и выставляется `finished_at`. Результат кейса, который выполнялся в этот момент, отбрасывается. In-memory флаг через `checkCancelled` прерывает map-reduce между вызовами модели.
  - При загрузке API reaper переводит `running` в `interrupted`. (user, R3)
- D4 — reviewer-core? → Без изменений. Каждый кейс вызывает `reviewPullRequest` только с `systemPrompt`, `model`, `diff`, `llm`, `strategy`, `skills`, `prDescription` и `task`. Repo-intel, intent, specs и callers не передаются. Проверка диапазона (AC-13, AC-45) делается через `groundFindings` на синтетической находке. (user, R4)
- D5 — `agent_runs`? → Ничего туда не пишется. AC-63 доказывает `.it`-тест. (user, R5)
- D6 — Контракты? → Меняются обе копии `@devdigest/shared`, сначала серверная. Parity вариант A: строки, уже записанные в `server/.shared-parity-known.json`, не трогаются, новые импорты идут отдельными строками. Baseline не меняется. (user, R6)
- D7 — Где математика метрик? → Только в server domain. История отдаёт headline, previous, дельты в pp, тренд с `dataset_changed` и `last_known_cost_usd`. Compare отдаёт `GET /eval-runs/compare?old=&new=`. (user, R7)
- D8 — Структура клиента?
  - Хуки в `client/src/lib/hooks/eval.ts`.
  - Общие компоненты в `client/src/components/eval-case-editor/`, `client/src/components/eval-run/` и `client/src/components/confirm-dialog/`.
  - Действие на карточке: `FindingCard/_components/EvalCaseAction/`. Таб: `AgentEditor/_components/EvalsTab/`.
  - Страницы `client/src/app/eval/page.tsx` и `client/src/app/eval/agents/[id]/page.tsx` с route-local компонентами.
  - Расширения kit: `Modal` с `trapFocus`, действия в toast, null и маркеры в `LineChart`/`Sparkline`. `line-diff` переезжает в `client/src/lib/`.
  - Весь `eval.json` пишется рано, одной задачей (T5). (user, R8)
- D9 — Тесты? → Герметичные unit-тесты для domain и use cases. `.it` для миграций, маршрутов, AC-63, reaper и AC-21. Настоящий 429 проверяется на голом `Fastify()`. RTL-тесты используют настоящие хуки и подменённый `fetch`. Название каждого теста начинается с `SPEC-05 AC-n`. e2e-флоу и seed не добавляются. Реализаторы пишут тесты в своих задачах, `test-writer` закрывает только строки "no test" из отчёта plan-verifier. (user, R9)
- D10 — Execution mode → multi-agent, волны W1–W5, не больше 5 implementers одновременно, затем `architecture-reviewer` и `plan-verifier`. (user)
- D11 — Модель implementers → `sonnet` для всех задач, включая T4 (скоринг) и T13 (исполнитель). (user)
- D12 — Как один кейс опознаётся в двух прогонах? → По `included_cases[position].case_id` (замороженный uuid без FK, удаление кейса его не стирает). Результат прогона связан с позицией через `eval_run_results.position`. (default, not confirmed; деталь реализации от планировщика)
- D13 — Что хранит `included_cases`? → Полные замороженные копии на момент старта: `{ case_id, name, type, expectations, input_diff, input_meta, input_fingerprint }`. Так правка или удаление кейса после старта не влияет на прогон (AC-57). Тяжёлые колонки `included_cases` и `config_snapshot` списки не читают. (default, not confirmed)
- D14 — Формат Expected output → JSON-массив ожиданий; это же `EvalCase.expected_output`. Сообщение 422 по AC-44 имеет вид `Expectation 2: end_line must be ≥ start_line`, позиция считается с 1. (default, not confirmed)
- D15 — Где проверять тело PUT? → Zod-схема `EvalCaseInput` пропускает `expected_output: unknown` и `name: string`. Схему ожиданий, пустое имя (сообщение `Case name must not be empty`) и диапазон проверяет сервис, иначе обработчик ответит общим "Request validation failed" без позиции (`server/src/app.ts:140-148`). (default, checked by main session 2026-12-12)
- D16 — Идемпотентность → `POST /eval-runs/:id/cancel` для нетерминального прогона отменяет его. Для уже терминального возвращает 200 с текущим состоянием. `POST /eval-cases/:id/confirm` для уже активного кейса возвращает 200 без изменений. (default, checked by main session 2026-12-12)
- D17 — Ревью без агента в `POST /findings/:id/eval-case` → 404 `not_found`, как в AC-149. Из UI это недостижимо (AC-2). (default, not confirmed)
- D18 — Порядок списка (AC-23) → `created_at DESC, id DESC`. Порядок прогона (AC-62) → `created_at ASC, id ASC`. (default, not confirmed)
- D19 — Toast и inline (AC-141, AC-150)
  - `MutationCache` получает `meta.skipToast?: (err) => boolean` (`client/src/lib/providers.tsx`).
  - eval-мутации глушат глобальный toast для 4xx и для `config_error` и показывают сообщение inline.
  - Исключение: 404 у `useCreateEvalCase` идёт глобальным toast с сообщением конверта (AC-150).
  - Остальные мутации приложения ведут себя как раньше.
  - Это меняет задокументированное правило `client/CLAUDE.md:31` ("mutations always toast"), поэтому T3 обновляет эту строку: мутации показывают toast, если `meta.skipToast` не вернул `true`. evals на `client/CLAUDE.md` нет (проверено grep по `evals/`). (default, confirmed by main session 2026-12-12)
- D20 — Toast с действиями → `toast(message, kind, { actions })`. При наличии действий toast живёт 8 с, и таймер стоит на паузе, пока toast под курсором или в нём фокус (WCAG 2.2.1, иначе Undo исчезает, пока пользователь до него добирается с клавиатуры). Клик по действию выполняет его и закрывает toast. (default, confirmed by main session 2026-12-12)
- D21 — AC-3 → у кнопки `aria-disabled="true"`, `aria-describedby` указывает на текст подсказки, тот же текст в `title`, клик ничего не делает. Кнопка остаётся фокусируемой. В полёте (AC-15) кнопка честно `disabled` с `loading`. (default, not confirmed)
- D22 — Уже существующие строки → подпись таба берётся из `agents.editor.tabs.evals` (`client/messages/en/agents.json:50`), подпись пункта меню из `shell.nav.eval` (`client/messages/en/shell.json:24`). Новые строки идут только в `eval.json`. (default, not confirmed)
- D23 — Владение `client/messages/en/eval.json`:
  - T5 пишет полный каталог ключей (см. T5).
  - Дальше ключи только добавляются, и в каждой волне файл трогает одна задача: в W3 это T7, в W4 только T10, в W5 T14.
  - T9, T11 и T12 используют только ключи T5. Если ключа нет, задача сообщает об этом, а не правит файл. (default, not confirmed)
- D24 — Агрегаты прогона → `duration_ms` = сумма длительностей кейсов, `cost_usd` = сумма известных стоимостей или `null`. Reviewed-метрики считаются всегда (null только при нулевом знаменателе). UI показывает их при `pairs_reviewed > 0`. (default, not confirmed)
- D25 — Где проверяется AC-108? → Сервер отдаёт `case_changed: boolean` для каждого результата: кейс удалён или его живые ожидания отличаются от замороженных в canonical JSON. (default, not confirmed)
- D26 — Снимок конфигурации → `{ agent_version, provider, model, strategy: agent.strategy ?? 'single-pass', system_prompt, skills: [{ name, version, text }] }`. Скиллы берутся из `container.skillsForAgent.forAgent` в порядке связей, `text` = текст prompt-блока. (default, checked by main session 2026-12-12)
- D27 — Task line → `Review pull request "<frozen title>". ` плюс та же инструкция, что в `reviews/helpers.ts:94-103`, без номера и автора. Совпадение текста инструкции стережёт parity-тест. (default, not confirmed)
- D28 — Порядок проверок `POST /findings/:id/eval-case`:
  1. finding не найден или чужой → 404;
  2. находка не решена → 422;
  3. агента нет → 404;
  4. кейс уже есть → 409 с `details.case_id`;
  5. пустой diff → 422;
  6. место находки вне diff → 422.

  Порядок проверок `POST /agents/:id/eval-runs`:
  1. агент → 404;
  2. case ids → 404 / 422 (draft);
  3. нет активных → 422;
  4. больше 50 → 422;
  5. уже `running` → 409;
  6. ключ провайдера → `config_error`.

  (default, not confirmed)
- D29 — Где лежит вид результатов прогона? → Route-local `client/src/app/eval/agents/[id]/_components/RunResults/`, отдельная задача T12 в W4. Открывается панелью на странице агента, не модалкой. (default, not confirmed)

## Recommendations
- Adopted: R1 (D1), R2 (D2), R3 вариант A (D3), R4 (D4), R5 (D5), R6 вариант A (D6), R7 вариант A с `GET /eval-runs/compare` (D7), R8 (D8), R9 (D9).
- Not adopted (альтернативы из pass 1):
  - одна миграция с ADD и DROP: drizzle-kit спросит "created or renamed?", а у implementer нет TTY;
  - JobRunner для прогона: таймаут 120 с и 2 повтора перезапустили бы весь прогон, а таймаут не отменяет работу (server/INSIGHTS 2026-11-21);
  - запись eval-прогонов в `agent_runs` или RunBus;
  - правки reviewer-core (экспорт `buildLineIndex`, eval-режим промпта);
  - Compare на клиенте;
  - обновление parity-baseline;
  - отдельные per-feature namespaces сообщений.

## Architecture changes

### DB (`server/src/db/schema/eval.ts`, `server/src/db/schema.ts`, migrations 0017 + 0018)
- `eval_cases`, существующие колонки остаются (`owner_kind = 'agent'`, `owner_id = agent_id`), добавляются:
  - `agent_id uuid NOT NULL → agents.id ON DELETE CASCADE`;
  - `type text NOT NULL` (`must_find` | `must_not_flag`), `status text NOT NULL` (`draft` | `active`);
  - `source_finding_id uuid NULL → findings.id ON DELETE SET NULL` с UNIQUE-индексом;
  - `created_at`, `updated_at timestamptz NOT NULL DEFAULT now()`;
  - индекс `(agent_id, created_at, id)`.
- `eval_runs` становится одной строкой на прогон.
  - Добавляются:
    - `workspace_id → workspaces CASCADE`, `agent_id → agents CASCADE`;
    - `status text NOT NULL` (`running` | `done` | `failed` | `cancelled` | `interrupted`), `finished_at`;
    - `cases_total`, `cases_done`;
    - `config_snapshot jsonb`, `config_hash text`, `dataset_fingerprint text`, `included_cases jsonb` (D13);
    - счётчики `cases_passed`, `cases_failed`, `cases_error`, `invalid_citations`, `near_misses`, `unlabelled`, `pairs_total`, `pairs_reviewed` (int, default 0);
    - `reviewed_recall`, `reviewed_precision double precision NULL`.
  - Переиспользуются без переименования: `ran_at` (старт), `recall`, `precision`, `citation_accuracy`, `duration_ms`, `cost_usd`.
  - Индексы: частичный UNIQUE `(agent_id) WHERE status = 'running'`, `(agent_id, ran_at, id)`, `(workspace_id, ran_at)`.
  - 0018 удаляет `case_id`, `actual_output`, `pass`.
- Новая `eval_run_results`:
  - `id`, `run_id → eval_runs CASCADE`, `case_id NULL → eval_cases SET NULL`, `position int`;
  - копии `case_name`, `case_type`, `expectations jsonb`, `input_fingerprint`;
  - `status` (`passed` | `failed` | `error`), `error`;
  - `findings jsonb` (kept), `returned_count`, `dropped_count`, `pairs jsonb`, `unlabelled_count`, `near_miss_count`;
  - `duration_ms`, `cost_usd`, `created_at`;
  - UNIQUE `(run_id, position)`, индекс `(case_id)`.

### Contracts (обе копии: `server/src/vendor/shared/contracts/*` canonical, затем `client/src/vendor/shared/contracts/*`)
- `knowledge.ts`, Eval-секция. Новая отдельная строка `import { FindingCategory, Severity } from './findings.js';`. В секции:
  - `EvalCaseType`, `EvalCaseStatus`, `EvalCaseResultStatus`;
  - `EvalExpectation`: `{ file: string.min(1), start_line: int ≥ 1, end_line: int ≥ 1, category: FindingCategory, must_mention: string.min(1)[], severity?: Severity, title?: string }`;
  - `EvalCasePrMeta`: `{ number, repo_full_name, title, body, head_sha }`;
  - `EvalCaseLastResult`: `{ run_id, ran_at, status, expected, matched, near_misses, duration_ms | null, cost_usd | null }`;
  - `EvalCase` расширен: `expected_output: EvalExpectation[]`, `input_meta: EvalCasePrMeta`, `agent_id`, `type`, `status`, `source_finding_id | null`, `created_at`, `updated_at`, `last_result | null`. `input_files` остаётся `unknown` и хранит список путей;
  - `EvalCaseSummary = EvalCase.omit({ input_diff, input_files, input_meta })`;
  - `EvalRun` пересобран как агрегат прогона:
    - nullable-доли `recall`, `precision`, `citation_accuracy`, `reviewed_recall`, `reviewed_precision`;
    - `cases_passed`, `cases_failed`, `cases_error`, `invalid_citations`, `near_misses`, `unlabelled`, `pairs_total`, `pairs_reviewed`;
    - `duration_ms | null`, `cost_usd | null`.
  - `EvalPerTrace` можно оставить, на него ничего не ссылается.
- `eval-ci.ts`, Eval-секция. Новая отдельная строка: `import { EvalCase, EvalCaseType, EvalCaseResultStatus, EvalExpectation, Provider as EvalProvider, ReviewStrategy as EvalStrategy } from './knowledge.js';`. Строку 3 не трогать, она drift. В секции:
  - `EvalCaseInput` сужен до `{ name: string, notes: string | null, expected_output: unknown }` (D15);
  - `EvalCaseConflict`: `{ case_id }` (details у 409);
  - `EvalRunStatus`;
  - `EvalSkillSnapshot`: `{ name, version, text }`;
  - `EvalConfigSnapshot`: `{ agent_version, provider: EvalProvider, model, strategy: EvalStrategy, system_prompt, skills }`;
  - `EvalRunRecord` пересобран: `{ id, agent_id, agent_name?, status, ran_at, finished_at | null, cases_total, cases_done, agent_version, model, config_hash, dataset_fingerprint, metrics: EvalRun }`;
  - `EvalPairKind` (`match` | `violation` | `near_miss`), `EvalPairVerdict` (`wrong_issue` | `actually_correct`);
  - `EvalPair`: `{ kind, expectation_index, finding_index, verdict | null }`;
  - `EvalCaseResult`: `{ id, position, case_id | null, case_name, case_type, expectations, status, error | null, findings: Finding[], returned_count, dropped_count, pairs, unlabelled_count, near_miss_count, duration_ms | null, cost_usd | null, case_changed }`;
  - `EvalRunDetail = EvalRunRecord + { config_snapshot, results }`;
  - `EvalRunStartBody`: `{ case_ids?: uuid[].min(1) }`;
  - `EvalVerdictBody`: `{ result_id: uuid, pair_index: int ≥ 0, verdict: EvalPairVerdict | null }`;
  - `EvalDeltas`: `{ recall, precision, citation_accuracy, pass_rate }`, все в pp, nullable;
  - `EvalTrendPoint` пересобран: `{ run_id, ran_at, agent_version, recall, precision, citation_accuracy, pass_rate, cost_usd, dataset_fingerprint, dataset_changed }`, метрики nullable;
  - `EvalRunHistory`: `{ runs, headline | null, previous | null, deltas | null, trend, last_known_cost_usd | null }`;
  - `EvalDashboardAgent`: `{ agent_id, agent_name, provider, model, headline | null, headline_version | null, headline_ran_at | null, recall_trend: (number | null)[] }` (`headline_version` и `headline_ran_at` добавлены после W4: строке агента на `/eval` нужны «vN · дата» headline-прогона, даже если его нет среди 6 последних, AC-125);
  - `EvalDashboard` пересобран: `{ agents, recent_runs, alert: string | null }`, `alert` всегда `null`;
  - `EvalCaseOutcome`: `passed` | `failed` | `error` | `not_executed`;
  - `EvalCompareSide`, `EvalCompareMetrics` (`old`, `new`, `delta` в pp и USD);
  - `EvalCompare`:
    - `old`, `new` (`EvalRunRecord` + `config_snapshot`);
    - `comparable_cases`, `mechanical`, `reviewed`;
    - `dataset { same, added, removed, edited }`;
    - `config { same, skills_added, skills_removed, skills_changed }`;
    - `flips[]`, `not_comparable[]`.
  - `EvalCompareQuery`: `{ old: uuid, new: uuid }`;
  - легаси `EvalRunResult` удаляется (ссылок нет).
- `review-api.ts`: `FindingRecord` получает `eval_case_id: z.string().nullish()` (AC-21).

### Server module `server/src/modules/eval/`
- `constants.ts`: `EVAL_MAX_CASES_PER_RUN = 50`, `EVAL_RUN_START_RATE_LIMIT = { max: 5, timeWindow: '1 minute' }`, `EVAL_RECENT_RUNS = 6`.
- `domain/`: `types.ts`, `expectations.ts`, `diff.ts`, `scoring.ts`, `metrics.ts`, `hashing.ts`, `snapshot.ts`, `history.ts`, `compare.ts`, `status.ts`, `verdict.ts`, `task.ts` (T4).
- `application/ports.ts` (T6). `application/cases-service.ts` (T8). `application/runs-service.ts` и `application/run-executor.ts` (T13).
- `infrastructure/`: `cases-repository.ts`, `runs-repository.ts`, `unit-of-work.ts`, `mappers.ts` (T6).
- `http/schemas.ts`, `http/cases-routes.ts` (T8), `http/runs-routes.ts` (T13). `routes.ts` регистрирует оба (T8 создаёт, T13 дописывает).
- Маршруты:

| Маршрут | Ответ | Задача |
|---|---|---|
| `POST /findings/:id/eval-case` | 201 `EvalCase`; 404 / 409 / 422 | T8 |
| `GET /agents/:id/eval-cases` | 200 `EvalCaseSummary[]` | T8 |
| `GET /eval-cases/:id` | 200 `EvalCase` | T8 |
| `PUT /eval-cases/:id` | 200 `EvalCase`; 422 | T8 |
| `POST /eval-cases/:id/confirm` | 200 `EvalCase`; 422 | T8 |
| `DELETE /eval-cases/:id` | 204 | T8 |
| `POST /agents/:id/eval-runs` | 202 `EvalRunRecord`; 404 / 409 / 422 / 429 / `config_error`; 5/min | T13 |
| `GET /agents/:id/eval-runs` | 200 `EvalRunHistory` | T13 |
| `GET /eval-runs/compare?old=&new=` | 200 `EvalCompare` | T13 |
| `GET /eval-runs/:id` | 200 `EvalRunDetail` | T13 |
| `POST /eval-runs/:id/cancel` | 200 `EvalRunRecord` | T13 |
| `PUT /eval-runs/:id/verdicts` | 200 `EvalRunDetail`; 422 | T13 |
| `GET /evals/dashboard` | 200 `EvalDashboard` | T13 |

- `server/src/modules/index.ts`: одна новая запись eval (T8).
- `server/src/platform/container.ts` (composition root):
  - T8: `evalCasesStore`, `evalFindingSource` (над `reviewRepo.findingContext` + `getPrFiles` + `getRepo`, с проверкой `pull.workspaceId`), `evalAgentDirectory` (над `agentsRepo`), `evalDiffParser` (обёртка над `parseUnifiedDiff`), `evalCaseLinks` (тип из `reviews/ports.ts`);
  - T13: `evalRunsStore`, `evalUow`, `evalSkillSource` (над `skillsForAgent`), `evalRunsService` (один экземпляр: `background`, in-memory флаг отмены, его же использует reaper).
- `server/src/modules/reviews/`: `ports.ts` (+`EvalCaseLinkReader`), `service.ts` (`reviewsForPull` подмешивает ссылки), `helpers.ts` (`eval_case_id` в DTO) (T8).
- `server/src/app.ts`: блок reaper eval-прогонов сразу после reaper ревью, перед `listen` (T13).

### Client
- kit и инфраструктура (T3):
  - `vendor/ui/kit/Modal.tsx` (`trapFocus`, `aria-labelledby`), новый `vendor/ui/kit/focus-scope.ts` (вынесено из `Drawer.tsx`);
  - `vendor/ui/charts/{LineChart,Sparkline,MetricCard}.tsx`;
  - `vendor/ui/nav.ts` (пункт `eval`);
  - `lib/toast.tsx` (actions), `lib/providers.tsx` (`skipToast`);
  - `lib/line-diff.ts` (перенос из VersionsTab);
  - showcase.
- `lib/hooks/eval.ts` и `messages/en/eval.json` (T5).
- Общие компоненты (T7): `components/eval-case-editor/`, `components/eval-run/` (`EvalStatusLabel`, `EvalKpiCards`, `EvalRunConfirmDialog`, `EvalRunProgress`, `format.ts`), `components/confirm-dialog/`, showcase.
- Страница PR (T9): `FindingCard/_components/EvalCaseAction/`, `FindingCard`, `FindingsPanel`, `DiffTab` (+helpers), `ReviewRunAccordion`.
- Таб Evals (T10): `AgentEditor/constants.ts`, `AgentEditor.tsx`, `AgentEditor/_components/EvalsTab/`.
- `/eval` (T11). Вид результатов `/eval/agents/[id]/_components/RunResults/` (T12). Страница агента `/eval/agents/[id]` (T14).

## Tasks
Общие правила для всех задач:
- Комментарии только JSDoc `/** */`, у функций `@param` и `@returns`, никаких `//`.
- Название каждого нового теста начинается с `SPEC-05 AC-n`.
- Новые нарушения не добавляются ни в один baseline-файл.
- `git diff --stat` в конце показывает только owned paths.

### Phase 1 — Foundations (W1)

#### T1 — Контракты eval в обеих копиях `@devdigest/shared`
- Action:
  1. В `server/src/vendor/shared/contracts/knowledge.ts`:
     - строкой 2 добавить `import { FindingCategory, Severity } from './findings.js';`;
     - в Eval-секции после `EvalOwnerKind` объявить `EvalCaseType`, `EvalCaseStatus`, `EvalCaseResultStatus`, `EvalExpectation`, `EvalCasePrMeta`, `EvalCaseLastResult`;
     - расширить `EvalCase` (типизированные `expected_output` и `input_meta` плюс новые поля, см. Architecture changes) и добавить `EvalCaseSummary`;
     - пересобрать `EvalRun` как агрегат прогона: доли через `z.number().min(0).max(1).nullable()`, счётчики через `z.number().int()`.
     У каждой схемы стоит JSDoc с указанием AC (например, `EvalExpectation` → AC-44).
  2. В `server/src/vendor/shared/contracts/eval-ci.ts`:
     - строки 1–3 не трогать;
     - строкой 4 добавить import из Architecture changes (алиасы `EvalProvider`, `EvalStrategy`, чтобы не задвоить `Provider` серверной строки 3);
     - в Eval-секции пересобрать или добавить все схемы из Architecture changes: `EvalCaseInput`, `EvalCaseConflict`, `EvalRunStatus`, `EvalSkillSnapshot`, `EvalConfigSnapshot`, `EvalRunRecord`, `EvalPairKind`, `EvalPairVerdict`, `EvalPair`, `EvalCaseResult`, `EvalRunDetail`, `EvalRunStartBody`, `EvalVerdictBody`, `EvalDeltas`, `EvalTrendPoint`, `EvalRunHistory`, `EvalDashboardAgent`, `EvalDashboard`, `EvalCaseOutcome`, `EvalCompareSide`, `EvalCompareMetrics`, `EvalCompare`, `EvalCompareQuery`;
     - удалить `EvalRunResult`;
     - JSDoc-шапку секции обновить: маршруты SPEC-05.
  3. В `server/src/vendor/shared/contracts/review-api.ts` добавить в `FindingRecord` поле `eval_case_id: z.string().nullish()` с JSDoc (AC-21).
  4. Повторить шаги 1–3 байт-в-байт в `client/src/vendor/shared/contracts/{knowledge,eval-ci,review-api}.ts`. Строки, которые уже отличаются (строка 3 `eval-ci.ts`, комментарии и `provider` в `knowledge.ts`), остаются как есть.
  5. `server/test/contracts.test.ts:196-216`: фикстуру `EvalRun.parse` переписать под новую форму.
  6. Новый `server/test/eval-contracts.test.ts`:
     - `SPEC-05 AC-94`: `EvalRun` принимает `recall: null` и отвергает 1.2;
     - `SPEC-05 AC-44`: `EvalExpectation` принимает минимальное ожидание и отвергает `category: 'docs'`, `start_line: 0`, пустую строку в `must_mention`;
     - `SPEC-05 AC-21`: `FindingRecord` принимает отсутствие `eval_case_id`, `null` и строку;
     - `EvalRunStartBody` принимает `{}` и `{ case_ids: [uuid] }` и отвергает `{ case_ids: [] }`;
     - `EvalDashboard` принимает `alert: null`.
- Satisfies: AC-21, AC-94 (контракт); обеспечивает все остальные AC, где участвуют эти формы (AC-4…AC-151) · Decisions: D6, D12, D13, D14, D15, D24, D25
- Module: server (shared canonical) + client (shared copy)
- Type: backend
- Skills to use: zod, typescript-expert, onion-architecture, security
- Owned paths:
  - `server/src/vendor/shared/contracts/{knowledge,eval-ci,review-api}.ts`
  - `client/src/vendor/shared/contracts/{knowledge,eval-ci,review-api}.ts`
  - `server/test/contracts.test.ts`
  - `server/test/eval-contracts.test.ts` (new)
- Depends-on: —
- Known gotchas:
  - **Parity baseline.** `server/.shared-parity-known.json` хранит drift `eval-ci.ts` (строка 3 import и `provider` у `ConformanceInput`) и `knowledge.ts` (комментарии, `AgentVersionConfig`). Эти строки нельзя менять ни в одной копии. Любое новое отличие провалит parity. Новые импорты идут отдельной строкой; повторный import `Provider` без алиаса даст TS2300 в серверной копии (client/INSIGHTS 2026-11-25).
  - **Порядок объявлений.** `Provider` и `ReviewStrategy` объявлены в `knowledge.ts:163,170`, ниже Eval-секции (строка 49). Поэтому `EvalConfigSnapshot` живёт в `eval-ci.ts`, а не в `knowledge.ts`, иначе на runtime будет TDZ ReferenceError.
  - **Без циклов.** `findings.ts` импортирует только `zod`, поэтому импорт из `knowledge.ts` в `findings.js` безопасен. Не импортировать `eval-ci.ts` из `knowledge.ts`.
  - **CRLF.** Все шесть файлов контрактов в рабочем дереве с CRLF. Править через Edit, после правок смотреть `git diff --stat` (server/INSIGHTS 2026-12-02, client/INSIGHTS 2026-12-05).
  - **Фикстуры в `server/test` не проходят typecheck** (server/INSIGHTS 2026-12-08). Найти все фикстуры `EvalRun`/`EvalDashboard` через `grep -rn "EvalRun\|EvalDashboard\|EvalTrendPoint" server/test`.
  - **MCP.** `mcp/src/infrastructure/api-views.ts:226` проверяет `Fits<FindingRecord, FindingView>`. Новое nullish-поле совместимо, но typecheck mcp обязателен.
- Acceptance:
  - `cd server && pnpm exec vitest run test/eval-contracts.test.ts test/contracts.test.ts`: зелёный. Доказывает AC-21 (контракт) и AC-94 (контракт).
  - `cd server && pnpm typecheck`; `cd client && pnpm typecheck`; `cd mcp && npm run typecheck`; `cd reviewer-core && npm run typecheck`: 0 ошибок.
  - Из корня `node .claude/skills/onion-architecture/scripts/check-shared-parity.mjs`: без нового drift. `git diff --stat server/.shared-parity-known.json server/.dependency-cruiser-known-violations.json server/.onion-conventions-known.json` пуст.
  - `grep -rn "EvalRunResult" server/src client/src mcp/src` ничего не находит.
  - `git diff --stat` только по owned paths.

#### T2 — Схема БД и миграции 0017 (add-only) и 0018 (drop-only)
- Action:
  1. **Шаг ADD.** В `server/src/db/schema/eval.ts`:
     - импортировать `agents` из `./agents` и `findings` из `./reviews`, без расширения `.js`, как у соседних импортов;
     - добавить в `evalCases` и `evalRuns` новые колонки и индексы из Architecture changes;
     - объявить новую таблицу `evalRunResults`;
     - пока **ничего не удалять**: `caseId`, `actualOutput`, `pass` остаются;
     - частичный UNIQUE: `uniqueIndex('eval_runs_one_running_per_agent').on(t.agentId).where(sql\`status = 'running'\`)`.

     В `server/src/db/schema.ts` экспортировать `evalRunResults` и добавить её в объект `schema`, рядом с `evalCases`/`evalRuns` (строки 38, 76-77).
  2. `cd server && pnpm db:generate`. Появляется `src/db/migrations/0017_<name>.sql`, в нём только `CREATE TABLE`, `ALTER TABLE … ADD COLUMN`, `ADD CONSTRAINT` и `CREATE [UNIQUE] INDEX`. Если drizzle-kit задал интерактивный вопрос, остановиться и вернуть отчёт: обходить вопрос нельзя.
  3. **Шаг DROP.** Удалить из `evalRuns` `caseId`, `actualOutput`, `pass`. Если импорт `boolean` больше не используется, убрать его. Снова `pnpm db:generate`, появляется `0018_<name>.sql`, в нём только `DROP COLUMN` (и сопутствующий drop FK-constraint).
  4. Новый `server/test/eval-migration.it.test.ts` (`startPg`, `dockerAvailable`, skip без Docker). Тестовые строки workspace, агента, репо, PR, ревью и находки вставлять прямо в контейнерную БД; `src/db/seed.ts` не трогать. Тесты:
     - колонки на месте: в `eval_runs` нет `case_id`, `actual_output`, `pass`; есть `included_cases`, `config_hash`, счётчики; у `eval_run_results` UNIQUE `(run_id, position)`;
     - `SPEC-05 AC-64`: второй `running` того же агента падает с `23505`; `done` + `running` вставляются; `running` у двух разных агентов вставляются;
     - `SPEC-05 AC-14`: второй кейс с тем же `source_finding_id` падает с `23505`;
     - `SPEC-05 AC-143`: удаление находки даёт `source_finding_id = NULL`, остальное содержимое кейса не меняется;
     - `SPEC-05 AC-142`: удаление агента удаляет его кейсы, прогоны и результаты;
     - `SPEC-05 AC-57` (поддержка): удаление кейса даёт `eval_run_results.case_id = NULL`, строка результата остаётся.
- Satisfies: AC-64, AC-142, AC-143 (уровень БД); обеспечивает AC-14, AC-21, AC-23, AC-26, AC-57, AC-79, AC-109 · Decisions: D1, D12, D13
- Module: server
- Type: backend
- Skills to use: postgresql-table-design, drizzle-orm-patterns, onion-architecture, typescript-expert, security
- Owned paths:
  - `server/src/db/schema/eval.ts`
  - `server/src/db/schema.ts`
  - `server/src/db/migrations/0017_*.sql`, `server/src/db/migrations/0018_*.sql` (new)
  - `server/src/db/migrations/meta/0017_snapshot.json`, `meta/0018_snapshot.json` (new)
  - `server/src/db/migrations/meta/_journal.json` (только дописанные drizzle-kit записи)
  - `server/test/eval-migration.it.test.ts` (new)
- Depends-on: —
- Known gotchas:
  - **Применённые миграции.** Файлы 0000–0016 и их снапшоты не трогать, править SQL руками нельзя. Новые файлы делает только `pnpm db:generate`.
  - **NOT NULL без default.** Он допустим только потому, что зарезервированные eval-таблицы пусты (`schema/eval.ts:7-35`, seed их не заполняет). Если на dev-БД падает `pnpm db:migrate` из-за строк в `eval_runs` или `eval_cases`, ничего не удалять, остановиться и сообщить.
  - **Rename-вопрос drizzle-kit** появляется, только когда в одной генерации у таблицы есть и ADD, и DROP. Поэтому две генерации (D1).
  - **CRLF.** `schema/eval.ts` в рабочем дереве с CRLF, править через Edit.
  - **Логи миграции.** NOTICE `42710 extension "vector" already exists` при `pnpm db:migrate` безвреден (server/INSIGHTS 2026-11-27).
  - **Unique violation.** В тестах проверять по `err.code === '23505'` (и `constraint_name`) (server/INSIGHTS 2026-11-27 drizzle 0.38).
- Acceptance:
  - `cd server && pnpm exec vitest run eval-migration.it` (нужен Docker): зелёный. Доказывает AC-64, AC-142, AC-143 на уровне БД, а также уникальность источника для AC-14. Без Docker файл skipped, и это указывается в отчёте.
  - `grep -ci "drop column" server/src/db/migrations/0017_*.sql` → 0; `grep -ci "add column\|create table\|create index\|create unique index" server/src/db/migrations/0018_*.sql` → 0.
  - `git diff --stat server/src/db/migrations` показывает только изменённый `meta/_journal.json`; остальное — новые файлы 0017/0018.
  - `cd server && pnpm typecheck`; `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'`: зелёный.
  - Onion check без новых нарушений, baseline-файлы не изменены.

#### T3 — Kit и клиентская инфраструктура: Modal trapFocus, toast actions, skipToast, графики, nav, line-diff
- Action:
  1. **Focus scope.** Вынести `useFocusScope` и обработчик Tab/Escape из `client/src/vendor/ui/kit/Drawer.tsx` в новый `client/src/vendor/ui/kit/focus-scope.ts` (без экспорта из barrel). Поведение `Drawer` не меняется, `Drawer.test.tsx` остаётся зелёным.
  2. **Modal.** Новый проп `trapFocus?: boolean` (по умолчанию `false`, существующие модалки не меняются). При `true`:
     - панель `tabIndex={-1}` получает фокус при открытии;
     - Tab и Shift+Tab ходят по кругу внутри;
     - Escape вызывает `onClose`;
     - при размонтировании фокус возвращается открывшему элементу.

     Заголовок получает id через `React.useId`, у `role="dialog"` появляется `aria-labelledby`. Новый `kit/Modal.test.tsx`: `SPEC-05 AC-146` (trap, Escape, возврат фокуса) и проверка, что без `trapFocus` Escape не закрывает.
  3. **Toast.** В `client/src/lib/toast.tsx` добавить `ToastOptions { actions?: { label: string; onClick: () => void }[] }`:
     - сигнатуры `toast(message, kind?, opts?)`, `success(m, opts?)`, `error(m, opts?)`, `info(m, opts?)` и такие же у `notify`;
     - с действиями toast живёт 8000 мс, таймер на паузе, пока на toast hover или focus-within (D20);
     - действия — нативные `<button>`, клик выполняет `onClick` и закрывает toast.

     Новый `client/src/lib/toast.test.tsx`: `SPEC-05 AC-5` (оба действия видны, клик вызывает колбэк и убирает toast). Стили только через CSS-переменные.
  4. **skipToast.** В `client/src/lib/providers.tsx` расширить `mutationMeta`: `skipToast?: (err: unknown) => boolean`. `MutationCache.onError` не показывает toast, если `skipToast` вернул `true` (D19). Обновить правило Error UX в `client/CLAUDE.md:31` и комментарий над `MutationCache` в `providers.tsx`: мутации показывают toast, если `meta.skipToast` не вернул `true`. Новый `client/src/lib/providers.test.tsx`: `SPEC-05 AC-141, AC-150` (`skipToast` глушит toast; без него toast показывает `err.message` из конверта). Рендерится настоящий `<Providers>` с крошечным компонентом на `useMutation` (client/INSIGHTS 2026-12-05).
  5. **LineChart.**
     - `ChartSeries.data: (number | null)[]`, null остаётся разрывом, никакого `?? 0`;
     - серия из одной точки видна (точка);
     - новые пропы `markers?: { index: number; label: string }[]` и `ariaLabel?: string`;
     - маркеры рисуются HTML-слоем поверх графика: `<span role="img" aria-label={label}>` с видимым глифом, позиция `left = index / (n − 1)`. В jsdom `ResponsiveContainer` имеет нулевой размер, а HTML-слой виден и тестируется.

     Новый `charts/LineChart.test.tsx`: `SPEC-05 AC-131, AC-132`.
  6. **Sparkline.** `data: (number | null)[]`: null пропускаются, одна точка рисуется без NaN в `d`, все null дают `null`. Новый `charts/Sparkline.test.tsx`: `SPEC-05 AC-126`.
  7. **MetricCard.** `trend?: (number | null)[]`, новые опциональные `deltaText?: string` (готовая строка вида "+3.0 pp", стрелка по знаку `delta`) и `footer?: React.ReactNode`. Старые вызовы работают как раньше.
  8. **Nav.** В `client/src/vendor/ui/nav.ts`, в группе SKILLS LAB, после `conventions` добавить `{ key: "eval", label: "Eval Dashboard", icon: "FlaskConical", href: "/eval" }`. Подпись приходит из `shell.nav.eval` через `ShellContext.navLabel`. Новый `client/src/components/app-shell/helpers.test.ts`:
     - `SPEC-05 AC-124`: `activeKeyFor("/eval")` и `activeKeyFor("/eval/agents/x")` возвращают `"eval"`, `activeKeyFor("/agents/x")` возвращает `"agents"`;
     - `SPEC-05 AC-123`: в SKILLS LAB пункт `eval` стоит сразу после `conventions` и ведёт на `/eval`.
  9. **line-diff.** Перенести `client/src/app/skills/[id]/_components/SkillEditorView/_components/VersionsTab/line-diff.ts` и его тест в `client/src/lib/line-diff.ts` и `client/src/lib/line-diff.test.ts`. Поправить импорты в `VersionsTab/_components/VersionDiff/VersionDiff.tsx` и `VersionDiff/styles.ts`. Добавить тест `SPEC-05 AC-120`: diff двух многострочных промптов даёт ожидаемые add/del строки.
  10. **Showcase.** В `client/src/components/showcase/Showcase.tsx` добавить примеры: `LineChart` с null и маркером, `Sparkline` с одной точкой и null, `MetricCard` с `deltaText`, `Modal` с `trapFocus`.
- Satisfies: AC-5, AC-123, AC-124, AC-126, AC-131, AC-132, AC-146, AC-150 (инфраструктура); обеспечивает AC-120, AC-130, AC-141 · Decisions: D8, D19, D20, D22
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - `client/src/vendor/ui/kit/{Modal.tsx,Drawer.tsx,focus-scope.ts,Modal.test.tsx}`
  - `client/src/vendor/ui/charts/{LineChart.tsx,Sparkline.tsx,MetricCard.tsx,LineChart.test.tsx,Sparkline.test.tsx}`
  - `client/src/vendor/ui/nav.ts`
  - `client/src/lib/{toast.tsx,toast.test.tsx,providers.tsx,providers.test.tsx,line-diff.ts,line-diff.test.ts}`
  - `client/CLAUDE.md` (только строка правила Error UX, D19)
  - `client/src/components/app-shell/helpers.test.ts` (new)
  - `client/src/app/skills/[id]/_components/SkillEditorView/_components/VersionsTab/{line-diff.ts,line-diff.test.ts}` (удаление)
  - `client/src/app/skills/[id]/_components/SkillEditorView/_components/VersionsTab/_components/VersionDiff/{VersionDiff.tsx,styles.ts}`
  - `client/src/components/showcase/Showcase.tsx`
- Depends-on: —
- Known gotchas:
  - **CRLF.** `lib/toast.tsx` и `kit/Modal.tsx` с CRLF, править через Edit (client/INSIGHTS 2026-12-05).
  - **`Drawer.trapFocus` уже используется** (Project Context preview). Выносить логику без изменения поведения: `Drawer.test.tsx` — регрессионная сетка.
  - **Модалки внутри модалок.** `RunTraceDrawer` открывает `Modal` внутри `Drawer` (client/INSIGHTS 2026-12-05 Project Context). Значение `trapFocus` по умолчанию `false`, существующие модалки не трогать.
  - **Иконки.** `Icon` — это map: `<Icon.ChevronDown />`, а не `<Icon name=… />`. `ChevronUp` нет (client/INSIGHTS 2026-11-29, 2026-12-05). Имя `FlaskConical` есть в icons.
  - **Toast на 4 с.** В тестах с действиями использовать `vi.useFakeTimers({ shouldAdvanceTime: true })` (client/INSIGHTS 2026-12-05).
  - **Фильтр vitest.** Папки `[id]` ломают фильтр по пути, фильтровать по имени файла.
  - **Showcase.** Smoke-тест монтирует `Gallery` без провайдеров (client/INSIGHTS 2026-12-05 showcase). Новые примеры не должны требовать `QueryClient` или `NextIntl`.
- Acceptance:
  - `cd client && pnpm exec vitest run Modal.test Drawer.test toast.test providers.test LineChart.test Sparkline.test helpers.test line-diff VersionsTab`: зелёный. Доказывает AC-5 (toast), AC-123, AC-124, AC-126 (Sparkline), AC-131, AC-132 (LineChart), AC-146 (Modal), AC-141 и AC-150 (skipToast), AC-120 (line-diff).
  - `cd client && pnpm test` (включая `src/test/smoke.test.tsx`) и `cd client && pnpm typecheck`: зелёные.
  - `grep -rn "line-diff" client/src --include=*.ts --include=*.tsx`: импорты только из `lib/line-diff`.
  - `git diff --stat` только по owned paths.

### Phase 2 — Domain and client data layer (W2)

#### T4 — Eval domain: ожидания, diff, скорер, метрики, хеши, история, compare, статусы
- Action: создать чистые модули в `server/src/modules/eval/domain/` и `server/src/modules/eval/constants.ts`. Все функции синхронные и детерминированные. Нет I/O, нет `Date.now()`, `new Date()`, `randomUUID()`, `process.env`. Разрешены импорты `@devdigest/shared` (типы и схемы), `groundFindings` из `@devdigest/reviewer-core` и `createHash` из `node:crypto`.
  1. `constants.ts`: `EVAL_MAX_CASES_PER_RUN = 50`, `EVAL_RUN_START_RATE_LIMIT = { max: 5, timeWindow: '1 minute' }`, `EVAL_RECENT_RUNS = 6`.
  2. `domain/types.ts`: доменные типы ввода и чтения: `SourceFinding`, `FrozenCase` (D13), `ScoredCase`, `ResultForMetrics`, `RunForHistory`, `CompareRunInput`, `AgentForSnapshot`, `SkillForSnapshot`. По server/INSIGHTS 2026-12-03 типы живут в domain, а `application/ports.ts` их реэкспортирует.
  3. `domain/expectations.ts`:
     - `parseExpectations(raw: unknown)` → `{ ok: true; value: EvalExpectation[] } | { ok: false; message: string }`. Проверяет массив длиной ≥ 1 и каждое ожидание по схеме AC-44. `end_line` по умолчанию равен `start_line` и проверяется на ≥ `start_line`. Сообщение называет позицию с 1 (D14);
     - `expectationFromFinding(f)` (AC-9): `start = min`, `end = max`;
     - `mustMentionFrom(title, rationale, suggestion)` (AC-10): спаны между парой одиночных обратных кавычек, trim, без пустых, дедуп без учёта регистра, порядок первого появления;
     - `caseKindFor(decision)` (AC-4, AC-6): accepted → `must_find`/`active`, dismissed → `must_not_flag`/`draft`.
  4. `domain/diff.ts`:
     - `assembleCaseDiff(files: { path; patch | null }[])`: тот же формат, что `reviews/diff-loader.ts:33-44` (`diff --git a/p b/p`, `--- a/p`, `+++ b/p`, patch), файлы с пустым патчем пропускаются, без файлов результат `''` (AC-8, AC-12);
     - `locationInDiff(diff: UnifiedDiff, loc)`: `groundFindings([synthetic], diff).kept.length === 1` с `kind: 'finding'` (AC-13, AC-45);
     - `firstExpectationOutsideDiff(diff, expectations)` → позиция с 1 или `null`.
  5. `domain/scoring.ts`:
     - `findingMatches(exp, f)`: 4 условия AC-83, подстроки без учёта регистра, литерально, без RegExp;
     - `scoreCase({ type, expectations, kept })` → `{ pairs: EvalPair[] (verdict null), status, unlabelled_count, near_miss_count }`:
       - жадное сопоставление один к одному (AC-84);
       - near-miss (AC-85): первая свободная находка, которая пересекается по файлу и строкам, но не прошла категорию или must_mention;
       - unlabelled (AC-86);
       - passed/failed (AC-87, AC-88);
       - для `must_not_flag` вид пары `violation`.
  6. `domain/metrics.ts`:
     - `aggregateRun(results: ResultForMetrics[])` → `EvalRun`:
       - recall (AC-89), precision (AC-90);
       - citation accuracy = Σ kept / Σ returned (AC-91), invalid citations = Σ dropped (AC-92), только по scored-кейсам (AC-93);
       - null при нулевом знаменателе (AC-94);
       - стоимость = сумма известных или null (AC-95), длительность = сумма (D24);
       - reviewed recall и precision по правилу "same issue" (AC-102, AC-103), `pairs_total`, `pairs_reviewed`;
     - `passRate(metrics)` → `p / s` или null.
  7. `domain/hashing.ts`:
     - `canonicalJson` с сортировкой ключей;
     - `sha256Hex`;
     - `configHash(snapshot)` (AC-59);
     - `inputFingerprint({ type, expectations, input_diff, input_meta })`;
     - `datasetFingerprint(cases)` по `case_id`, `type`, `expectations`, `input_diff`, `input_meta` в порядке прогона (AC-60). Имя и notes в нём не участвуют.
  8. `domain/snapshot.ts`: `buildConfigSnapshot(agent, skills)` → `EvalConfigSnapshot` (AC-58, D26).
  9. `domain/history.ts`:
     - `pickHeadline(runs)`: самый поздний `done`, одиночные прогоны включены (AC-33);
     - `previousHeadline`;
     - `deltasPp(cur, prev)`: recall, precision, citation, pass rate в pp, null если хоть одна сторона null;
     - `trendPoints(doneRunsChrono)` с `dataset_changed` относительно предыдущей точки (AC-131, AC-132);
     - `lastKnownCost(runsNewestFirst)` (AC-53);
     - `caseLastResultCounts(result)` (AC-27): expected = число ожиданий, matched = match или violation, near_misses.
  10. `domain/compare.ts`:
      - `compareRuns(old, new)`:
        - сопоставимые кейсы = `case_id`, которые есть в обоих `included_cases` и scored в обоих (AC-117);
        - механические и reviewed-метрики и стоимость обеих сторон только по ним (AC-116, AC-118);
        - dataset `{ same, added, removed, edited }` по `included_cases` и `input_fingerprint` (AC-119);
        - skills added, removed, changed между снимками (AC-121);
        - `config.same` по хешам (AC-120);
        - flips (AC-122);
        - not comparable со статусом `not_executed`, если результата нет (AC-151).
      - `caseChanged(frozenExpectations, liveExpectations | undefined)` (AC-108, D25).
  11. `domain/status.ts`: `finalStatus(results)`: `done`, если есть scored, иначе `failed` (AC-77, AC-78); `isTerminalRunStatus`.
  12. `domain/verdict.ts`: `applyVerdict(pairs, index, verdict)`: `wrong_issue` только для match и violation, `actually_correct` только для near_miss, `null` снимает вердикт. Ошибка возвращается строкой для 422 (AC-99, AC-100).
  13. `domain/task.ts`: `evalTaskLine(title)`, D27 (AC-61).
  14. Тесты, все с префиксом `SPEC-05`:
      - `server/test/eval-domain-expectations.test.ts` (S-dom-expect): AC-4, AC-6, AC-9, AC-10 (спаны, trim, пустые, дедуп `Foo`/`foo`, порядок), AC-44 (каждое правило схемы и текст `Expectation 2: …`);
      - `server/test/eval-domain-diff.test.ts` (S-dom-diff):
        - AC-8: формат совпадает с `diffFromPrFiles` на тех же файлах; тест собирает обе строки, импорт `diff-loader` в тесте разрешён;
        - AC-12: все патчи пустые дают `''`;
        - AC-13, AC-45: файл вне diff, строки вне hunk, пересечение с одной строкой hunk;
      - `server/test/eval-domain-scoring.test.ts` (S-dom-score):
        - AC-81: dropped в скорер не попадают;
        - AC-82: `scoreCase` синхронный, `globalThis.fetch` подменён бросающей заглушкой и не вызван;
        - AC-83…AC-88: каждое условие и граница пересечения;
        - edge "две находки на одно ожидание" и "одна находка на два ожидания";
        - AC-97: повтор даёт глубоко равный результат;
      - `server/test/eval-domain-metrics.test.ts` (S-dom-metrics): AC-89…AC-95, AC-97; AC-101 (вердикты не меняют механические поля); AC-102, AC-103 (числовые примеры из спеки);
      - `server/test/eval-domain-hashing.test.ts` (S-dom-hash): AC-58 (форма снимка и default strategy), AC-59 (стабильность, смена каждого поля меняет хеш), AC-60 (имя и notes не влияют, id, type, ожидания и вход влияют);
      - `server/test/eval-domain-history.test.ts` (S-dom-history): AC-33 (headline игнорирует cancelled, interrupted, failed; дельты pp; pass rate p/s), AC-53 (`lastKnownCost`), AC-131, AC-132;
      - `server/test/eval-domain-compare.test.ts` (S-dom-compare): AC-108, AC-116…AC-119, AC-121, AC-122, AC-151 (включая "одиночный прогон против полного" и "error в одном прогоне");
      - `server/test/eval-domain-status.test.ts` (S-dom-status): AC-77, AC-78;
      - `server/test/eval-domain-verdict.test.ts` (S-dom-verdict): AC-99, AC-100;
      - `server/test/eval-domain-task.test.ts` (S-dom-task): AC-61. `evalTaskLine("T")` начинается с `Review pull request "T". `, а инструкция дословно совпадает с хвостом `taskLine` из `reviews/helpers.ts`; тест импортирует обе функции.
- Satisfies: AC-4, AC-6, AC-8, AC-9, AC-10, AC-12, AC-13, AC-33, AC-44, AC-45, AC-53, AC-58, AC-59, AC-60, AC-61, AC-77, AC-78, AC-81…AC-95, AC-97, AC-99, AC-101, AC-102, AC-103, AC-108, AC-116…AC-119, AC-121, AC-122, AC-131, AC-132, AC-151 (логика) · Decisions: D2, D4, D7, D12, D14, D24, D25, D26, D27
- Module: server
- Type: backend
- Skills to use: onion-architecture, zod, typescript-expert, security
- Owned paths:
  - `server/src/modules/eval/constants.ts` (new)
  - `server/src/modules/eval/domain/**` (new)
  - `server/test/eval-domain-*.test.ts` (new)
- Depends-on: T1
- Known gotchas:
  - **Кольцо domain.** Оно не импортирует `ports.ts`, `application/`, `infrastructure/`, `src/adapters/`, `src/db/` (server/INSIGHTS 2026-12-03). `parseUnifiedDiff` лежит в adapters, поэтому функции domain принимают уже разобранный `UnifiedDiff`. В тестах diff строится через `parseUnifiedDiff` (тестам можно).
  - **Нет ambient I/O.** `core-no-ambient-io` ловит `Date.now()`, `new Date()`, `randomUUID()`, `process.env`. Время и id приходят аргументами.
  - **Полнофайловые kinds.** `groundFindings` пропускает `secret_leak`, `lethal_trifecta`, `phantom`, `hook` по одному лишь файлу (`grounding.ts:16,66-69`). Синтетическая находка для проверки диапазона всегда `kind: 'finding'`.
  - **must_mention и ReDoS.** Термины проверяются только как литеральные подстроки (`toLowerCase().includes`), без RegExp. Извлекать спаны простым сканированием или RegExp без вложенных квантификаторов. Не писать `[ \t]*(.*)$` (server/INSIGHTS 2026-11-27).
  - **Порядок.** Ожидания идут в сохранённом порядке, находки в порядке вывода модели. Сортировка запрещена (AC-84).
  - **CRLF.** Новые файлы писать с LF через Write.
- Acceptance:
  - `cd server && pnpm exec vitest run test/eval-domain`: все `eval-domain-*.test.ts` зелёные. Доказывает AC перечисленные в Satisfies (см. Testing).
  - `cd server && pnpm typecheck`: 0 ошибок.
  - Onion check без новых нарушений, baseline-файлы не изменены. Доказывает AC-82: кольцо domain не видит adapters и сеть.
  - `grep -rn "SPEC-05 AC-" server/test/eval-domain-*.test.ts` покрывает все AC из Satisfies.
  - `git diff --stat` только по owned paths.

#### T5 — Клиент: хуки `lib/hooks/eval.ts` и каталог `messages/en/eval.json`
- Action:
  1. `client/src/lib/hooks/eval.ts`, JSDoc-шапка со списком маршрутов.
     - Ключи `evalKeys`:
       - `all: ["eval"]`;
       - `cases(agentId)`, `case(id)`, `runs(agentId)`, `run(id)`;
       - `dashboard()`, `compare(oldId, newId)`.
     - Запросы:
       - `useEvalCases(agentId)` → `GET /agents/:id/eval-cases` (`EvalCaseSummary[]`);
       - `useEvalCase(id | null)` → `GET /eval-cases/:id`, `retry: false`;
       - `useEvalRuns(agentId)` → `GET /agents/:id/eval-runs` (`EvalRunHistory`). `refetchInterval: (q) => q.state.data?.runs.some(r => r.status === "running") ? 3000 : false` (AC-73);
       - `useActiveEvalRun(agentId)` — производная: прогон `running` из истории или null;
       - `useEvalRun(id | null)` → `GET /eval-runs/:id`, 3 с, пока `running`;
       - `useEvalDashboard()` → `GET /evals/dashboard`, 3 с, пока в `recent_runs` есть `running`;
       - `useEvalCompare(oldId, newId)` → `GET /eval-runs/compare?old=&new=`, `enabled`, только когда оба заданы.
     - Мутации:
       - `useCreateEvalCase()` → `POST /findings/:id/eval-case`, onSuccess инвалидирует корень `["reviews"]` и `cases(agent_id)`;
       - `useUpdateEvalCase()` → PUT, `setQueryData(case)`, инвалидирует `cases(agent)`;
       - `useConfirmEvalCase()` → `POST /eval-cases/:id/confirm`;
       - `useDeleteEvalCase()` → DELETE, инвалидирует `["reviews"]` и `cases(agent)`, удаляет `case(id)` (AC-19, AC-29);
       - `useStartEvalRun(agentId)`: `mutate({ caseIds?: string[] })`. Без `caseIds` это `api.post(url)` без тела (AC-54), с одним id — тело `{ case_ids: [id] }` (AC-55). Инвалидирует `runs(agent)`, `cases(agent)`, `dashboard()`;
       - `useCancelEvalRun()` → `POST /eval-runs/:id/cancel`, инвалидирует `runs`, `run`, `dashboard`;
       - `useSetEvalVerdict(runId)` → `PUT /eval-runs/:id/verdicts`, `setQueryData(run(runId))`, инвалидирует `runs(agent)` и `dashboard()`.
     - `meta.skipToast` по D19: у всех eval-мутаций `true` для `ApiError` со статусом 400–499 и для `code === "config_error"`. У `useCreateEvalCase` исключение: 404 не глушится (AC-150).
     - Типы только `import type` из `@devdigest/shared`. В `client/src/lib/hooks/index.ts` добавить `export * from "./eval";`.
  2. `client/messages/en/eval.json`: переписать целиком. Старые ключи нигде не используются (`grep useTranslations("eval")` пуст), их можно реорганизовать. Тексты, которые задаёт спека, писать дословно, счётчики через ICU plural. Каталог (минимум):
     - `common`:
       - `dash` "—";
       - `status.{passed,failed,error,draft,neverRun,notExecuted,running,done,cancelled,interrupted,runFailed}` ("never run", "not executed"…);
       - `type.must_find` "must find", `type.must_not_flag` "must not flag";
       - `metrics.{recall,precision,citationAccuracy,casesPassed,errors,invalidCitations,nearMisses,unlabelled,cost,duration}` ("Citation accuracy", "Cases passed"…);
       - `passRatio` "{passed} / {scored}";
       - `errorCount` "{count, plural, one {# error} other {# errors}}";
       - `deltaPp` "{value} pp";
       - `reviewed` "Reviewed · {reviewed} of {total, plural, one {# pair} other {# pairs}}";
       - `noRunsYet` "No eval runs yet";
       - `progress` "{done} / {total, plural, one {# case} other {# cases}}";
       - `cancelRun` "Cancel", `retry` "Retry", `close` "Close";
       - `runMeta` "v{version} · {model} · cfg {hash}";
       - `datasetMeta` "ds {hash} · {count, plural, one {# case} other {# cases}}";
       - `durationSeconds` "{seconds} s";
       - `settingsApiKeys` "Settings → API Keys";
       - `runInProgress` "A run is in progress".
     - `findingAction`: `turnInto` "Turn into eval case", `decideFirst` "Accept or dismiss this finding first", `inEvalSet` "In eval set", `created` "Eval case created", `open` "Open", `undo` "Undo".
     - `evalsTab`:
       - `metricsTitle`, `casesHeading` "Eval cases";
       - `runAll` "Run all evals";
       - `viewDashboard` "View full dashboard";
       - `loadingCases`, `listError`;
       - `emptyCases` "No eval cases yet. Turn an accepted or dismissed finding on a PR page into an eval case.";
       - `scoringNote` (дословно AC-35);
       - `caseNotFound` "Eval case not found";
       - `moreExpectations` "+{count}";
       - `summaryMustFind` "expected {expected}, matched {matched}";
       - `summaryMustNotFlag` "{expected, plural, one {# location} other {# locations}}, flagged {flagged}";
       - `summaryNearMisses` "{count, plural, one {# near-miss} other {# near-misses}}";
       - `run`, `edit`, `delete`, `runLabel` "Run {name}", `editLabel` "Edit {name}", `deleteLabel` "Delete {name}";
       - `confirmDraftFirst` "Confirm the draft first";
       - `deleteTitle`, `deleteBody`, `deleteConfirm`.
     - `caseEditor`:
       - `title` "Eval case · {name}", `typeLabel`, `nameLabel`, `notesLabel`;
       - `expectedOutput` "Expected output (JSON)", `validJson` "valid JSON", `invalidJson` "invalid JSON";
       - `findingSkeleton` "Finding skeleton";
       - `inputLabel`, `tabs.diff` "Diff", `tabs.prMeta` "PR meta", `pr.{number,repo,title,body,headSha}`;
       - `draftBanner` "Negative case · seeded from a dismissed finding";
       - `confirm` "Confirm", `save` "Save", `runCase` "Run case", `saveFirst` "Save first";
       - `lastResult`, `lastResultCounts` "expected {expected} · matched {matched}";
       - `loading`, `loadError`.
     - `runDialog`: `title` "Run eval", `body` "{count, plural, one {Run # active case} other {Run # active cases}} · at least {count, plural, one {# LLM call} other {# LLM calls}}", `lastCost` "Last eval run cost: {cost}", `confirm` "Run", `cancel` "Cancel".
     - `results`:
       - `title`, `expected`, `actual`, `location` "{file}:{start}–{end}";
       - `nearMissLabel` "location matched, topic did not";
       - `kind.{match,violation,near_miss}`;
       - `unlabelled`, `invalidCitations` (plural);
       - `error`;
       - `wrongIssue` "Wrong issue", `actuallyCorrect` "Actually correct", `undoVerdict` "Undo", `verdict.{wrong_issue,actually_correct}`;
       - `fixCase` "Fix the case";
       - `noPairs`, `loading`, `loadError`.
     - `fixDialog`: `title` "Fix the case", `changed` "The case changed since this run", `setCategory` "Set the expected category to {category}", `addTerm` "Add a must-mention term", `termLabel` "Term", `pickTerm` "Choose a term from the finding", `changeCategory` "Change the expected category", `apply` "Save to case", `skip` "Skip".
     - `history`: `title` "Run history", `columns.{started,status,config,dataset,recall,precision,citation,casesPassed,invalid,nearMisses,errors,cost}`, `select` "Select run started {time}, v{version}", `open` "Open run started {time}", `compare` "Compare".
     - `compare`:
       - `title` "Compare runs", `old` "Old", `new` "New", `delta` "Delta";
       - `mechanical` "Mechanical", `reviewed` "Reviewed", `metricsSwitch`;
       - `sameDataset` "Same dataset", `datasetChanged` "Dataset changed: +{added} / −{removed} / {edited} edited";
       - `sameConfig` "Same configuration", `systemPrompt`;
       - `providerChange`, `modelChange`, `strategyChange` "…: {old} → {new}";
       - `skillsAdded`, `skillsRemoved`, `skillsChanged`, `skillVersionChange` "{name}: v{old} → v{new}";
       - `flips`, `noFlips`, `notComparable` "Not comparable";
       - `comparableCount` (plural), `noComparable` "No case was scored in both runs".
     - `dashboard`:
       - `title` "Eval Dashboard", `agentsHeading`, `recentRuns` "Recent runs";
       - `headlineLine` "v{version} · {date} · {passed}/{scored} pass", `headlineErrors` " · {count, plural, one {# error} other {# errors}}";
       - `noAgents` "No agents yet", `goToAgents` "Go to Agents";
       - `openAgent` "Open eval dashboard of {name}";
       - `loading`, `loadError`;
       - `columns.{agent,started,version,recall,precision,citation,casesPassed,errors,status}`.
     - `agentPage`: `runEval` "Run eval", `agentSelector` "Agent", `trendTitle` "Metric trend", `datasetChanged` "dataset changed", `agentNotFound` "Agent not found", `backToDashboard` "Back to Eval Dashboard", `loading`, `loadError`.
     - `page`: `crumbSkillsLab` "Skills Lab", `crumbEvalDashboard` "Eval Dashboard", `crumbAgents` "Agents".
  3. Тесты:
     - `client/src/lib/hooks/eval.test.ts` (C-hooks):
       - `SPEC-05 AC-54`: Run all — POST без тела и без `content-type`;
       - `AC-55`: тело `{ case_ids: [id] }`;
       - `AC-73`: при `running` повторный GET через 3 с, после `done` опрос прекращается (fake timers с `shouldAdvanceTime`);
       - `AC-19`, `AC-47`: инвалидации (`["reviews", prId]` помечен invalidated после create и delete; после PUT `cases(agent)` invalidated);
       - `AC-141`: `meta.skipToast(new ApiError("x", 422))` → true, для `config_error` → true, для create и 404 → false.
     - `client/src/test/eval-messages.test.ts` (C-msg): `SPEC-05 AC-144` — через `createTranslator` из `next-intl` с настоящим `eval.json` проверить `count` 1 и 2 у `common.progress`, `common.errorCount`, `runDialog.body`, `evalsTab.summaryMustNotFlag` ("1 location" и "2 locations") и дословные тексты AC-35, AC-48, AC-85, AC-108.
- Satisfies: AC-19, AC-47, AC-54, AC-55, AC-73, AC-141, AC-144, AC-150 (данные и строки); обеспечивает все UI AC групп A–G · Decisions: D8, D19, D22, D23
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - `client/src/lib/hooks/eval.ts` (new)
  - `client/src/lib/hooks/eval.test.ts` (new)
  - `client/src/lib/hooks/index.ts`
  - `client/messages/en/eval.json`
  - `client/src/test/eval-messages.test.ts` (new)
- Depends-on: T1
- Known gotchas:
  - **Импорты shared.** Только `import type` из `@devdigest/shared`. Value-импорт ломает Next dev build при зелёных test и typecheck (client/INSIGHTS 2026-11-22).
  - **Fake timers.** Для опроса использовать `vi.useFakeTimers({ shouldAdvanceTime: true })` и `await vi.advanceTimersByTimeAsync(n)` внутри `act` (client/INSIGHTS 2026-12-05).
  - **ICU plural.** Счётчики только через ICU plural с числовым аргументом (client/INSIGHTS 2026-11-29 "1 files").
  - **Ключи кеша.** Корень `["reviews"]` охватывает `["reviews", prId]` (`client/src/lib/hooks/reviews.ts`). Инвалидация по префиксу `{ queryKey: ["reviews"] }`.
  - **Тело Run all.** `api.post(path)` без тела не шлёт `content-type` (`client/src/lib/api.ts:27-31`), иначе Fastify ответит "Body cannot be empty".
  - **CRLF.** `messages/en/eval.json` с CRLF; файл переписывается целиком через Write. После записи проверить, что JSON валиден (`node -e "JSON.parse(require('fs').readFileSync('client/messages/en/eval.json','utf8'))"`).
- Acceptance:
  - `cd client && pnpm exec vitest run hooks/eval eval-messages`: зелёный. Доказывает AC-19, AC-47 (инвалидации), AC-54, AC-55, AC-73, AC-141 (skipToast), AC-144.
  - `cd client && pnpm test` и `cd client && pnpm typecheck`: зелёные.
  - `grep -n '"turnInto"\|"scoringNote"\|"draftBanner"\|"nearMissLabel"\|"datasetChanged"\|"notComparable"' client/messages/en/eval.json` находит все ключи.
  - `git diff --stat` только по owned paths.

### Phase 3 — Persistence and shared UI (W3)

#### T6 — Eval infrastructure: порты, репозитории, unit of work
- Action:
  1. `server/src/modules/eval/application/ports.ts`. Реэкспорт доменных типов из `domain/types.ts` и интерфейсы:
     - `EvalCaseStore`:
       - `listByAgent(ws, agentId)` → `EvalCaseSummary[]`: `created_at DESC, id DESC` (AC-23, D18), с `last_result` (AC-26, AC-27);
       - `get(ws, id)` → `EvalCase | undefined`;
       - `findIdBySourceFinding(ws, findingId)`;
       - `insert(row)`: на `23505` по `source_finding_id` возвращает `{ conflict: existingId }`;
       - `update(ws, id, { name, notes, expected_output, updatedAt })`;
       - `confirm(ws, id, now)`;
       - `delete(ws, id)` → boolean;
       - `activeForRun(ws, agentId)` → `FrozenCaseSource[]`: `created_at ASC, id ASC` (AC-62);
       - `getMany(ws, ids)`;
       - `liveExpectations(ws, caseIds)` → `Map`;
       - `linksByFindingIds(ws, findingIds)` → `Map<findingId, caseId>`.
     - `EvalRunStore`:
       - `hasRunning(ws, agentId)`;
       - `insertRunning(row)`: на `23505` частичного индекса возвращает `{ conflict: true }`;
       - `statusOf(runId)` → статус или `undefined`, если строки нет;
       - `forExecution(runId)` → `{ snapshot, included }`;
       - `getRecord(ws, id)`, `getDetail(ws, id)`: запись, снимок, результаты;
       - `listByAgent(ws, agentId)`: `ran_at DESC, id DESC` (AC-109), без `included_cases` и `config_snapshot`;
       - `listRecent(ws, limit)` с `agent_name`;
       - `listDoneChrono(ws, agentIds)`;
       - `forCompare(ws, oldId, newId)`;
       - `cancelIfRunning(ws, id, now)`;
       - `finalizeIfRunning(runId, status, now)`;
       - `markRunningInterrupted(now)` → число (AC-79).
     - `EvalUnitOfWork.run(work)`, транзакционные операции:
       - `lockRun(runId)` (`SELECT … FOR UPDATE`);
       - `insertResultIfRunning(runId, result)` → boolean;
       - `listResultsForMetrics(runId)`;
       - `writeAggregates(runId, EvalRun, casesDone)`;
       - `setPairs(resultId, pairs)`.
     - Кросс-модульные порты, которые реализует container (T8, T13):
       - `EvalFindingSource.get(ws, findingId)`;
       - `EvalAgentDirectory.get(ws, id)`, `.list(ws)`;
       - `EvalSkillSource.forAgent(ws, agentId)`;
       - `EvalLlmFactory = (provider) => Promise<LLMProvider>`;
       - `EvalDiffParser = (text) => UnifiedDiff`;
       - `Clock = () => Date`;
       - `Background = (task: () => Promise<void>) => void`.
  2. `server/src/modules/eval/infrastructure/`:
     - `cases-repository.ts` (`DrizzleEvalCaseStore`), `runs-repository.ts` (`DrizzleEvalRunStore`), `unit-of-work.ts` (`DrizzleEvalUnitOfWork`), `mappers.ts` (строка → контракт; jsonb проверяется через `safeParse`, ошибка формы — простой `Error`, не `ZodError`).
     - Каждый запрос фильтруется по `workspace_id`; результаты читаются только через join с `eval_runs.workspace_id` (AC-138).
     - `last_result`: `DISTINCT ON (r.case_id)` по `eval_run_results` с join на `eval_runs`, порядок `r.case_id, runs.ran_at DESC, runs.id DESC`. Учитываются только существующие строки результатов, поэтому кейс, до которого прогон не дошёл, не меняет `last_result` (AC-26, S1).
  3. `server/test/eval-store.it.test.ts` (S-store), со своими строками в контейнерной БД:
     - `SPEC-05 AC-23`: порядок и tie-break;
     - `AC-26`, `AC-27`: последний результат берётся из более позднего прогона, который выполнил кейс; поздний cancelled-прогон без результата не меняет его; `never run` = null; счётчики;
     - `AC-14`: `insert` дубля → `{ conflict: id }`;
     - `AC-62`: `activeForRun` идёт от старых к новым, без draft;
     - `AC-109`: `listByAgent` от новых к старым;
     - `AC-79`: `markRunningInterrupted` меняет только `running` и не трогает результаты;
     - `AC-138`: чтения с чужим `workspaceId` возвращают `undefined` и пустые списки;
     - `insertResultIfRunning` после `cancelIfRunning` → false (D3).
- Satisfies: AC-14, AC-23, AC-26, AC-27, AC-62, AC-79, AC-109, AC-138 (хранилище); обеспечивает AC-4…AC-151 серверной стороны · Decisions: D2, D3, D12, D13, D18
- Module: server
- Type: backend
- Skills to use: onion-architecture, drizzle-orm-patterns, postgresql-table-design, zod, typescript-expert, security
- Owned paths:
  - `server/src/modules/eval/application/ports.ts` (new)
  - `server/src/modules/eval/infrastructure/**` (new)
  - `server/test/eval-store.it.test.ts` (new)
- Depends-on: T1, T2, T4
- Known gotchas:
  - **Drizzle-строки** не выходят из репозиториев, маппинг в контракт идёт в `mappers.ts` (server/CLAUDE.md).
  - **ZodError.** Не вызывать `Schema.parse()` для данных из БД: обработчик превратит ZodError в 422 (server/INSIGHTS 2026-11-25).
  - **Unique violation:** `err.code === '23505'` и `constraint_name` на самой ошибке, с fallback на `cause` (server/INSIGHTS 2026-11-27).
  - **Тяжёлые колонки.** `included_cases` и `config_snapshot` содержат diff-ы и промпты. Списки и дашборд их не выбирают. Логи: только id, счётчики и статусы, никогда текст diff, промпта или находок (NFR спеки).
  - **Конкурентная запись агрегатов.** Executor и вердикты пишут в одну строку `eval_runs`. В UoW сначала `lockRun`, затем пересчёт агрегатов по всем результатам прогона через `aggregateRun` из domain.
  - **Без `vi.mock` библиотек** (`tests-fake-own-ports`).
- Acceptance:
  - `cd server && pnpm exec vitest run eval-store.it` (Docker): зелёный. Доказывает AC-14, AC-23, AC-26, AC-27, AC-62, AC-79, AC-109, AC-138 на уровне хранилища.
  - `cd server && pnpm typecheck` и `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'`: зелёные.
  - Onion check без новых нарушений, baseline-файлы не изменены.
  - `git diff --stat` только по owned paths.

#### T7 — Общие eval-компоненты: редактор кейса, статусы, KPI, диалоги запуска и удаления, прогресс
- Action:
  1. `client/src/components/confirm-dialog/` (`ConfirmDialog.tsx`, `index.ts`, `styles.ts`, тест). Пропы `{ title, body, confirmLabel, cancelLabel, onConfirm, onCancel, pending, error }`. Внутри `Modal trapFocus`, ошибка выводится inline (AC-29, AC-141, AC-146).
  2. `client/src/components/eval-run/`:
     - `format.ts`: `formatRatio`, `formatPp`, `formatCost` (`$0.00` для нуля), `shortHash` (6 hex). Для отсутствующего значения возвращают `null`, а компонент рисует `t("common.dash")` (AC-94, AC-95).
     - `EvalStatusLabel`: иконка и текст для статусов кейса (passed, failed, error, draft, never run, not executed) и прогона (running, done, failed, cancelled, interrupted) (AC-145, AC-26).
     - `EvalKpiCards({ history, withTrend })`:
       - Recall, Precision, Citation accuracy с дельтой pp (`MetricCard.deltaText`) и, при `withTrend`, sparkline по `trend`;
       - Cases passed "p / s" с дельтой pass rate в pp;
       - Errors, Invalid citations;
       - без headline: "—" и "No eval runs yet" (AC-33, AC-34, AC-130);
       - при `pairs_reviewed > 0`: reviewed recall и precision с меткой "Reviewed · k of n pairs" (AC-104).
     - `EvalRunConfirmDialog({ agentId, activeCount, lastKnownCostUsd, onClose })`:
       - текст `runDialog.body` и, если цена известна, `runDialog.lastCost` (AC-53);
       - подтверждение вызывает `useStartEvalRun(agentId).mutate({})` без case ids (AC-54);
       - `config_error` → сообщение и `next/link` на `/settings/api-keys` с текстом `common.settingsApiKeys` (AC-66);
       - другие 4xx → сообщение inline (AC-141);
       - `Modal trapFocus` (AC-146).
     - `EvalRunProgress({ run })`: "k / N cases" и кнопка Cancel через `useCancelEvalRun` (AC-73, AC-75).
     - `index.ts`.
  3. `client/src/components/eval-case-editor/` (`EvalCaseEditorModal.tsx`, `helpers.ts`, `styles.ts`, `index.ts`, тест). `EvalCaseEditorModal({ caseId, agentId, onClose })` загружает `useEvalCase(caseId)`.
     - Поля Name, Notes и Expected output (JSON, `Textarea` с `JSON.stringify(expected_output, null, 2)`), тип только меткой (AC-39).
     - Вкладки Diff и PR meta с замороженным входом как plain text (`<pre>`, `white-space: pre-wrap`). PR meta: number, repo, title, body, head SHA (AC-40, AC-147).
     - Индикатор "valid JSON" / "invalid JSON"; Save disabled при невалидном JSON, без изменений и во время сохранения (AC-41, AC-42).
     - "Finding skeleton" дописывает `{ file: "", start_line: 1, end_line: 1, category: "bug", must_mention: [] }` в массив; disabled, пока JSON невалиден или не массив (AC-43).
     - Save → `useUpdateEvalCase`, 422 и другие 4xx inline (AC-44, AC-46, AC-141). После успеха список обновляется через инвалидацию (AC-47).
     - У draft баннер `caseEditor.draftBanner` и Confirm → `useConfirmEvalCase` (AC-48, AC-49).
     - "Run case" → `useStartEvalRun(agentId).mutate({ caseIds: [id] })` (AC-55). Disabled с подсказкой, которая есть и в `title`, и в `aria-describedby`:
       - draft → "Confirm the draft first" (AC-50);
       - несохранённые правки → "Save first" (AC-51);
       - у агента есть `running` (`useActiveEvalRun`) → "A run is in progress" (AC-74).
     - Блок последнего результата: `EvalStatusLabel`, expected и matched, near-miss, длительность, стоимость (AC-52).
     - `Modal trapFocus`, Escape закрывает (AC-146).
  4. `client/src/components/showcase/EvalShowcase.tsx`: группа с собственными провайдерами (`NextIntlClientProvider` с `eval.json`, локальный `QueryClient` с `setQueryData`, заглушка `AppRouterContext`) по образцу `ProjectContextShowcase.tsx`. Регистрируется в `Gallery`/`index.ts`.
  5. Тесты (настоящие хуки, подменённый `fetch`, ключ `${method} ${pathname}${search}`):
     - `components/eval-case-editor/EvalCaseEditorModal.test.tsx` (C-editor): `SPEC-05 AC-39…AC-43, AC-48…AC-52, AC-55, AC-74, AC-141, AC-146, AC-147` (HTML-подобный текст в diff и body виден как текст, а не разметка);
     - `components/eval-run/EvalKpiCards.test.tsx`, `EvalRunConfirmDialog.test.tsx`, `EvalRunProgress.test.tsx`, `EvalStatusLabel.test.tsx`, `format.test.ts` (C-run): `SPEC-05 AC-26, AC-33, AC-34, AC-53, AC-54, AC-66, AC-73, AC-75, AC-94, AC-95, AC-104, AC-130, AC-141, AC-145, AC-146`;
     - `components/confirm-dialog/ConfirmDialog.test.tsx` (C-run): `SPEC-05 AC-29, AC-146`.
- Satisfies: AC-26, AC-29, AC-33, AC-34, AC-39, AC-40, AC-41, AC-42, AC-43, AC-47, AC-48, AC-49, AC-50, AC-51, AC-52, AC-53, AC-54, AC-55, AC-66, AC-73, AC-74, AC-75, AC-94, AC-95, AC-104, AC-130, AC-141, AC-144, AC-145, AC-146, AC-147 · Decisions: D8, D14, D19, D21, D22, D23
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - `client/src/components/eval-case-editor/**` (new)
  - `client/src/components/eval-run/**` (new)
  - `client/src/components/confirm-dialog/**` (new)
  - `client/src/components/showcase/{EvalShowcase.tsx,index.ts}` и место регистрации группы в `Gallery` (`Showcase.tsx`, только строка подключения)
  - `client/messages/en/eval.json` (только добавление ключей; D23)
- Depends-on: T1, T3, T5
- Known gotchas:
  - **Shared-компоненты** не импортируют `app/` (frontend-ui-architecture). Компоненты, которые монтирует showcase, живут в `src/components/<name>/` с barrel (client/INSIGHTS 2026-12-05).
  - **Label in name.** Видимый текст кнопки входит в accessible name (client/INSIGHTS 2026-11-27).
  - **Disabled-подсказки.** У `disabled` кнопки нет hover и фокуса. Подсказку держать в видимом рядом тексте или в `aria-describedby` обёртки и проверять в тестах через `toHaveAccessibleDescription`.
  - **Удерживаемые ответы.** Для проверок "в полёте" ответ держать на promise-шлюзе (client/INSIGHTS 2026-12-05).
  - **Кнопка "Run eval" в шапках не здесь.** Решение, когда её показывать disabled (AC-68), принимают потребители (T10, T14). Диалог получает `activeCount` пропом.
  - **Showcase без провайдеров.** Smoke-тест монтирует `Gallery` без провайдеров, поэтому `EvalShowcase` приносит свои (client/INSIGHTS 2026-12-05).
- Acceptance:
  - `cd client && pnpm exec vitest run EvalCaseEditorModal EvalKpiCards EvalRunConfirmDialog EvalRunProgress EvalStatusLabel eval-run/format ConfirmDialog`: зелёный. Доказывает AC из Satisfies (см. Testing).
  - `cd client && pnpm test` (с smoke) и `cd client && pnpm typecheck`: зелёные.
  - AC-144: `grep -rn "Finding skeleton\|Save first\|Confirm the draft first\|at least" client/src/components --include=*.tsx | grep -v "\.test\."` ничего не находит.
  - `git diff --stat` только по owned paths.

### Phase 4 — Case flows, PR page, Evals tab, overview, run results (W4)

#### T8 — Сервер: кейсы (use cases, маршруты), wiring, `eval_case_id` в находках PR
- Action:
  1. `server/src/modules/eval/application/cases-service.ts`, `EvalCasesService`. Deps: `{ cases: EvalCaseStore, findings: EvalFindingSource, agents: EvalAgentDirectory, parseDiff: EvalDiffParser, now: Clock }`. Методы:
     - `createFromFinding(ws, findingId)` по порядку D28 (AC-4, AC-6, AC-8…AC-14, AC-148, AC-149):
       - замораживает `input_diff = assembleCaseDiff(files)`;
       - `input_meta = { number, repo_full_name, title, body ?? '', head_sha }`;
       - `input_files` = пути;
       - `name = finding.title` (AC-11);
       - `owner_kind = 'agent'`, `owner_id = agent_id`;
       - конфликт → `ConflictError('Eval case already exists', { case_id })`.
     - `list(ws, agentId)`: агент чужой или неизвестен → 404.
     - `get(ws, id)`.
     - `update(ws, id, body)`:
       - имя `trim` непустое, иначе `ValidationError('Case name must not be empty')` (AC-46);
       - `parseExpectations` → `ValidationError(message)` (AC-44);
       - `firstExpectationOutsideDiff(parseDiff(case.input_diff), …)` → `ValidationError('Expectation N: … outside the frozen diff')` (AC-45);
       - тип и вход не меняются.
     - `confirm(ws, id)`: та же проверка содержимого, draft → active (AC-49, D16).
     - `delete(ws, id)` (AC-18, AC-29).
  2. `server/src/modules/eval/http/schemas.ts`: `IdParams` из `modules/_shared/schemas.ts`, схемы ответов из контрактов. `server/src/modules/eval/http/cases-routes.ts`:
     - шесть маршрутов кейсов из Architecture changes;
     - у каждого `params`, `body` и `response` (`201: EvalCase`, `204: z.null()` или эквивалент без тела);
     - `getContext(container, req)` в каждом handler;
     - сервис собирается из getter-ов container.

     `server/src/modules/eval/routes.ts` регистрирует `cases-routes` (T13 добавит `runs-routes`). Запись eval в `server/src/modules/index.ts`.
  3. `server/src/platform/container.ts`: getter-ы `evalCasesStore`, `evalFindingSource`, `evalAgentDirectory`, `evalDiffParser`, `evalCaseLinks`.
     - `evalFindingSource` — object literal над `reviewRepo.findingContext`, `getPrFiles`, `getRepo`. Если `pull.workspaceId !== ws`, возвращает `undefined` (AC-139).
     - `evalCaseLinks` реализует `EvalCaseLinkReader` из `reviews/ports.ts`: `byFindingIds(ws, ids)` через `evalCasesStore.linksByFindingIds`.
  4. `server/src/modules/reviews/`:
     - `ports.ts`: `EvalCaseLinkReader`;
     - `helpers.ts`: `ReviewDtoFinding.eval_case_id?: string | null`, `findingRowToDto(row, evalCaseId?)`, `reviewToDto(…, caseIds?: Map<string, string>)` с `eval_case_id` или `null`;
     - `service.ts`: в `reviewsForPull` одним вызовом `this.container.evalCaseLinks.byFindingIds(workspaceId, allFindingIds)` (AC-21).

     Остальная логика reviews не меняется.
  5. Тесты:
     - `server/test/eval-cases-service.test.ts` (S-cases): герметичный, фейки портов, `parseDiff` через настоящий `parseUnifiedDiff`. `SPEC-05 AC-4, AC-6, AC-11, AC-12, AC-46, AC-148, AC-149`, порядок проверок D28, 409 c `details.case_id`.
     - `server/test/eval-cases.it.test.ts` (S-cases.it), `buildApp` + `seed` + свои строки repo, PR с непустыми `pr_files.patch`, ревью с агентом и находками:
       - `AC-4`, `AC-6`: 201, тип и статус;
       - `AC-8`: `input_diff` и `input_meta`;
       - `AC-9`, `AC-10`, `AC-11`;
       - `AC-12`: PR без патчей → 422, `count(eval_cases)` не изменился;
       - `AC-13`: строки вне hunk → 422;
       - `AC-14`: второй POST → 409 и `error.details.case_id`;
       - `AC-18`, `AC-29`: DELETE → 204, потом GET → 404;
       - `AC-20`: строки находки, ревью, PR и `pr_files` до и после совпадают;
       - `AC-21`: `GET /pulls/:id/reviews` → у находки `eval_case_id`, у остальных `null`, после DELETE снова `null`;
       - `AC-26`: у нового кейса `last_result` null;
       - `AC-38`: GET чужого или неизвестного кейса → 404;
       - `AC-44`, `AC-45`, `AC-46`: PUT → 422, сообщение содержит `Expectation 2`;
       - `AC-49`: confirm → active;
       - `AC-106`: PUT с новой категорией → 200;
       - `AC-138`, `AC-139`: находка, кейс и агент из второго workspace → 404;
       - `AC-140`: у каждой ошибки `error.code` и `error.message`;
       - `AC-143`: удаление находки → кейс жив, `source_finding_id` null;
       - `AC-148`: нерешённая → 422;
       - `AC-149`: удалить агента из `agents` (ревью остаётся) → 404.
- Satisfies: AC-4, AC-6, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-18, AC-20, AC-21, AC-23, AC-26, AC-29, AC-38, AC-44, AC-45, AC-46, AC-49, AC-106, AC-138, AC-139, AC-140, AC-143, AC-148, AC-149 · Decisions: D2, D14, D15, D16, D17, D28
- Module: server
- Type: backend
- Skills to use: onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod, typescript-expert, security
- Owned paths:
  - `server/src/modules/eval/application/cases-service.ts` (new)
  - `server/src/modules/eval/http/{schemas.ts,cases-routes.ts}` (new)
  - `server/src/modules/eval/routes.ts` (new)
  - `server/src/modules/eval/application/ports.ts`, `server/src/modules/eval/infrastructure/**` (только добавление методов, если нужно)
  - `server/src/modules/index.ts`
  - `server/src/platform/container.ts`
  - `server/src/modules/reviews/{ports.ts,helpers.ts,service.ts}`
  - `server/test/eval-cases-service.test.ts`, `server/test/eval-cases.it.test.ts` (new)
- Depends-on: T4, T6
- Known gotchas:
  - **Seed PR #482 не годится:** все патчи пустые (server/INSIGHTS 2026-12-02). Для 201 нужен свой PR с непустыми патчами, вставленный в тестовую БД. `src/db/seed.ts` не трогать. Тест на AC-12 можно строить на #482 только читая его.
  - **Узкие deps.** Сервис получает узкие порты, не `Container` (`service-takes-narrow-deps`). Container строит только composition root. Модуль eval не импортирует `modules/reviews/*` и `src/adapters/*` (`no-cross-module-internals`); `parseUnifiedDiff` приходит через `evalDiffParser` (server/INSIGHTS 2026-11-27 conventionSources).
  - **Сериализатор ответа строгий.** Ответ должен точно проходить `EvalCase`/`EvalCaseSummary` (enum, int, nullable), иначе 500 (server/INSIGHTS 2026-11-25).
  - **Ошибки.** `reply.code(≥400)` в маршрутах запрещён (`route-throws-errors`), бросать `AppError`. `ConflictError` уже кладёт `details` в конверт (`server/src/app.ts:175-179`).
  - **Workspace.** `findingContext` не ограничен workspace (`review.repo.ts:103-117`). Проверка `pull.workspaceId` обязательна, как в `reviews/findings.ts:17-18`.
  - **`GET /pulls/:id/reviews` без `response`-схемы**, поэтому новое поле проходит. `smartDiff` тоже вызывает `reviewsForPull`, это один лишний запрос, допустимо.
  - **CRLF.** `reviews/service.ts`, `reviews/routes.ts` с CRLF (server/INSIGHTS 2026-12-02), править через Edit.
  - **Порядок `.it`-тестов.** Каждый тест создаёт свои строки. Не полагаться на порядок и не трогать строки seed.
- Acceptance:
  - `cd server && pnpm exec vitest run test/eval-cases-service.test.ts`: зелёный. Доказывает AC-4, AC-6, AC-11, AC-12, AC-46, AC-148, AC-149.
  - `cd server && pnpm exec vitest run eval-cases.it` (Docker): зелёный. Доказывает AC-4, AC-6, AC-8…AC-14, AC-18, AC-20, AC-21, AC-26, AC-29, AC-38, AC-44…AC-46, AC-49, AC-106, AC-138…AC-140, AC-143, AC-148, AC-149.
  - `cd server && pnpm exec vitest run reviews.it` (Docker): существующие тесты ревью зелёные.
  - `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'` и `cd server && pnpm typecheck`: зелёные.
  - Onion check без новых нарушений, baseline-файлы не изменены.
  - `git diff --stat` только по owned paths; `git diff --stat reviewer-core` пуст.

#### T9 — Страница PR: действие "Turn into eval case"
- Action:
  1. Новый `FindingCard/_components/EvalCaseAction/` (`EvalCaseAction.tsx`, `helpers.ts`, `styles.ts`, `index.ts`, тест). Пропы `{ finding: FindingRecord; agentId: string }`. Строки берутся из `useTranslations("eval")`.
     - `finding.eval_case_id` задан → `next/link` "In eval set" на `/agents/${agentId}?tab=evals&case=${id}` (AC-16, AC-17).
     - Нерешённая находка → кнопка с `aria-disabled="true"`, `aria-describedby` на текст `findingAction.decideFirst` и `title` с тем же текстом, клик ничего не делает (AC-3, D21).
     - Решённая находка → кнопка `useCreateEvalCase`, в полёте `disabled` и `loading` (AC-15).
     - Успех `must_find` → `notify.success(t("findingAction.created"), { actions: [Open → router.push(путь AC-17), Undo → useDeleteEvalCase] })` (AC-5, AC-17, AC-18).
     - Успех `draft` → открывается `EvalCaseEditorModal` (T7) для нового кейса с Confirm (AC-7).
     - 404 → глобальный toast с сообщением конверта (D19, AC-150).
     - Другие 4xx (422, 409) → inline сообщение под кнопкой (AC-141).
  2. `FindingCard.tsx`: новый опциональный проп `agentId?: string | null`. `EvalCaseAction` рисуется рядом с Accept и Dismiss, только если `agentId` задан (AC-1, AC-2).
  3. `FindingsPanel.tsx` передаёт `agentId={review.agent_id}`. `ReviewRunAccordion.tsx` — только если там нужно прокинуть `review`.
  4. `DiffTab`: в `DiffTab/helpers.ts` добавить `agentIdByFinding(reviews): Map<findingId, agentId>`. Правило выбора ревью (`pickLatestReviewPerAgent`, без dismissed) не меняется. `DiffTab.tsx` передаёт `agentId` в `FindingCard`.
  5. Тесты:
     - `EvalCaseAction.test.tsx` (C-pr), с настоящими хуками, подменённым `fetch`, `ToastProvider` и `MutationCache` с `notify`, моком `next/navigation`:
       - `SPEC-05 AC-1`, `AC-2`: через `FindingCard` с `agentId` и без;
       - `AC-3`: `aria-disabled`, `toHaveAccessibleDescription`;
       - `AC-5`: toast с кнопками Open и Undo;
       - `AC-7`: draft открывает диалог с кнопкой Confirm;
       - `AC-15`: удерживаемый POST, кнопка disabled, второй клик не шлёт второй POST;
       - `AC-16`, `AC-17`: ссылка и `router.push`;
       - `AC-18`: Undo шлёт DELETE;
       - `AC-19`: после DELETE и рефетча `["reviews", prId]` кнопка снова видна;
       - `AC-141`: 422 inline;
       - `AC-150`: 404 даёт toast с текстом конверта и без inline-сообщения.
     - Обновить `FindingCard.test.tsx`, `FindingsPanel.test.tsx`, `DiffTab.test.tsx` (провайдеры с `eval`-сообщениями) и `DiffTab/helpers.test.ts` (`agentIdByFinding`).
- Satisfies: AC-1, AC-2, AC-3, AC-5, AC-7, AC-15, AC-16, AC-17, AC-18, AC-19, AC-141, AC-144, AC-150 · Decisions: D19, D20, D21, D23
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingCard/**` (включая новый `_components/EvalCaseAction/**`)
  - `client/src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/**`
  - `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/**`
  - `client/src/app/repos/[repoId]/pulls/[number]/_components/ReviewRunAccordion/**`
- Depends-on: T3, T5, T7
- Known gotchas:
  - **Smart Diff.** Правило выбора находок продублировано на сервере и клиенте (server/INSIGHTS 2026-11-29). Карта agent id добавляется рядом и само правило не меняет, иначе серверную копию придётся менять синхронно.
  - **Карточки в DiffTab** приходят через `DiffAnnotation.render()` маршрута. Не импортировать `app/` в `components/diff-viewer` (client/INSIGHTS 2026-11-29).
  - **Метки severity** в тестах искать по DOM-тексту ("Critical"), а не по upper case (client/INSIGHTS 2026-11-22).
  - **`eval.json` не править** (D23). Если ключа нет, сообщить об этом в отчёте.
  - **Фильтр vitest.** Папки `[repoId]`/`[number]` ломают фильтр по пути, фильтровать по имени файла.
  - **CRLF.** Перед правкой проверить `git ls-files --eol` у файлов задачи и при CRLF править через Edit.
- Acceptance:
  - `cd client && pnpm exec vitest run EvalCaseAction FindingCard FindingsPanel DiffTab`: зелёный. Доказывает AC-1, AC-2, AC-3, AC-5, AC-7, AC-15…AC-19, AC-141, AC-150.
  - `cd client && pnpm test` и `cd client && pnpm typecheck`: зелёные.
  - AC-144: `grep -rn "Turn into eval case\|In eval set\|Eval case created" client/src/app --include=*.tsx | grep -v "\.test\."` ничего не находит.
  - `git diff --stat` только по owned paths.

#### T10 — Таб Evals агента
- Action:
  1. `AgentEditor/constants.ts`: добавить `{ key: "evals", labelKey: "editor.tabs.evals", icon: "FlaskConical" }` после `context` (AC-22, D22). В `AgentEditor.tsx` рендерить `EvalsTab` при `tab === "evals"`.
  2. Новый `AgentEditor/_components/EvalsTab/` (`EvalsTab.tsx`, `_components/EvalCaseRow/`, `helpers.ts`, `styles.ts`, `index.ts`, тесты):
     - KPI через `EvalKpiCards` с `useEvalRuns(agentId)` (AC-33, AC-34).
     - Заметка `evalsTab.scoringNote` (AC-35). Ссылка "View full dashboard" на `/eval/agents/<agentId>` (AC-36).
     - "Run all evals" → `EvalRunConfirmDialog` с `activeCount` и `history.last_known_cost_usd` (AC-53). Disabled, если активных нет (AC-68) или идёт прогон (AC-74).
     - Пока прогон идёт, `EvalRunProgress` (AC-73, AC-75).
     - Список `useEvalCases` (AC-23): loading (AC-31), пусто (AC-30), ошибка с Retry (AC-32).
     - Строка `EvalCaseRow`:
       - имя и метка типа (AC-24);
       - категория и severity первого ожидания и "+N" (AC-25);
       - `EvalStatusLabel` последнего результата, `draft` или `never run` (AC-26, AC-145);
       - строка-итог для кейса с результатом (AC-27).
     - Кнопки строки Run, Edit, Delete видимы всегда, accessible name вида "Run <name>" (AC-28):
       - Run → `useStartEvalRun.mutate({ caseIds: [id] })` (AC-55); у draft disabled с подсказкой "Confirm the draft first" (AC-50), во время прогона disabled (AC-74); 4xx inline в строке (AC-141);
       - Delete → `ConfirmDialog` → `useDeleteEvalCase` (AC-29);
       - Edit → `router.replace` с `?tab=evals&case=<id>` (AC-37).
     - Параметр `case` из `useSearchParams`: `useEvalCase(case)`.
       - Кейс найден и `agent_id` совпадает → `EvalCaseEditorModal`, закрытие убирает `case` из URL (AC-37).
       - 404 или чужой агент → inline "Eval case not found" над списком (AC-38).
  3. Тесты:
     - `EvalsTab.test.tsx` (C-tab), настоящие хуки, подменённый `fetch`, мок `next/navigation`:
       - `SPEC-05 AC-23…AC-38`, `AC-47` (после Save новое имя в строке);
       - `AC-50`, `AC-53`, `AC-55`, `AC-68`, `AC-73`, `AC-74`, `AC-141`, `AC-145`.
     - `AgentEditor.test.tsx`: `SPEC-05 AC-22`: в списке `known` тот же порядок, Evals сразу после Context, `?tab=evals` монтирует таб.
- Satisfies: AC-22, AC-23, AC-24, AC-25, AC-26, AC-27, AC-28, AC-29, AC-30, AC-31, AC-32, AC-33, AC-34, AC-35, AC-36, AC-37, AC-38, AC-47, AC-50, AC-53, AC-55, AC-68, AC-73, AC-74, AC-141, AC-144, AC-145 · Decisions: D8, D18, D22, D23
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - `client/src/app/agents/[id]/_components/AgentEditor/{constants.ts,AgentEditor.tsx,AgentEditor.test.tsx}`
  - `client/src/app/agents/[id]/_components/AgentEditor/_components/EvalsTab/**` (new)
  - `client/messages/en/eval.json` (единственный владелец в W4, только добавление ключей; D23)
- Depends-on: T5, T7
- Known gotchas:
  - **Config-таб остаётся смонтированным** под `<div hidden>` (client/INSIGHTS 2026-11-27). Evals рендерить только при активном табе, Config не трогать.
  - **URL.** `page.tsx:25-30` уже принимает только ключи из `TAB_KEYS` и сохраняет остальные параметры. `case` читать и менять внутри `EvalsTab` (`useSearchParams`, `router.replace`), `page.tsx` не менять.
  - **Тест порядка табов** (`AgentEditor.test.tsx:81-86`) проверяет `Context` сразу после `Skills`. Добавить проверку Evals после Context, старую не ломать.
  - **Фильтр vitest.** Фильтровать по имени файла (`[id]`).
  - **Опрос.** 3 с через fake timers `shouldAdvanceTime` (client/INSIGHTS 2026-12-05).
- Acceptance:
  - `cd client && pnpm exec vitest run EvalsTab AgentEditor`: зелёный. Доказывает AC-22…AC-38, AC-47, AC-50, AC-53, AC-55, AC-68, AC-73, AC-74, AC-141, AC-145.
  - `cd client && pnpm test` и `cd client && pnpm typecheck`: зелёные.
  - AC-144: `grep -rn "Run all evals\|View full dashboard\|Eval case not found\|Scoring is mechanical" client/src/app --include=*.tsx | grep -v "\.test\."` ничего не находит.
  - `git diff --stat` только по owned paths.

#### T11 — Страница `/eval` (обзор)
- Action:
  1. `client/src/app/eval/page.tsx`: тонкий client-компонент, `AppShell` с крошками и `<EvalOverview />`.
  2. `client/src/app/eval/_components/EvalOverview/` (+ `_components/AgentRow`, `_components/RecentRuns`, `helpers.ts`, `styles.ts`, `index.ts`, тест) на `useEvalDashboard()`:
     - Строка на агента в порядке ответа (сервер отдаёт порядок списка Agents): имя, модель, headline "vN · date · p/s pass" и при ошибках " · N errors", либо "No eval runs yet" (AC-125).
     - В строке `Sparkline` по `recall_trend` и recall, precision, citation последнего headline (AC-126).
     - Строка — ссылка или кнопка с доступным именем "Open eval dashboard of <name>" на `/eval/agents/<id>`, работает с клавиатуры (AC-127).
     - "Recent runs": до 6 прогонов (агент, старт, версия, recall, precision, citation, p/s, ошибки, `EvalStatusLabel`) (AC-128, AC-145).
     - `agents.length === 0` → `EmptyState` со ссылкой на `/agents` (AC-133). Loading (AC-135). Ошибка → `ErrorState` с Retry (AC-136).
  3. `EvalOverview.test.tsx` (C-ov): `SPEC-05 AC-125…AC-128, AC-133, AC-135, AC-136, AC-145`. Настоящий хук, подменённый `fetch`, мок `AppShell` и `next/navigation`.
- Satisfies: AC-125, AC-126, AC-127, AC-128, AC-133, AC-135, AC-136, AC-144, AC-145 · Decisions: D8, D23
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - `client/src/app/eval/page.tsx` (new)
  - `client/src/app/eval/_components/**` (new; не включает `client/src/app/eval/agents/**`)
- Depends-on: T3, T5, T7
- Known gotchas:
  - **Тонкая страница.** Данные идут через хуки, `fetch` в компонентах запрещён (client/CLAUDE.md).
  - **Тесты страниц.** Мокать только `AppShell` и `next/navigation`, хуки оставлять настоящими (client/INSIGHTS 2026-12-05 page-view tests).
  - **Ссылки в обрезаемых контейнерах.** Ссылка в `nowrap` и ellipsis-контейнере должна быть `display: block` (client/INSIGHTS 2026-12-05 rowLink).
  - **`eval.json` не править** (D23).
- Acceptance:
  - `cd client && pnpm exec vitest run EvalOverview`: зелёный. Доказывает AC-125…AC-128, AC-133, AC-135, AC-136, AC-145.
  - `cd client && pnpm test` и `cd client && pnpm typecheck`: зелёные.
  - AC-144: `grep -rn "Recent runs\|No agents yet\|Eval Dashboard" client/src/app/eval --include=*.tsx | grep -v "\.test\."` ничего не находит.
  - `git diff --stat` только по owned paths.

#### T12 — Вид результатов прогона, ручные вердикты, "Fix the case"
- Action:
  1. `client/src/app/eval/agents/[id]/_components/RunResults/` (`RunResults.tsx`, `_components/CaseResult/`, `_components/PairRow/`, `_components/FixCaseDialog/`, `helpers.ts`, `styles.ts`, `index.ts`, тесты). `RunResults({ runId })` работает на `useEvalRun(runId)`.
     - Шапка: механические метрики прогона. При `pairs_reviewed > 0` рядом reviewed recall и precision с меткой "Reviewed · k of n pairs" (AC-104).
     - Каждый кейс:
       - `EvalStatusLabel` (AC-145);
       - пары "expected title ↔ actual title" с `file:start–end` обеих сторон;
       - у near-miss метка "location matched, topic did not";
       - unlabelled, invalid citations (`dropped_count`), сообщение ошибки plain text, длительность, стоимость (AC-96).
     - Rationale и suggestion фактической находки рендерятся через `Markdown` из `@devdigest/ui`, тот же компонент, что в FindingCard. Имена, заголовки и сообщения — plain text (AC-147).
     - Действия на паре:
       - match и violation → "Wrong issue", near-miss → "Actually correct" (AC-98);
       - клик → `useSetEvalVerdict` с `verdict` (AC-99);
       - "Undo" → `verdict: null` (AC-100);
       - 4xx inline.
     - После сохранённого вердикта на паре появляется "Fix the case", он открывает `FixCaseDialog` (AC-105).
  2. `FixCaseDialog`: `Modal trapFocus` (AC-146).
     - `result.case_changed === true` → только текст "The case changed since this run", без правки (AC-108).
     - Иначе диалог загружает живой кейс `useEvalCase(case_id)` и предлагает правку ожидания `expectation_index`:
       - near-miss с другой категорией → категория станет категорией находки;
       - near-miss без must_mention → термин из inline code spans находки (helper `codeSpans`) или введённый вручную;
       - "Wrong issue" → введённый термин или другая категория.
     - "Save to case" → `useUpdateEvalCase` с тем же `name`/`notes` и изменённым `expected_output`, ответ 422 показывается inline (AC-106, AC-141).
     - "Skip", Escape, крестик → запросов нет (AC-107).
  3. Тесты (C-res):
     - `RunResults.test.tsx`: `SPEC-05 AC-96, AC-98, AC-99, AC-100, AC-104, AC-145, AC-147` (rationale с `**bold**` рендерится разметкой, title с `<b>` виден как текст);
     - `FixCaseDialog.test.tsx`: `SPEC-05 AC-105` (три вида предложений), `AC-106` (тело PUT), `AC-107` (ни одного PUT), `AC-108`, `AC-146`.
- Satisfies: AC-96, AC-98, AC-99, AC-100, AC-104, AC-105, AC-106, AC-107, AC-108, AC-141, AC-144, AC-145, AC-146, AC-147 · Decisions: D8, D23, D25, D29
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - `client/src/app/eval/agents/[id]/_components/RunResults/**` (new)
- Depends-on: T3, T5, T7
- Known gotchas:
  - **Индексы пар.** Пара хранит `expectation_index` и `finding_index`. Заголовки брать из `result.expectations[i]` и `result.findings[j]`, ничего не пересчитывать на клиенте.
  - **Метрики считает сервер.** Клиент их не вычисляет, а только показывает.
  - **Markdown.** Только компонент `Markdown` из `@devdigest/ui`, без `dangerouslySetInnerHTML` (AC-147, раздел Untrusted inputs спеки).
  - **`eval.json` не править** (D23).
  - **Фильтр vitest.** Фильтровать по имени файла (`[id]`).
- Acceptance:
  - `cd client && pnpm exec vitest run RunResults FixCaseDialog`: зелёный. Доказывает AC-96, AC-98…AC-100, AC-104…AC-108, AC-141, AC-145…AC-147.
  - `cd client && pnpm typecheck`: зелёный.
  - AC-144: `grep -rn "Wrong issue\|Actually correct\|location matched\|Fix the case" "client/src/app/eval/agents" --include=*.tsx | grep -v "\.test\."` ничего не находит.
  - `git diff --stat` только по owned paths.

### Phase 5 — Runs and the agent dashboard page (W5)

#### T13 — Сервер: прогоны (старт, исполнитель, отмена, reaper, история, вердикты, дашборд, compare)
- Action:
  1. `server/src/modules/eval/application/runs-service.ts`, `EvalRunsService`. Deps: `{ cases, runs, uow, agents, skills, llm: EvalLlmFactory, executor, now, background }`. Методы:
     - `start(ws, agentId, caseIds?)` по порядку D28:
       - состав: `getMany(ids)` (чужой или неизвестный → 404, AC-70; draft → 422, AC-71) или `activeForRun` (пусто → 422, AC-67);
       - больше 50 → `ValidationError('A run can include at most 50 cases')` (AC-69);
       - `hasRunning` → `ConflictError` (AC-64);
       - `await llm(snapshot.provider)`: `ConfigError` идёт наружу до записи (AC-65);
       - `buildConfigSnapshot` (AC-58), `configHash` (AC-59), `inputFingerprint` и `datasetFingerprint` (AC-60), полные замороженные копии в `included_cases` (AC-57, D13);
       - `insertRunning` (`23505` → `ConflictError`);
       - `background(() => executor.execute(runId))`, вернуть запись `running` (AC-56).
     - `cancel(ws, runId)`: in-memory флаг и `cancelIfRunning`; терминальный прогон возвращается как есть (AC-75, D16).
     - `history(ws, agentId)`: агент → 404; `runs`, `pickHeadline`, `previousHeadline`, `deltasPp`, `trendPoints`, `lastKnownCost` (AC-33, AC-53, AC-109, AC-110, AC-130…AC-132).
     - `detail(ws, runId)`: запись, снимок, результаты и `case_changed` через `liveExpectations` + `caseChanged` (AC-80, AC-96, AC-108).
     - `setVerdict(ws, runId, body)`: в UoW `lockRun` → `applyVerdict` (ошибка → 422) → `setPairs` → пересчёт `aggregateRun`. Механические поля не меняются (AC-99…AC-101).
     - `dashboard(ws)`: `agents.list(ws)` в порядке списка Agents. Для каждого агента headline (с `headline_version` = `agent_version` и `headline_ran_at` = `ran_at` headline-прогона, оба `null` без headline) и `recall_trend` по `done`-прогонам; `recent_runs = listRecent(ws, 6)`; `alert: null` (AC-125, AC-126, AC-128).
     - `compare(ws, oldId, newId)`: оба в workspace, иначе 404; `compareRuns` (AC-116…AC-122, AC-151).
     - `reapInterrupted()` → `markRunningInterrupted(now())` (AC-79).
  2. `server/src/modules/eval/application/run-executor.ts`, `EvalRunExecutor.execute(runId)`:
     - `forExecution(runId)`. Цикл по `included` по позиции:
       1. `statusOf(runId)`: нет строки или не `running` → выход (AC-75, edge "агент удалён");
       2. `reviewPullRequest({ systemPrompt, model, diff: parseDiff(input_diff), llm, strategy, ...(body ? { prDescription: body } : {}), ...(skills.length ? { skills: texts } : {}), task: evalTaskLine(title), checkCancelled })`. Без `callers`, `repoMap`, `intent`, `specs` (AC-61);
       3. `scoreCase` по `outcome.review.findings` (kept), `returned = kept + dropped.length` (AC-81, AC-91, AC-92);
       4. ошибка модели → результат `error` с `err.message` (AC-76); ошибка отмены → выход без записи;
       5. в UoW `lockRun` → `insertResultIfRunning` → `aggregateRun` → `writeAggregates` с `cases_done`. Если вставка не прошла (прогон уже cancelled), результат отбрасывается (D3).
     - Кейсы идут строго последовательно (AC-62).
     - После цикла `finalizeIfRunning(runId, finalStatus(results), now)` (AC-77, AC-78).
     - Непредвиденный сбой ловит обёртка `background`: `finalizeIfRunning(runId, 'failed')` и лог только с id.
  3. `server/src/modules/eval/http/runs-routes.ts`:
     - семь маршрутов прогонов из Architecture changes;
     - сервис берётся из `container.evalRunsService`;
     - старт: `config: { rateLimit: EVAL_RUN_START_RATE_LIMIT }` (AC-72), `body: EvalRunStartBody.optional()` (тело может отсутствовать), `reply.code(202)`, `response: { 202: EvalRunRecord }`;
     - `GET /eval-runs/compare` с `querystring: EvalCompareQuery` объявлен до `GET /eval-runs/:id`.

     Дописать в `http/schemas.ts` недостающие схемы. В `routes.ts` зарегистрировать `runs-routes`.
  4. `server/src/platform/container.ts`: getter-ы `evalRunsStore`, `evalUow`, `evalSkillSource` (над `skillsForAgent.forAgent` → `{ name, version, text }`), `evalRunsService`. Последний — один экземпляр с `now: () => new Date()`, `background: (task) => { void task().catch(…) }` и `llm: (p) => this.llm(p)`.
  5. `server/src/app.ts`: сразу после блока reaper ревью (`app.ts:102-107`) блок `try { const n = await container.evalRunsService.reapInterrupted(); if (n > 0) app.log.info({ reaped: n }, 'reaped running eval runs on boot'); } catch (err) { app.log.warn(…) }`.
  6. Тесты:
     - `server/test/eval-runs-service.test.ts` (S-runs), герметичный, фейки портов и `background`-коллектор:
       - `SPEC-05 AC-56`: ответ `running` и `cases_done = 0`, пока коллектор не запущен;
       - `AC-57`: правка кейса после старта не меняет `included_cases`;
       - `AC-69`: 51 активный → 422 с "50", а `case_ids` из одного id проходит.
     - `server/test/eval-run-executor.test.ts` (S-exec): настоящий `reviewPullRequest` с фейковым `LLMProvider`, который пишет запросы и отдаёт заготовленный structured-ответ:
       - `AC-61`: в сообщениях есть замороженные diff, title и body; нет секций repo map, callers, intent и project context; system prompt из снимка;
       - `AC-62`: порядок вызовов совпадает с порядком кейсов;
       - `AC-75`: отмена во время второго кейса → его результат не записан, третий не начат;
       - `AC-76`: второй кейс бросает → `error` с сообщением, третий выполнен;
       - `AC-77`, `AC-78`;
       - `AC-81`, `AC-91`, `AC-92`: находка вне hunk даёт `dropped_count = 1` и в пары не попадает.
     - `server/test/eval-runs-routes.test.ts` (S-rl), голый `Fastify()`:
       - `SPEC-05 AC-72`: литерал `{ max: 5, timeWindow: '1 minute' }` через `onRoute`;
       - настоящий 429 на 6-м старте: `@fastify/rate-limit` `{ global: false }` регистрируется до `runs-routes`, `container = { auth, evalRunsService: { start: async () => FIXTURE } }`; первые 5 → 202, 6-й → 429, у тела есть `error.message`.
     - `server/test/eval-runs.it.test.ts` (S-runs.it), `buildApp` + `seed` + свои PR и кейсы, `ContainerOverrides.llm.openrouter` — считающий фейк с `id = 'openrouter'`:
       - `AC-56`, `AC-80`: фейк держит ответ на шлюзе; 202 со статусом `running`; `GET /eval-runs/:id` отдаёт k и N; после шлюза `done`;
       - `AC-57`, `AC-58`, `AC-60`;
       - `AC-63`: число строк в `agent_runs`, `reviews`, `findings`, `pr_files` и строка `pull_requests` до и после прогона совпадают;
       - `AC-64`: второй старт при `running` → 409;
       - `AC-65`: `secrets`-override без ключа и без `llm`-override → `error.code === 'config_error'`, прогонов нет;
       - `AC-67`, `AC-69`, `AC-70`, `AC-71`;
       - `AC-75`: cancel → `cancelled`, сохранённые результаты на месте;
       - `AC-79`: строка `running` с одним результатом, повторный `buildApp` на той же БД → `interrupted`, результат на месте;
       - `AC-99…AC-101`: PUT verdict, механика не изменилась, reviewed изменились; `null` снимает; `wrong_issue` на near-miss → 422;
       - `AC-108`: после PUT кейса `case_changed = true`;
       - `AC-109`, `AC-110`: история с полями;
       - `AC-116`, `AC-117`, `AC-120`: compare двух прогонов с разными промптами → `config.same = false`, снимки в ответе;
       - `AC-125`, `AC-126`, `AC-128`: dashboard;
       - `AC-138`…`AC-140`: чужие run, agent, case → 404 с конвертом;
       - `AC-142`: `DELETE /agents/:id` → кейсы, прогоны и результаты исчезли, executor не падает и не пишет дальше.
- Satisfies: AC-33, AC-53, AC-56, AC-57, AC-58, AC-60, AC-61, AC-62, AC-63, AC-64, AC-65, AC-67, AC-69, AC-70, AC-71, AC-72, AC-75, AC-76, AC-77, AC-78, AC-79, AC-80, AC-81, AC-91, AC-92, AC-99, AC-100, AC-101, AC-108, AC-109, AC-110, AC-116, AC-117, AC-120, AC-125, AC-126, AC-128, AC-138, AC-139, AC-140, AC-142 · Decisions: D2, D3, D4, D5, D7, D12, D13, D16, D24, D25, D26, D27, D28
- Module: server
- Type: backend
- Skills to use: onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod, typescript-expert, security
- Owned paths:
  - `server/src/modules/eval/application/{runs-service.ts,run-executor.ts}` (new)
  - `server/src/modules/eval/http/runs-routes.ts` (new)
  - `server/src/modules/eval/http/schemas.ts`, `server/src/modules/eval/routes.ts`
  - `server/src/modules/eval/application/ports.ts`, `server/src/modules/eval/infrastructure/**` (только добавление методов, если нужно)
  - `server/src/platform/container.ts`
  - `server/src/app.ts`
  - `server/test/{eval-runs-service.test.ts,eval-run-executor.test.ts,eval-runs-routes.test.ts,eval-runs.it.test.ts}` (new)
- Depends-on: T4, T6, T8
- Known gotchas:
  - **Не JobRunner.** `withTimeout` — не отмена, а JobRunner повторяет задачу (server/INSIGHTS 2026-11-21). Отмена идёт через `checkCancelled` (`reviewer-core/src/review/run.ts:100`) и условную запись `WHERE status = 'running'`.
  - **429 не увидеть через `buildApp`.** При `NODE_ENV=test` `app.ts:117-119` не регистрирует rate-limit. Нужен голый `Fastify()` с плагином до routes-плагина (server/INSIGHTS 2026-12-05, 2026-12-08). Тело 429 приходит с `code: internal_error` из fallback-ветки обработчика (`app.ts:181-185`). Это существующее поведение, тест проверяет статус и наличие `error.message`.
  - **`MockLLMProvider`** поддерживает только `openai`/`anthropic` и требует `verdict` в нижнем регистре. Для openrouter писать считающий фейк (server/INSIGHTS 2026-12-05).
  - **Секреты** только через `SecretsProvider` (`ContainerOverrides.secrets`), `process.env` не читать. `~/.devdigest/secrets.json` перекрывает `.env`, поэтому без override тест AC-65 недетерминирован.
  - **Reaper.** Ждём его до `listen`, одна инстанция API на БД (`app.ts:95-101`). Reaper ревью не трогать.
  - **Без ambient I/O в core.** `now` и `background` приходят из container, а `new Date()` живёт только в composition root.
  - **Строгий сериализатор.** Ответы должны точно проходить `EvalRunRecord`, `EvalRunDetail`, `EvalRunHistory`, `EvalDashboard`, `EvalCompare` (server/INSIGHTS 2026-11-25).
  - **`OUTPUT_LANGUAGE_RULE`** не добавлять: eval воспроизводит запрос ревью как есть, через `reviewPullRequest`.
  - **CRLF.** `app.ts` и `container.ts` в рабочем дереве могут быть с CRLF. Править через Edit, после правок `git diff --stat`.
  - **Логи** только с id, счётчиками и статусами.
- Acceptance:
  - `cd server && pnpm exec vitest run test/eval-runs-service.test.ts test/eval-run-executor.test.ts test/eval-runs-routes.test.ts`: зелёный. Доказывает AC-56, AC-57, AC-61, AC-62, AC-69, AC-72, AC-75…AC-78, AC-81, AC-91, AC-92.
  - `cd server && pnpm exec vitest run eval-runs.it` (Docker): зелёный. Доказывает AC-33, AC-53, AC-56…AC-60, AC-63…AC-65, AC-67, AC-69…AC-71, AC-75, AC-79, AC-80, AC-99…AC-101, AC-108…AC-110, AC-116, AC-117, AC-120, AC-125, AC-126, AC-128, AC-138…AC-140, AC-142.
  - `cd server && pnpm exec vitest run .it.test` (весь интеграционный набор, Docker): зелёный, reaper не ломает другие наборы.
  - `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'` и `cd server && pnpm typecheck`: зелёные.
  - Onion check без новых нарушений, baseline-файлы не изменены. `git diff --stat reviewer-core server/src/db/seed.ts` пуст.
  - `git diff --stat` только по owned paths.

#### T14 — Страница `/eval/agents/[id]`: KPI, тренд, история, Compare
- Action:
  1. `client/src/app/eval/agents/[id]/page.tsx`: тонкий, `AppShell` с крошками и `<AgentEvalView agentId={id} />`.
  2. `client/src/app/eval/agents/[id]/_components/AgentEvalView/` (+ `_components/{TrendChart,RunHistory,CompareModal}/`, `helpers.ts`, `styles.ts`, `index.ts`, тесты):
     - **Шапка** (AC-129): имя и модель (`useAgent(id)`), селектор агента (`SelectInput` по `useAgents()`, смена ведёт на `/eval/agents/<other>`), кнопка "Run eval" → `EvalRunConfirmDialog`.
       - Кнопка disabled, если активных кейсов нет (AC-68, `useEvalCases`) или идёт прогон (AC-74).
       - Пока прогон идёт, `EvalRunProgress` (AC-73).
       - `useAgent` → 404 или чужой агент → "Agent not found" и ссылка на `/eval` (AC-137).
     - **KPI:** `EvalKpiCards withTrend` (AC-130, AC-104).
     - **TrendChart:** `LineChart` из трёх серий recall, precision и citation по `history.trend` в хронологическом порядке (AC-131). `markers` для точек с `dataset_changed`, `label = t("agentPage.datasetChanged")` (AC-132).
     - **RunHistory:**
       - строки `history.runs`, новые сверху (AC-109);
       - колонки AC-110: время старта; `EvalStatusLabel`; `common.runMeta` с `shortHash(config_hash)`; `common.datasetMeta`; recall, precision, citation; p / s; invalid; near-misses; errors; cost;
       - при `pairs_reviewed > 0` reviewed-значения (AC-104);
       - кнопка "Open run started {time}" открывает `RunResults` (T12) под таблицей (AC-111);
       - у терминальных прогонов `Checkbox` с именем `history.select` (время и версия) (AC-112);
       - выбор держит не больше двух, новый вытесняет более ранний выбор (AC-113);
       - Compare enabled ровно при двух выбранных (AC-114);
       - "No eval runs yet" и "Run eval", если прогонов нет (AC-134).
     - **CompareModal** (`Modal trapFocus`, AC-146), `old` = раньше начатый (AC-115). `useEvalCompare(oldId, newId)`:
       - таблица old / new / delta для recall, precision и citation в pp и для cost в USD (AC-116), по умолчанию механика, переключатель на reviewed (AC-118), подпись числа сопоставимых кейсов (AC-117);
       - "Same dataset" или "Dataset changed: +a / −b / c edited" (AC-119);
       - "Same configuration" или line diff двух `system_prompt` через `lib/line-diff`, с прокруткой внутри модалки, плюс смена provider, model, strategy (AC-120); при разных хешах — skills added, removed, changed (AC-121);
       - flips со статусами обеих сторон (AC-122) и отдельный "Not comparable" (AC-151).
     - Loading (AC-135), ошибка → inline с Retry (AC-136).
  3. Тесты (C-agent), настоящие хуки, подменённый `fetch`, мок `AppShell` и `next/navigation`:
     - `AgentEvalView.test.tsx`: `SPEC-05 AC-68, AC-73, AC-74, AC-104, AC-129…AC-132, AC-134…AC-137`;
     - `RunHistory.test.tsx`: `SPEC-05 AC-109…AC-114, AC-145`;
     - `CompareModal.test.tsx`: `SPEC-05 AC-115…AC-122, AC-146, AC-151`.
- Satisfies: AC-53, AC-68, AC-73, AC-74, AC-104, AC-109, AC-110, AC-111, AC-112, AC-113, AC-114, AC-115, AC-116, AC-118, AC-119, AC-120, AC-121, AC-122, AC-129, AC-130, AC-131, AC-132, AC-134, AC-135, AC-136, AC-137, AC-144, AC-145, AC-146, AC-151 · Decisions: D8, D12, D23, D29
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - `client/src/app/eval/agents/[id]/page.tsx` (new)
  - `client/src/app/eval/agents/[id]/_components/**` (new), кроме `RunResults/**` (T12, здесь только импорт)
  - `client/messages/en/eval.json` (только добавление ключей; D23)
- Depends-on: T3, T5, T7, T12
- Known gotchas:
  - **LineChart в jsdom** рисует пустой `ResponsiveContainer`. Маркеры проверять через HTML-слой из T3 (`getAllByRole("img", { name: "dataset changed" })`).
  - **Recharts и null.** Точки с null-метрикой — разрывы, не ноль. Y-домен задать 0..1 (`yMin={0}`), по умолчанию стоит 0.6.
  - **Сопоставимость** кейсов считает сервер. Клиент только показывает `comparable_cases`, `flips`, `not_comparable`.
  - **Скролл diff.** Длинный diff промпта прокручивается внутри модалки, а не страницы (edge case спеки).
  - **Фильтр vitest.** Фильтровать по имени файла (`[id]`).
- Acceptance:
  - `cd client && pnpm exec vitest run AgentEvalView RunHistory CompareModal`: зелёный. Доказывает AC из Satisfies.
  - `cd client && pnpm test` (с smoke) и `cd client && pnpm typecheck`: зелёные.
  - AC-144: `grep -rn "Same dataset\|Same configuration\|Not comparable\|Agent not found\|dataset changed" "client/src/app/eval/agents" --include=*.tsx | grep -v "\.test\."` ничего не находит.
  - `git diff --stat` только по owned paths.

## Parallel waves (multi-agent only)
Каждая задача — один `implementer` на модели `sonnet`. Внутри волны owned paths не пересекаются, одновременно работает не больше 5 агентов.
- **W1:** T1 ‖ T2 ‖ T3 (3 агента). T1 трогает `*/vendor/shared/contracts/*` и два теста, T2 — `server/src/db/**` и свой тест, T3 — `client/src/vendor/ui/**`, `client/src/lib/{toast,providers,line-diff}*`, nav, showcase и VersionsTab.
- **W2:** T4 ‖ T5 (2 агента). Server domain против клиентских хуков и сообщений.
- **W3:** T6 ‖ T7 (2 агента). Server infrastructure и ports против `client/src/components/{eval-*,confirm-dialog}`, showcase и `eval.json` (добавление ключей).
- **W4:** T8 ‖ T9 ‖ T10 ‖ T11 ‖ T12 (5 агентов, лимит).
  - Только T8 трогает `server/**`: `modules/eval/{application/cases-service,http/{schemas,cases-routes},routes}`, `modules/index.ts`, `container.ts`, `modules/reviews/*`.
  - Остальные трогают каждая свою клиентскую папку: T9 — PR page `_components`, T10 — `AgentEditor` и `eval.json`, T11 — `app/eval/{page.tsx,_components}`, T12 — `app/eval/agents/[id]/_components/RunResults`.
- **W5:** T13 ‖ T14 (2 агента). Сервер прогонов (`container.ts`, `app.ts`, `modules/eval/**`) против `app/eval/agents/[id]` (без `RunResults`) и `eval.json`.
- Граф зависимостей (DAG): T1 → T4, T5; T1, T2, T4 → T6; T3, T5, T1 → T7; T4, T6 → T8; T3, T5, T7 → T9, T10, T11, T12; T4, T6, T8 → T13; T3, T5, T7, T12 → T14.
- После W5 главная сессия запускает через `/run-plan`:
  1. `architecture-reviewer` по полному диффу (onion, DI, границы модулей, контракты, чистота reviewer-core, клиентские границы);
  2. одна волна исправлений и повторный review (правило пользователя);
  3. `plan-verifier`: матрица AC → task → test → commit по 151 AC.
- Закрытие, тоже главная сессия: `test-writer` только для строк "no test" из отчёта plan-verifier (D9), затем `doc-writer` с входом из раздела Documentation, затем `/engineering-insights` для `server/` и `client/`. Коммиты только после явного "да" пользователя на каждый.

## Testing
Расшифровка сокращений из таблицы AC:
- Server:
  - **S-con** — `server/test/eval-contracts.test.ts` (T1);
  - **S-mig** — `server/test/eval-migration.it.test.ts` (T2);
  - **S-dom-\*** — `server/test/eval-domain-{expectations,diff,scoring,metrics,hashing,history,compare,status,verdict,task}.test.ts` (T4);
  - **S-store** — `server/test/eval-store.it.test.ts` (T6);
  - **S-cases** — `server/test/eval-cases-service.test.ts` (T8), **S-cases.it** — `server/test/eval-cases.it.test.ts` (T8);
  - **S-runs** — `server/test/eval-runs-service.test.ts` (T13), **S-exec** — `server/test/eval-run-executor.test.ts` (T13);
  - **S-rl** — `server/test/eval-runs-routes.test.ts` (T13), **S-runs.it** — `server/test/eval-runs.it.test.ts` (T13).
- Client:
  - **C-kit** — `vendor/ui/kit/Modal.test.tsx`, `lib/toast.test.tsx`, `lib/providers.test.tsx`, `vendor/ui/charts/{LineChart,Sparkline}.test.tsx`, `components/app-shell/helpers.test.ts`, `lib/line-diff.test.ts` (T3);
  - **C-hooks** — `client/src/lib/hooks/eval.test.ts` (T5), **C-msg** — `client/src/test/eval-messages.test.ts` (T5);
  - **C-editor** — `client/src/components/eval-case-editor/EvalCaseEditorModal.test.tsx` (T7);
  - **C-run** — `client/src/components/eval-run/*.test.tsx`, `format.test.ts`, `components/confirm-dialog/ConfirmDialog.test.tsx` (T7);
  - **C-pr** — `FindingCard/_components/EvalCaseAction/EvalCaseAction.test.tsx` и обновлённые `FindingCard`/`FindingsPanel`/`DiffTab` тесты (T9);
  - **C-tab** — `AgentEditor/_components/EvalsTab/EvalsTab.test.tsx`, `AgentEditor.test.tsx` (T10);
  - **C-ov** — `client/src/app/eval/_components/EvalOverview/EvalOverview.test.tsx` (T11);
  - **C-res** — `RunResults.test.tsx`, `FixCaseDialog.test.tsx` (T12);
  - **C-agent** — `AgentEvalView.test.tsx`, `RunHistory.test.tsx`, `CompareModal.test.tsx` (T14).

Правила:
- Название каждого теста начинается с `SPEC-05 AC-n` (несколько id через запятую). plan-verifier строит матрицу по `grep -rn "SPEC-05 AC-"`.
- Герметичные тесты не ходят в сеть и в БД. Всё, что работает с БД, называется `*.it.test.ts` и пропускается без Docker; это указывается в отчёте.
- LLM в тестах всегда фейковый (`LLMProvider`-фейк или считающий openrouter-фейк). Реальный провайдер не вызывается.
- e2e-флоу и seed не добавляются (NFR спеки, D9).

Нефункциональные требования:
- Детерминизм скоринга (AC-97) и отсутствие LLM в скорере (AC-82): S-dom-score и onion check.
- 202 до первого LLM-вызова (AC-56): S-runs (коллектор) и S-runs.it (шлюз фейка).
- Опрос 3 с и остановка в терминальном статусе (AC-73): C-hooks.
- Лимиты 50 / 5 в минуту / 1 running (AC-69, AC-72, AC-64): S-runs, S-rl, S-runs.it, S-mig.
- Логи без текста diff, промпта и находок: проверка ревьюером (`architecture-reviewer`) по диффу T6, T8, T13. Отдельного теста нет.
- Ручная проверка в браузере (по желанию, после approval):
  1. `./scripts/dev.sh`;
  2. на реальном PR с непустыми патчами (например `inc198107/dev-digest` #4, server/INSIGHTS 2026-12-02) accept и dismiss находок, "Turn into eval case";
  3. таб Evals: Run all, Cancel;
  4. `/eval`, `/eval/agents/:id`: вердикт, Fix the case, Compare.

## Documentation (doc-writer input, not an implementer task)
- `server/README.md`, карта API: 13 eval-маршрутов (с 5/min у старта), новое поле `eval_case_id` в `GET /pulls/:id/reviews`; раздел о том, что eval-прогоны не пишут в `agent_runs` и переживают рестарт как `interrupted`.
- `server/src/modules/eval/` — новый `README.md` модуля по образцу `modules/repo-intel/README.md`: кольца, порты, жизненный цикл прогона, правило скоринга и известные ограничения из спеки.
- `client/README.md`, карта маршрутов: `/eval`, `/eval/agents/:id`, таб `?tab=evals[&case=]`, действие на FindingCard; API surface каждой страницы.
- `client/src/vendor/ui/README.md`: `Modal trapFocus`, `LineChart markers` и null, `Sparkline` с null, `MetricCard deltaText`/`footer`, действия toast.
- `docs/design/README.md`: статус артбордов `agent-evals`, `evalcase`, `evalcase-seeded`, `eval-dashboard`, `eval-compare` и осознанные отклонения из спеки.
- `TESTING.md`: приём "считающий openrouter-фейк для eval-прогонов" и 429 на голом `Fastify()`, если doc-writer сочтёт их общими.

## Risks
- **e2e.** У FindingCard появляется кнопка "Turn into eval case". Флоу, которые считают кнопки или кликают по позиции, могут упасть. Перед PR прогнать `./scripts/e2e.sh` (на seed PR #482 действие видно, но 422 там ожидаем и в флоу не используется).
- **Тело 429 с `code: internal_error`.** Это fallback обработчика (`server/src/app.ts:181-185`). Диалог запуска покажет текст плагина "Rate limit exceeded…". Вне скоупа.
- **Недетерминизм LLM.** Один прогон — шумное измерение, это записано в Known limitations спеки. Небольшие дельты в Compare могут быть шумом.
- **Размер `included_cases`.** До 50 замороженных diff-ов в одной jsonb-строке. Списки их не читают (T6), но `GET /eval-runs/:id` читает строку целиком. При очень больших PR возможна заметная задержка.
- **Миграции.** NOT NULL без default рассчитан на пустые таблицы. При строках в dev-БД `db:migrate` упадёт, данные не удаляются, решение за пользователем.
- **Повторный вопрос drizzle-kit.** Если он всё же появится, T2 останавливается. Альтернатива (ручной SQL) запрещена правилами.
- **Копия текста инструкции.** Она хранится в двух местах (`reviews/helpers.ts`, `eval/domain/task.ts`). Её стережёт parity-тест S-dom-task.
- **Отклонение от конвенции toast** (D19): eval-мутации не показывают toast на обработанные 4xx. Остальное приложение ведёт себя как раньше.
- **Одна инстанция API.** In-memory флаг отмены и reaper рассчитаны на одну инстанцию API на БД, как и ревью (корневой CLAUDE.md, Gotchas).
- **Пересечения в `container.ts`.** Файл правят T8 (W4) и T13 (W5) в разных волнах. T13 работает с актуальным содержимым файла, а не с номерами строк из плана.
- **Чужие изменения в рабочем дереве.** `specs/eval-pipeline.md` не отслеживается git. Реализаторы его не трогают и не стейджат, коммит спеки — решение пользователя.

## Success criteria
- Все AC-1…AC-151 доказаны тестами с префиксом `SPEC-05 AC-n` или проверками из Acceptance. В матрице plan-verifier нет строк MISSING.
- Server: герметичный набор, `.it` (при Docker) и `pnpm typecheck` зелёные; onion check без новых нарушений; три baseline-файла не изменились; reviewer-core и `src/db/seed.ts` не изменены; применённые миграции 0000–0016 не изменены.
- Client: `pnpm test` (со smoke) и `pnpm typecheck` зелёные; `mcp` typecheck зелёный.
- Обе копии `@devdigest/shared` совпадают по parity-проверке.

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
