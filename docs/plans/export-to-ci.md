# Plan: Export to CI
Status: approved (by the user, 2026-12-18, via /run-plan)

## Overview
Source: `specs/export-to-ci.md` (SPEC-07, Status: approved), прочитана из коммита `fe507fb` ветки `lab-L07` (см. P1).
Execution mode: multi-agent (выбор пользователя: "Prefer multi-agent mode with disjoint owned paths, implementers on
model sonnet, at most 5 agents at once").
Executed by `implementer` agents after the user approves this plan.

Что делаем:
- Агент → файлы `.devdigest/` (манифест, скиллы, пустой `memory.jsonl`, файлы собранного раннера) плюс
  hardened workflow `.github/workflows/devdigest-review.yml`. Wizard Target → Preview → Configure → Install открывает PR
  из ветки `devdigest/ci` или отдаёт zip.
- Раннер (`agent-runner/`) берёт provenance из окружения GitHub Actions, пишет детерминированный verdict,
  не допускает утечки секретов и честно передаёт режим постинга.
- Pull-based ingest с проверкой: метаданные GitHub, файл результата и экспортированные файлы должны совпасть.
  Проверенный ран пишет `agent_runs` (`source = 'ci'`), `run_traces` и `ci_runs` в одной транзакции.
- Страница `/ci-runs` и вкладка CI агента: установки, актуальность, история, "Fail CI on".

Чего не делаем:
- не трогаем замороженное (см. Common brief): обе копии `@devdigest/shared`, `server/src/db/schema/**`,
  `server/src/db/migrations/**`, `client/src/vendor/ui/nav.ts`, `client/messages/en/shell.json`,
  `client/src/lib/hooks/index.ts`, `server/src/modules/reviews/**`, `server/src/modules/pulls/**`,
  `client/src/app/repos/[repoId]/pulls/**`, `server/src/modules/index.ts` и остальные файлы коммита `fe507fb`
  вне `agent-runner/`;
- не меняем reviewer-core (grounding gate, score formula, `INJECTION_GUARD`), seed и e2e;
- не добавляем зависимости (`yaml` и `fflate` уже есть в server; `octokit` уже есть);
- не пишем документацию (README, `docs/`): это `doc-writer` после `/run-plan`;
- не делаем ничего на GitHub из задач: реальный поток на демо-репозитории проверяется вручную в конце,
  и перед любой записью в GitHub main session спрашивает пользователя и называет репозиторий.

Все implementers работают на модели `sonnet`. Одновременно не больше 5 агентов. Задачи идут пятью волнами W1–W5.

### Preconditions (main session, до `/run-plan`)
- **P1 — база worktree (блокирует исполнение, не план).** Сейчас этот worktree стоит на `6073e77`
  (ветка `emdash/chilly-views-win-xr75c`). Спеки, контрактов CI, миграции 0019, `agent-runner/` и stub
  `server/src/modules/ci/routes.ts` в рабочем дереве нет: они только в `lab-L07` (`fe507fb`, потомок `6073e77`).
  До W1 ветку нужно перевести на `lab-L07`: `git merge --ff-only lab-L07`. Файл плана не отслеживается git
  и fast-forward не мешает. Planner это не делал (только чтение).
- **P2 — окружение.** `server/.env` смотрит на БД `devdigest_ci`, API на 3021, web на 3020, `node_modules` установлены
  в server, client, reviewer-core и agent-runner, `agent-runner/dist/` собран. Implementers не ставят зависимости,
  не мигрируют БД и не запускают API или web.
- **P3 — имя ветки.** Спека пишет `feat/export-to-ci`. Здесь ветка другая, поэтому проверка путей идёт как
  `git diff --name-only lab-L07...HEAD`.

## Acceptance criteria (from the spec, ids unchanged)
164 AC (AC-1…AC-164), удалённых нет. Все 164 покрыты задачами. Сокращения в колонке "Доказано" расшифрованы в разделе Testing.

| AC | Кратко | Задачи | Доказано |
|---|---|---|---|
| AC-1 | вкладка "CI" после "Evals", `?tab=ci` | T3, T16 | C-tab |
| AC-2 | empty state "Not in CI yet" + текст + "Add to CI" | T3, T16 | C-tab |
| AC-3 | "Add to CI"/"Add repository" открывают wizard на Target с пустым полем | T13, T16 | C-tab, C-wiz |
| AC-4 | агент выключен → действия disabled с причиной | T11, T16 | S-read, C-tab |
| AC-5 | провайдер не `openrouter` → disabled с причиной | T11, T16 | S-read, C-tab |
| AC-6 | модалка "Export to CI", подзаголовок, 4 шага | T3, T13 | C-wiz, C-steps |
| AC-7 | только "GitHub Actions", выбран | T13 | C-wiz |
| AC-8 | поле "Target repository" | T13 | C-wiz |
| AC-9 | не `owner/name` → inline ошибка, без запроса | T13 | C-wiz |
| AC-10 | Enter/blur → default branch и visibility | T6, T9, T13, T14 | S-gh, S-export, C-wiz |
| AC-11 | нет GitHub токена → сообщение со ссылкой `/settings/api-keys` | T6, T9, T13, T14 | S-gh, S-routes, C-wiz |
| AC-12 | репозиторий не найден/недоступен → сообщение | T6, T9, T13 | S-gh, S-export, C-wiz |
| AC-13 | токен не может push → сообщение | T9, T13 | S-export, C-wiz |
| AC-14 | другой агент установлен → сообщение со ссылкой на его CI tab | T7, T9, T13 | S-export, C-wiz |
| AC-15 | этот агент установлен → update mode, кнопка "Update CI config" | T9, T13, T15 | S-export, C-wiz, C-install |
| AC-16 | Continue disabled при проверке/ошибке/AC-11…14 | T13 | C-wiz |
| AC-17 | FILES TO CREATE в заданном порядке | T4, T9, T15 | S-bundle, S-export, C-preview |
| AC-18 | правило slug + `-2`, `-3` для дублей | T4 | S-slug |
| AC-19 | Preview выбирает workflow при открытии | T15 | C-preview |
| AC-20 | манифест round-trip байт в байт | T4 | S-manifest |
| AC-21 | файл скилла = skill block студии | T4, T9, T14 | S-bundle, S-export |
| AC-22 | `.devdigest/memory.jsonl` 0 байт | T4 | S-bundle |
| AC-23 | runner-файлы: размер и SHA-256, без содержимого | T4, T7, T15 | S-bundle, S-bundle-fs, C-preview |
| AC-24 | раннер не собран → "Runner not built — run …" | T7, T9, T15 | S-bundle-fs, S-export, C-preview |
| AC-154 | runner digest в формате `sha256sum` | T4 | S-bundle |
| AC-25 | редактируется только workflow, остальные "read-only" | T15 | C-preview |
| AC-26 | проверка workflow: 6 правил, номер строки | T4 | S-wfcheck |
| AC-27 | правка → проверка → список нарушений под редактором | T3, T13, T15 | C-wiz, C-preview |
| AC-28 | есть нарушения → Install disabled "Fix the workflow problems in Preview" | T15 | C-install |
| AC-163 | > 20 000 символов → сообщение под редактором | T13, T15 | C-preview |
| AC-164 | > 20 000 символов → Install disabled | T15 | C-install |
| AC-29 | "Reset to generated" | T13, T15 | C-preview |
| AC-30 | "Show changes", line diff | T15 | C-preview |
| AC-31 | публичный репозиторий → предупреждение | T15 | C-preview |
| AC-32 | чипы триггеров | T13 | C-wiz |
| AC-33 | "Post results as" | T13 | C-wiz |
| AC-34 | "Secrets expected" | T6, T9, T13 | S-gh, S-export, C-wiz |
| AC-35 | имена секретов недоступны → "unknown" + текст | T6, T13 | S-gh, C-wiz |
| AC-36 | заметка о блокировке merge, check name + Copy | T13 | C-wiz |
| AC-37 | смена опций → регенерация workflow | T4, T13 | S-wf, C-wiz |
| AC-38 | есть правки → confirm "Regenerate the workflow and lose your edits?" | T13 | C-wiz |
| AC-153 | cancel → правки и прежняя опция остаются | T13 | C-wiz |
| AC-39 | варианты Install | T15 | C-install |
| AC-40 | текст "Open a PR" с N файлами | T15 | C-install |
| AC-41 | раннер не собран → Install disabled | T15 | C-install |
| AC-42 | один коммит в `devdigest/ci`, ветка от head default branch | T6, T9 | S-gh, S-export |
| AC-43 | запись только в `devdigest/ci` | T6, T9 | S-gh, S-export |
| AC-44 | нет открытого PR → новый PR "Add DevDigest CI review" | T6, T9 | S-export |
| AC-45 | открытый PR есть → коммит в ветку, тот же PR | T9 | S-export |
| AC-46 | ветка без PR → коммит сверху + новый PR | T9 | S-export |
| AC-47 | после успеха: installation + exported version | T4, T7, T9, T17 | S-export, S-store.it, S-api.it |
| AC-155 | переименование → удалить старый манифест | T6, T9 | S-gh, S-export |
| AC-48 | ошибка записи в GitHub → в БД ничего, inline ошибка + Retry | T9, T13, T15, T17 | S-export, S-api.it, C-install |
| AC-49 | "Installing…" и disabled | T15 | C-install |
| AC-50 | success view, ссылка на PR, чеклист из 4 пунктов | T15 | C-install |
| AC-51 | zip `devdigest-ci-<slug>.zip` с файлами Preview | T3, T7, T9, T13, T14, T15 | C-hooks, S-zip, S-export, S-routes, C-install |
| AC-52 | zip ничего не пишет в GitHub и БД | T9, T17 | S-export, S-api.it |
| AC-53 | имя "DevDigest Review", только `pull_request` с выбранными types | T4 | S-wf |
| AC-54 | `permissions`: `contents: read`, `pull-requests: write` | T4 | S-wf |
| AC-55 | "None" → `pull-requests: read` | T4 | S-wf |
| AC-56 | job `devdigest-review`: ubuntu-latest, 15 мин, concurrency по PR | T4 | S-wf |
| AC-57 | fork guard | T4 | S-wf |
| AC-58 | checkout base sha, без persist-credentials | T4 | S-wf |
| AC-59 | Node.js 22 | T4 | S-wf |
| AC-60 | нет манифеста на base → успех + notice | T4 | S-wf |
| AC-61 | `node .devdigest/runner/index.js` с 4 env | T2, T4 | S-wf, R-index |
| AC-62 | все `uses:` по 40-символьному SHA + комментарий релиза | T1, T4 | S-const, S-wf |
| AC-63 | нет `${{ }}` в `run:` | T4 | S-wf |
| AC-64 | upload `devdigest-result` 30 дней, при падении, без ошибки при отсутствии | T4 | S-wf |
| AC-65 | только секреты `OPENROUTER_API_KEY`, `GITHUB_TOKEN` | T4 | S-wf |
| AC-66 | шапка: DevDigest, версия шаблона, slug; без имени, промпта, скиллов | T4 | S-wf |
| AC-67 | сгенерированный workflow → 0 нарушений | T4 | S-wf |
| AC-68 | результат валиден по `CiResultArtifact` v2 | T2 | R-run |
| AC-69 | provenance из `GITHUB_REPOSITORY_ID`, `GITHUB_RUN_ID`, `GITHUB_RUN_ATTEMPT`, event head sha | T2 | R-prov, R-run |
| AC-70 | provenance нет/кривой → exit 1, нет файла, ничего не опубликовано | T2 | R-prov, R-run |
| AC-71 | детерминированный verdict, в т.ч. при даунгрейде APPROVE → COMMENT | T2 | R-run |
| AC-72 | `version`, `skill_versions` из манифеста или null | T2 | R-run |
| AC-73 | значения секретов не попадают в результат, пост, stdout, stderr | T2 | R-canary, R-index |
| AC-74 | exit 1 при gate/hard fail, иначе 0 | T2 | R-run |
| AC-75 | открытие CI Runs → один refresh workspace | T3, T12 | C-hooks, C-page |
| AC-76 | открытие CI tab → один refresh агента | T3, T16 | C-hooks, C-tab |
| AC-77 | Refresh на обеих страницах | T12, T16 | C-page, C-tab |
| AC-78 | без фонового refresh/polling | T3, T12, T16 | C-hooks, C-page |
| AC-79 | правило статуса установки | T5, T10 | S-status, S-refresh |
| AC-80 | full name по repo id | T6, T10 | S-refresh |
| AC-81 | состояние `OPENROUTER_API_KEY` | T6, T10 | S-refresh |
| AC-82 | 30 новейших ранов с момента установки, пропуск финальных | T5, T6, T10 | S-ingest, S-refresh |
| AC-83 | queued/in progress → Running | T5, T10 | S-ingest, S-refresh |
| AC-84 | skipped или success без файла → не показывать, убрать Running | T5, T10 | S-ingest, S-refresh |
| AC-85 | другой conclusion без файла → Failed с причиной | T5, T10 | S-ingest |
| AC-86 | файл истёк → Failed "Result file expired (kept 30 days)" | T5, T6, T10 | S-ingest, S-gh |
| AC-87 | файл не загрузился → Unverified "Invalid result file" | T5, T6, T10 | S-ingest, S-gh, S-refresh |
| AC-88 | метаданные не совпали → Unverified с причиной | T5 | S-ingest |
| AC-89 | файлы на head sha не совпали ни с одной версией → Unverified | T5, T6, T10 | S-ingest, S-refresh |
| AC-90 | проверенный ран → 3 строки в одной транзакции | T7, T10, T17 | S-store.it, S-api.it |
| AC-91 | поля `agent_runs` CI-рана | T5, T7 | S-rows, S-store.it |
| AC-92 | `run_traces`: config + stats, без промпта/diff/ответа модели | T5, T7 | S-rows, S-store.it |
| AC-93 | одна запись на run id, новая попытка заменяет старую | T5, T7, T10, T17 | S-ingest, S-refresh, S-api.it |
| AC-94 | каждый ран в своей транзакции | T10, T17 | S-refresh, S-api.it |
| AC-95 | ошибка GitHub одной установки → error с кодом, остальные идут | T10 | S-refresh |
| AC-96 | rate limit → стоп, сохранённое остаётся, `rate_limited` + reset time | T6, T10 | S-gh, S-refresh |
| AC-97 | refresh workspace сериализован | T10 | S-refresh |
| AC-98 | максимум один CI ран на workspace + run id | T7 | S-store.it |
| AC-99 | время refresh и счётчики; "Last refreshed …" | T10, T12, T16 | S-refresh, C-page, C-tab |
| AC-100 | пункт "CI Runs" в GLOBAL | T12 | C-page |
| AC-101 | заголовок, подзаголовок, Last refreshed, Refresh, без "auto-refresh" | T12 | C-page |
| AC-102 | во время refresh кнопка disabled "Refreshing…" | T12 | C-page |
| AC-103 | 11 колонок в порядке | T8 | C-table |
| AC-104 | сортировка, 50 строк, "Load more" | T5, T7, T8, T11, T12 | S-query, S-store.it, C-table, C-page |
| AC-105 | Time `YYYY-MM-DD HH:mm` локально | T8 | C-lib |
| AC-106 | Repository → ссылка | T8 | C-table |
| AC-107 | Pull request: одна строка, ellipsis, tooltip, ссылка | T8 | C-table |
| AC-108 | Commit: 7 символов или "—" | T8 | C-table |
| AC-109 | Agent: имя + "v<version>", удалённый "(deleted)" | T8 | C-table |
| AC-110 | Verdict: текст + иконка или "—" | T8 | C-table |
| AC-111 | Findings: иконка и число, accessible label | T8 | C-table |
| AC-112 | Cost через `formatUsd` | T8 | C-table |
| AC-113 | Duration `x.y s` или "—" | T8 | C-lib |
| AC-114 | Status: текст + иконка, причина для Failed/Unverified | T5, T8 | S-query, C-table |
| AC-115 | Job: новая вкладка, `rel="noopener noreferrer"` | T8 | C-table |
| AC-116 | фильтры Agent/Repository/Status в URL | T7, T11, T12 | S-store.it, S-read, C-page |
| AC-156 | пресеты времени | T12 | C-page |
| AC-157 | `range` в URL | T12 | C-page |
| AC-158 | нет/неизвестный `range` → "Last 7 days" | T12 | C-page |
| AC-159 | смена фильтра → первая страница с API | T12 | C-page |
| AC-160 | `GET /ci/runs` фильтрует по `range` | T5, T7, T11, T17 | S-query, S-store.it, S-api.it |
| AC-161 | есть раны, но ничего не подошло → "No CI runs match …" | T7, T11, T12 | S-read, C-page |
| AC-117 | details drawer | T8 | C-drawer |
| AC-118 | skeleton rows | T8, T12 | C-table |
| AC-119 | нет установок и ранов → empty state + "Set up CI for an agent" | T12 | C-page |
| AC-120 | установки есть, ранов нет → другой empty state | T12 | C-page |
| AC-121 | ошибки refresh по репозиториям + Retry, таблица остаётся | T12, T16 | C-page, C-tab |
| AC-122 | ошибка списка → error state + Retry | T12 | C-page |
| AC-123 | refresh без токена → сообщение со ссылкой, раны видны | T12 | C-page |
| AC-124 | "CI deployment", "Active in N repos", кнопки | T11, T16 | S-read, C-tab |
| AC-125 | "Fail CI on" сегментированный контрол + help | T16 | C-tab |
| AC-126 | выбор → `PUT /agents/:id` `ci_fail_on` | T16 | C-tab |
| AC-127 | строка установки | T11, T16 | S-read, C-tab |
| AC-128 | секрет не задан → предупреждение со ссылкой | T16 | C-tab |
| AC-129 | правило "Up to date" | T4, T11 | S-fresh, S-read |
| AC-130 | раннер не собран → "Unknown — runner not built" | T11, T16 | S-read, C-tab |
| AC-131 | "Update" в строке → wizard update mode для репо | T13, T16 | C-tab, C-wiz |
| AC-132 | "Update CI config" с выбором из устаревших или disabled с причиной | T11, T13, T16 | C-tab, C-wiz |
| AC-133 | история ранов агента + "Open in CI Runs" | T8, T16 | C-tab |
| AC-134 | заметка про остановку CI + ссылка на workflow-файл | T16 | C-tab |
| AC-135 | 404 для чужого workspace | T9, T10, T11, T14, T17 | S-export, S-refresh, S-read, S-routes, S-api.it |
| AC-136 | rate limits 30/30/30/5/6 → 429 | T1, T14 | S-routes |
| AC-137 | нет токена → 422 `github_token_missing` | T6, T14 | S-gh, S-routes |
| AC-138 | 422 `agent_disabled` / `provider_not_supported` | T9, T14 | S-export, S-routes |
| AC-139 | `target` ≠ `gha` → 422 | T9 | S-export, S-routes |
| AC-140 | нарушения → 422 с `details.violations` | T4, T9 | S-export, S-routes |
| AC-141 | другой агент → 409 `other_agent_installed` | T9 | S-export |
| AC-142 | install уже идёт → 409 `install_in_progress`, без записи | T9 | S-export |
| AC-143 | раннер не собран → 422 `runner_bundle_missing` | T9 | S-export |
| AC-162 | `workflow` > 20 000 → 422, issue path `workflow`, maximum 20 000 | T14 | S-routes |
| AC-144 | нет `workflow` scope → 422 `github_workflow_scope_missing` + текст | T6, T9, T15 | S-gh, S-export, C-install |
| AC-145 | GitHub 5xx/недоступен → 502, inline + Retry | T6, T13, T14, T15 | S-gh, S-routes, C-wiz, C-install |
| AC-146 | `GET /runs/:id` CI-рана → 200, `done`, `review: null`, null PR-поля | T17 | S-detail.it |
| AC-147 | нет строк `reviews`/`findings`, нет `pr_id` | T7, T17 | S-detail.it |
| AC-148 | focus trap, фокус на первый контрол шага, возврат фокуса | T13 | C-wiz |
| AC-149 | Esc/закрытие с правками → подтверждение | T13 | C-wiz |
| AC-150 | `aria-current="step"` | T3 | C-steps |
| AC-151 | причина disabled видна и связана как accessible description | T13, T15, T16 | C-wiz, C-install, C-tab |
| AC-152 | severity, verdict, статусы и секрет показаны текстом | T8, T13, T16 | C-table, C-wiz, C-tab |

## Plan-readiness
Spec status `approved`, открытых `[NEEDS CLARIFICATION]` нет ("Open questions: None"). У всех 164 AC стабильные id,
у каждого один проверяемый отклик. Конфликтов с контрактами `fe507fb`, схемой, маршрутами, `CLAUDE.md` и
do-not-touch не найдено. Недостающих shared-изменений нет: всё, что нужно задачам, есть в контрактах `fe507fb`.
Вердикт: все AC `OK`. Ниже группы с evidence и заметками о том, как AC читается.

| AC | Verdict | Evidence / note |
|---|---|---|
| AC-1…AC-5 | OK | `AgentEditor/constants.ts:11-16` (вкладки по `TAB_KEYS`, `page.tsx:25`), `AgentCiState.exportable/not_exportable_reason` (`eval-ci.ts@fe507fb`) |
| AC-6…AC-16 | OK | `CiRepoCheck` (mode, blocked_reason, installed_agent, repo.private/can_push). AC-13 и AC-14 клиент показывает независимо: по `repo.can_push` и по `installed_agent`, поэтому один `blocked_reason` не мешает |
| AC-17, AC-21 | OK (note) | "skill linked to the agent" читается как набор, который студия кладёт в промпт: linked и `enabled`, в порядке связи (`skills/repository.ts:271-292`, `specs/skills.md:76`). Только так AC-17 и AC-21 ("exactly the skill block the studio sends") выполняются вместе. D7 |
| AC-18…AC-26, AC-154 | OK | `AgentManifest` с `version`/`skill_versions` (`eval-ci.ts@fe507fb`), `formatSkillBlock` (`skills/domain.ts:220-223`), `config.ciRunnerDistDir` (`config.ts@fe507fb`), `yaml` в server |
| AC-27…AC-31, AC-163, AC-164 | OK | `CiExportPreview.violations/generated_workflow/repo.private`, `CiExportInput.workflow.max(20000)` |
| AC-32…AC-38, AC-153 | OK | `CiExportInput.triggers/post_as`, `CiSecretStatus` |
| AC-39…AC-52, AC-155 | OK | `CiExport`, `CiExportedVersion`, `ci_installations.exported_versions` (`schema/ci.ts@fe507fb`). `CiExportInput.base` игнорируется: AC-42 и non-goal требуют default branch. D15 |
| AC-53…AC-67 | OK | SHA pins найдены (D3). Шаблон в Architecture |
| AC-68…AC-74 | OK | `agent-runner/src/{run,artifact,context,index}.ts@fe507fb`. `buildResultArtifact` уже v2, verdict уже из `payload.event` (`run.ts`, до даунгрейда в `github.ts:65-70`) |
| AC-75…AC-99 | OK (note AC-83/AC-93) | `ci_runs` (`schema/ci.ts@fe507fb`), `RunTrace.config.dependencies/ci/commit_sha` (`trace.ts@fe507fb`). Повторная попытка: пока новая attempt идёт, запись показывает её как Running (AC-83). Строку `agent_runs` прошлой попытки удаляем только когда новая attempt финальна (AC-93). D17 |
| AC-100…AC-123, AC-156…AC-161 | OK (note AC-100, AC-116) | AC-100 уже сделан в `fe507fb` (`nav.ts` GLOBAL), задача только проверяет. Варианты фильтра Repository строятся на клиенте из загруженных ранов (D19), контракт не нужен |
| AC-124…AC-134 | OK (note AC-129/130) | NFR "`GET /agents/:id/ci` reads only the database" читается как "без GitHub". Таблица Inputs прямо говорит, что up-to-date check читает runner build directory, иначе AC-130 невыполним |
| AC-135…AC-145, AC-162 | OK | `ConflictError`/`ValidationError`/`NotFoundError`/`ExternalServiceError` (`platform/errors.ts`), envelope с `details` (`app.ts:184`), Zod issues в `details` (`app.ts:177`) |
| AC-146, AC-147 | OK | `getRunDetailBase` делает left join на PR и repo (`reviews/repository/run.repo.ts:232-271`), ревью нет → `review: null` (`reviews/repository.ts:94-103`). Менять reviews не нужно, нужен только `.it` тест |
| AC-148…AC-152 | OK | kit `Modal` `trapFocus` + возврат фокуса (`kit/focus-scope.ts:46-84`). Фокус на первый контрол ставит сам wizard (gotcha в T13) |

### Spec issues
Нет. Есть три места, где спека допускает одно разумное чтение. Они записаны как решения D7, D17 и NFR-note к AC-129.
Если пользователь читает их иначе, это правка спеки через `spec-creator` (REVISE), а не правка плана.

## Decisions
- D1 — Execution mode → multi-agent, implementers на `sonnet`, ≤ 5 одновременно, волны W1–W5 (user).
- D2 — Shared-изменения → не нужны. Если implementer найдёт пробел в контракте, он останавливает задачу и сообщает
  точное изменение. Main session добавляет его в `lab-L07`, worktree делает rebase (user, правило из brief).
- D3 — SHA pins (user поручил найти). Найдены 2026-12-18 через GitHub REST (`/releases/latest`, затем
  `/git/ref/tags/<tag>`; все три тега lightweight и указывают прямо на commit; `runs.using: node24`):
  - `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` — v7.0.1 (release 2026-07-20);
  - `actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` — v7.2.0 (release 2026-12-02);
  - `actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9` — v7.0.2 (release 2026-10-07).
  Нужные inputs на этих SHA есть: `ref`, `persist-credentials` (checkout), `node-version` (setup-node),
  `name`, `path`, `retention-days`, `if-no-files-found` (upload-artifact).
- D4 — Раскладка модуля → ring-папки `domain/`, `application/`, `infrastructure/`, `http/` (как `modules/eval`).
  Корневой `routes.ts` остаётся точкой входа, потому что registry `modules/index.ts` заморожен (default, not confirmed).
- D5 — DI → один getter `container.ciPorts`, он строит infrastructure-порты. Use cases (`CiExportService`,
  `CiRefreshService`, `CiQueryService`) один раз строит `routes.ts`. In-memory блокировки AC-97 и AC-142 живут
  в этих экземплярах (default, not confirmed).
- D6 — GitHub → новый fail-fast адаптер `server/src/adapters/github/ci-actions.ts` на Octokit: без retry и throttle,
  с `AbortSignal` и таймаутом. Ошибки — `AppError` с `details.reason` (словарь в Architecture). Существующий
  `container.github()` не используется: он отдаёт 500 `config_error` без токена, а AC-137 требует 422 (default, not confirmed).
- D7 — Набор скиллов → `container.skillsForAgent.forAgent` (linked + enabled, порядок связи, `text` = `formatSkillBlock`)
  (default, not confirmed; см. Plan-readiness).
- D8 — YAML манифеста → самопроверяющий сериализатор. Сначала читаемый стиль (`yaml` `stringify`, `lineWidth: 0`),
  затем `parse` и сравнение. Если текстовое поле не совпало, оно пишется double-quoted scalar (default, not confirmed).
- D9 — Проверка workflow → одна реализация на сервере (`domain/workflow-check.ts`). Клиент получает нарушения
  из `POST /agents/:id/export-ci/preview` с debounce 2 с после правки. Второй реализации на клиенте нет:
  в client нет YAML-парсера, а новых зависимостей добавлять нельзя (default, not confirmed).
- D10 — Скачивание zip → функция `apiFetchBlob`, добавленная в конец `client/src/lib/api.ts`. По `client/CLAUDE.md`
  `fetch` вызывает только `api.ts`. Этого файла нет в списке owned спеки, поэтому нужно согласие пользователя.
  Альтернатива: `fetch` прямо в `lib/hooks/ci.ts`, это нарушает `client/CLAUDE.md` (default: adopt, not confirmed).
- D11 — Общие таблица и drawer CI-ранов → `client/src/app/ci-runs/_components/{CiRunsTable,CiRunDrawer}` и
  `client/src/components/ci-runs/`. Вкладка CI агента импортирует их через `@/app/ci-runs/...` (app → app разрешено
  frontend-ui-architecture §7), так всё остаётся в owned-путях спеки. Альтернатива `client/src/components/ci-runs/`
  вне owned-путей (default, not confirmed).
- D12 — Wizard лежит в `client/src/app/agents/[id]/_components/ExportWizard/`, рядом с `AgentEditor`. Состояние и
  данные — в `useExportWizard`, шаги — презентационные компоненты (default, not confirmed).
- D13 — Preview для репозитория, где установлен другой агент → 409 `conflict` с `details.reason = 'other_agent_installed'`,
  как у install (AC-141): в `CiExportPreview.mode` нет значения `blocked` (default, not confirmed).
- D14 — Нечитаемый YAML в отредактированном workflow → нарушения `permissions` и `fork_guard`. В сообщении строка
  ошибки парсера, правила `untrusted_interpolation`, `foreign_secret` и `pull_request_target` проверяются по сырому
  тексту (default, not confirmed).
- D15 — `CiExportInput.base` игнорируется, всегда default branch репозитория (default, not confirmed).
- D16 — `GET /ci/runs?agent_id=<не из workspace>` и `POST /ci/refresh {agent_id: чужой}` → 404 `not_found` (AC-135)
  (default, not confirmed).
- D17 — Повторная попытка (AC-83 + AC-93). Пока новая attempt queued или in progress, `ci_runs` показывает её как
  `running` и хранит `agent_run_id` прошлой попытки. Когда она финальна, одна транзакция удаляет старую строку
  `agent_runs` и пишет новый итог (default, not confirmed).
- D18 — "Active in N repos" → ICU plural (`one {# repo}`, `other {# repos}`), как велит `client/INSIGHTS.md` 2026-11-29
  (default, not confirmed).
- D19 — Варианты фильтра Repository → уникальные `repo` загруженных ранов плюс текущее значение из URL
  (default, not confirmed).
- D20 — Refresh при открытии → `useCiRefreshOnMount` с ref-guard: ровно один POST за монтирование, в том числе под
  React StrictMode (default, not confirmed).
- D21 — Серверные тесты → фейки своих портов и голый `Fastify()` с decorated `container`. Новых полей в
  `ContainerOverrides` нет. Реальный Postgres — для store и сквозных `.it`. `buildApp` — только для AC-146/147
  (default, not confirmed).
- D22 — AC-20 тестируется на сервере тем же путём, что `loadAgentManifest` раннера (`yaml.parse` +
  `AgentManifest.safeParse`), без импорта `agent-runner/src` из server: server CI не ставит зависимости раннера
  (default, not confirmed).
- D23 — Workflow template version = 1 (`CI_WORKFLOW_TEMPLATE_VERSION`). Любая правка шаблона (в том числе смена pins)
  поднимает версию (default, not confirmed).
- D24 — Строки UI → весь каталог `ci.json` пишет T3 в W1, legacy-ключи удаляются там же. Позже `ci.json` никто
  не правит. Если ключа не хватает, implementer сообщает об этом, и `/run-plan` после волны отдаёт однострочный
  фикс отдельному implementer (default, not confirmed).

## Recommendations
- Adopted (default, not confirmed): D4–D24. Главные:
  - переиспользовать `formatSkillBlock` через `SkillsForAgent`, `FflateZipReader` (капы AC-87), `client/src/lib/line-diff.ts`
    (AC-30), `relative-time.ts` (AC-99/127), `github-urls.ts`, `components/confirm-dialog` (AC-38/149), kit `Modal`/`Drawer`,
    `SeverityCounts` + `SEV` (AC-111), `formatUsd` (AC-112);
  - одна реализация проверки workflow на сервере (D9);
  - самопроверяющий YAML-сериализатор (D8);
  - фазировка по кольцам: контракты модуля → домен → адаптеры → use cases → HTTP, клиент параллельно.
- Not adopted:
  - клиентская копия проверки workflow (нужен YAML-парсер, то есть новая зависимость);
  - новый shared-контракт для списка репозиториев в фильтре (контракт заморожен, D19 закрывает AC-116);
  - новые поля `ContainerOverrides` (D21);
  - отдельный маршрут "check workflow" (его нет в спеке, preview его заменяет).

## Architecture changes

### Server: новый модуль `server/src/modules/ci/` (owned B)
```
routes.ts                      http: регистрирует http/*-routes, строит 3 use case один раз (D5)
constants.ts                   domain: литералы, лимиты, pins, rate limits, тексты причин
domain/types.ts                domain: все доменные типы портов (T1)
domain/github-failure.ts       domain: словарь reason ошибок GitHub + githubFailureOf(err) (T1)
domain/slug.ts                 AC-18
domain/manifest.ts             AC-20 (D8)
domain/hashing.ts              sha256 hex, git blob sha, runner digest (AC-154)
domain/bundle.ts               buildExportFiles: порядок AC-17, skill/memory/runner/workflow файлы
domain/workflow.ts             генератор шаблона (AC-53…66)
domain/workflow-check.ts       AC-26 (D14)
domain/freshness.ts            AC-129
domain/installation-status.ts  AC-79
domain/ingest.ts               AC-82…89 решения по рану
domain/run-rows.ts             AC-90…92 строки ci_runs/agent_runs/RunTrace
domain/runs-query.ts           AC-104 cursor, AC-160 range, display status (AC-114)
application/ports.ts           порты + re-export доменных типов (T1)
application/export-service.ts  repo-check, preview, install, zip
application/refresh-service.ts refresh
application/query-service.ts   agent CI state, runs list
infrastructure/repository.ts   DrizzleCiStore (ci_installations, ci_runs; agent_runs/run_traces для CI — свой путь записи по спеке)
infrastructure/unit-of-work.ts DrizzleCiUnitOfWork
infrastructure/mappers.ts      row ↔ domain
infrastructure/runner-bundle.ts FsRunnerBundleReader(config.ciRunnerDistDir)
infrastructure/zip-writer.ts   FflateZipWriter (fflate zipSync, фиксированный mtime)
http/schemas.ts                response-схемы = shared контракты
http/export-routes.ts          repo-check, preview, install, zip, GET /agents/:id/ci
http/runs-routes.ts            GET /ci/runs, POST /ci/refresh
```
Плюс `server/src/adapters/github/ci-actions.ts` (D6) и append-only getter `ciPorts` в `server/src/platform/container.ts`.

### Порты (`application/ports.ts`, T1). Названия и сигнатуры обязательны для T6, T7, T9–T11, T14
```ts
/** Re-export of domain types (server/INSIGHTS 2026-12-03: types live in domain, ports re-export). */
export type { CiAgentConfig, CiSkillForExport, RunnerFile, RunnerBundle, InstallationRecord, InstallWrite,
  WorkflowRunMeta, ResultArtifactFetch, StoredAttempt, CiRunWrite, CiRunRecord, AgentRunWrite, CiRunsFilter,
  RunsCursor } from '../domain/types.js';

export interface CiAgentDirectory {
  get(workspaceId: string, agentId: string): Promise<CiAgentConfig | undefined>;
  namesOf(workspaceId: string, agentIds: string[]): Promise<Map<string, string>>;
}
export interface CiSkillSource { forAgent(workspaceId: string, agentId: string): Promise<CiSkillForExport[]>; }
export interface CiRunnerBundleReader { read(): Promise<RunnerBundle>; }
export interface CiArtifactReader {              /** FflateZipReader структурно */
  list(bytes: Uint8Array, maxEntries: number): { name: string; size: number }[];
  read(bytes: Uint8Array, name: string, maxBytes: number): Uint8Array;
}
export interface CiZipWriter { write(files: { path: string; bytes: Uint8Array }[]): Uint8Array; }
export interface CiGitHub {
  getRepo(repo: string): Promise<CiRepoInfo>;
  getRepoById(githubRepoId: number): Promise<CiRepoInfo>;
  secretStatus(repo: string, secretName: string): Promise<CiSecretStatus>;     /** 403/404 → 'unknown', не бросает */
  branchHead(repo: string, branch: string): Promise<string | null>;            /** null, если ветки нет */
  fileExists(repo: string, path: string, ref: string): Promise<boolean>;
  commitToBranch(repo: string, input: { branch: string; parentSha: string; createBranch: boolean; message: string;
    files: { path: string; bytes: Uint8Array }[]; deletePaths: string[] }): Promise<{ commitSha: string; blobShas: Record<string, string> }>;
  findOpenPull(repo: string, branch: string): Promise<{ number: number; url: string } | null>;
  openPull(repo: string, input: { head: string; base: string; title: string; body: string }): Promise<{ number: number; url: string }>;
  pullState(repo: string, pullNumber: number): Promise<'open' | 'closed'>;    /** merged → 'closed' */
  listWorkflowRuns(repo: string, workflowFile: string, input: { createdFrom: string; perPage: number }): Promise<WorkflowRunMeta[]>;
  fetchResultArtifact(repo: string, runId: number, input: { name: string; maxZipBytes: number }): Promise<ResultArtifactFetch>;
  blobShasAt(repo: string, ref: string, dirs: string[]): Promise<Map<string, string>>; /** path → blob sha обычных файлов в dirs */
}
export type CiGitHubFactory = () => Promise<CiGitHub>;  /** нет токена → ValidationError { reason: 'github_token_missing' } */
export interface CiStore {
  installationByRepoId(ws: string, githubRepoId: number): Promise<InstallationRecord | undefined>;
  installationsOfAgent(ws: string, agentId: string): Promise<InstallationRecord[]>;
  installationsOfWorkspace(ws: string): Promise<InstallationRecord[]>;
  saveInstall(ws: string, input: InstallWrite): Promise<InstallationRecord>;   /** insert (status 'pending') или update + append exported version */
  saveRefreshState(ws: string, installationId: string, input: { repo: string; status: CiInstallationStatus;
    openrouterSecret: CiSecretStatus; lastRefreshedAt: string }): Promise<void>;
  storedAttempts(ws: string, githubRunIds: number[]): Promise<Map<number, StoredAttempt>>;
  replaceRun(ws: string, run: CiRunWrite): Promise<void>;                     /** upsert по (workspace_id, github_run_id) */
  removeRun(ws: string, githubRunId: number): Promise<void>;
  insertCiAgentRun(ws: string, run: AgentRunWrite): Promise<string>;          /** source 'ci', status 'done', pr_id/batch_id/multi_agent_run_id null */
  saveCiTrace(agentRunId: string, trace: RunTrace): Promise<void>;
  deleteAgentRun(ws: string, agentRunId: string): Promise<void>;
  listRuns(ws: string, filter: CiRunsFilter): Promise<{ items: CiRunRecord[]; next: RunsCursor | null }>;
  lastRunsOfInstallations(ws: string, installationIds: string[]): Promise<Map<string, CiRunRecord>>;
  hasRuns(ws: string): Promise<boolean>;
  hasInstallations(ws: string): Promise<boolean>;
}
export interface CiUnitOfWork { run<T>(work: (store: CiStore) => Promise<T>): Promise<T>; }
export interface CiPorts { store: CiStore; uow: CiUnitOfWork; agents: CiAgentDirectory; skills: CiSkillSource;
  runner: CiRunnerBundleReader; github: CiGitHubFactory; artifacts: CiArtifactReader; zip: CiZipWriter; now: () => Date; }
```
Доменные типы (`domain/types.ts`, T1). Время в write/record-типах хранится ISO-строкой, в `Date` её переводит репозиторий:
- `CiAgentConfig { id, name, enabled, provider: Provider, model, systemPrompt, strategy, ciFailOn: CiFailOn, version }`;
- `CiSkillForExport { name, version, text }`;
- `RunnerFile { path /* относительный, '/' */, bytes: Uint8Array }`;
- `RunnerBundle { available: boolean; files: RunnerFile[] }`;
- `InstallationRecord` = поля `CiInstallation` в camelCase + `workspaceId`, `exportedVersions: CiExportedVersion[]`;
- `InstallWrite { agentId, repo, githubRepoId, baseBranch, prNumber, prUrl, postAs, triggers, agentVersion, workflowVersion,
  exportedVersion: CiExportedVersion, now: string }`;
- `WorkflowRunMeta { id, attempt, status, conclusion: string | null, event, path, headSha, headRepoId: number | null,
  repoId, pullNumbers: number[], displayTitle, htmlUrl, startedAt: string | null, createdAt }`;
- `ResultArtifactFetch = { kind: 'absent' } | { kind: 'expired' } | { kind: 'too_large' } | { kind: 'zip'; bytes: Uint8Array }`;
- `StoredAttempt { githubRunId, runAttempt, status: CiRunStatus, verification: CiVerification | null, agentRunId: string | null, final: boolean }`;
- `CiRunWrite` = колонки `ci_runs` в camelCase (`ciInstallationId`, `agentId`, `agentRunId`, `agentName`, `repo`, `githubRepoId`,
  `githubRunId`, `runAttempt`, `prNumber`, `prTitle`, `headSha`, `ranAt`, `status`, `verdict`, `verification`, `reason`,
  `findingsCount`, `blockers`, `critical`, `warning`, `suggestion`, `costUsd`, `durationMs`, `tokensIn`, `tokensOut`, `provider`,
  `model`, `agentVersion`, `runnerVersion`, `runnerDigest`, `skillVersions`, `githubUrl`, `source: 'gha'`);
- `CiRunRecord = CiRunWrite & { id: string; ingestedAt: string }`;
- `AgentRunWrite { agentId, ranAt, provider, model, durationMs, tokensIn, tokensOut, costUsd, findingsCount, blockers, score, grounding }`;
- `CiRunsFilter { agentId?, repo?, status?: CiRunsStatusFilter, since: string | null, cursor: RunsCursor | null, limit }`;
- `RunsCursor { ranAt: string | null; githubRunId: number }`.

### Словарь ошибок GitHub (адаптер бросает, use cases читают через `githubFailureOf`)
| Ситуация | Ошибка | HTTP |
|---|---|---|
| нет `GITHUB_TOKEN` в SecretsProvider | `ValidationError(msg, { reason: 'github_token_missing' })` | 422 (AC-137) |
| 404 (или 403 без доступа) на `/repos/{o}/{r}` | `NotFoundError(msg, { reason: 'repo_not_found' })` | 404 (AC-12) |
| 404 на прочих эндпоинтах | `NotFoundError(msg, { reason: 'not_found' })` | 404 |
| 401/403 (не rate limit) | `ExternalServiceError(msg, { reason: 'forbidden', status })` | 502 |
| rate limit (403/429 с `x-ratelimit-remaining: 0`, `retry-after` или secondary limit) | `ExternalServiceError(msg, { reason: 'rate_limited', retry_at: ISO })` | 502 |
| 5xx, сеть, таймаут | `ExternalServiceError(msg, { reason: 'unavailable', status })` | 502 (AC-145) |
| отказ записи `.github/workflows/*` без workflow scope (403/404/422 с "workflow" в сообщении на шагах tree/commit/ref) | `ValidationError(msg, { reason: 'github_workflow_scope_missing' })` | 422 (AC-144) |

В сообщениях нет токена, заголовков и подписанных URL артефактов. Объекты ошибок Octokit не логируются целиком.

### Маршруты (все workspace-scoped, envelope `{ error: { code, message, details } }`)
| Маршрут | Body/Query → Response | Rate limit |
|---|---|---|
| `GET /ci/repo-check?repo=&agent_id=` | `CiRepoCheckQuery` → `CiRepoCheck` | 30/min |
| `POST /agents/:id/export-ci/preview` | `CiExportInput` → `CiExportPreview` | 30/min |
| `POST /agents/:id/export-ci` | `CiExportInput` → 201 `CiExport` | 5/min |
| `POST /agents/:id/export-ci/zip` | `CiExportInput` → `application/zip`, `Content-Disposition: attachment; filename="devdigest-ci-<slug>.zip"` | 30/min |
| `GET /agents/:id/ci` | → `AgentCiState` (без GitHub) | — |
| `GET /ci/runs` | `CiRunsQuery` → `CiRunsPage` (без GitHub) | — |
| `POST /ci/refresh` | `CiRefreshInput` (уже `.nullish()`) → `CiRefreshResult` | 6/min |

### Статус рана: одна таблица для сервера (фильтр, T5/T7) и клиента (отображение, T8)
| Отображение | Условие на `ci_runs` |
|---|---|
| Unverified | `verification = 'unverified'` |
| Running | `verification` не `'unverified'` и `status = 'running'` |
| Failed | `verification` не `'unverified'` и `status = 'failed'` |
| Completed | `verification = 'verified'` и `status in ('succeeded','no_findings')` |

`status` проверенного или распарсенного рана: `findings_count = 0` → `no_findings`, иначе `succeeded`.
Unverified без распарсенного файла → `failed`. Причины (AC-85/86/87, тексты точно из спеки): "Cancelled — a newer run replaced it",
"No result file — see the job log", "Result file expired (kept 30 days)", "Invalid result file". Причины AC-88 и AC-89
собираются из фиксированных шаблонов в `constants.ts` и называют проверку или путь, например
`"Head commit does not match the run"`, `"<path> differs from the exported version"`, `"<path> is missing at the head commit"`.

### Шаблон workflow (T4, `domain/workflow.ts`; `post_as = github_review`, triggers по умолчанию)
```yaml
# DevDigest CI review — generated by DevDigest, workflow template v1, agent <agent-slug>.
# DevDigest compares this file with the exported copy on every run; an edited copy makes its runs Unverified.
name: DevDigest Review

on:
  pull_request:
    types: [opened, synchronize]

permissions:
  contents: read
  pull-requests: write

jobs:
  devdigest-review:
    if: github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    timeout-minutes: 15
    concurrency:
      group: devdigest-review-${{ github.event.pull_request.number }}
      cancel-in-progress: true
    steps:
      - name: Check out the base commit
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          ref: ${{ github.event.pull_request.base.sha }}
          persist-credentials: false
      - name: Set up Node.js
        uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 22
      - name: Run the DevDigest review
        env:
          OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          PR_NUMBER: ${{ github.event.pull_request.number }}
          DEVDIGEST_POST_AS: github_review
        run: |
          if ls .devdigest/agents/*.yaml > /dev/null 2>&1; then
            node .devdigest/runner/index.js
          else
            echo "::notice::DevDigest is not installed on the base branch yet"
          fi
      - name: Upload the result file
        if: ${{ !cancelled() }}
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: devdigest-result
          path: devdigest-result.json
          retention-days: 30
          if-no-files-found: ignore
```
Варианты: `reopened` добавляется в `types` (AC-53). `post_as = none` → `pull-requests: read` (AC-55) и `DEVDIGEST_POST_AS: none`.
`pr_comment` → `DEVDIGEST_POST_AS: pr_comment`. Check name = id джобы `devdigest-review` (AC-36).

### Манифест (T4, `.devdigest/agents/<agent-slug>.yaml`)
Поля `AgentManifest`: `name`, `provider`, `model`, `system_prompt`, `strategy`, `ci_fail_on`, `version`, `skills` (slugs в порядке связи),
`skill_versions` (slug → version). Над полями одна строка комментария "generated by DevDigest". Байты — UTF-8 без BOM.
Скилл-файл `.devdigest/skills/<skill-slug>.md` = `CiSkillForExport.text`. `memory.jsonl` = 0 байт. Runner-файлы — байты
из `config.ciRunnerDistDir` по пути `.devdigest/runner/<rel>`.

### Client (owned B + согласованные append-only)
```
client/src/lib/hooks/ci.ts (+ ci.test.ts)                         T3, импорт напрямую, не через barrel
client/src/lib/api.ts                                             T3, append apiFetchBlob (D10)
client/messages/en/ci.json                                        T3, полный каталог (D24)
client/messages/en/agents.json                                    T3, append editor.tabs.ci
client/src/vendor/ui/ExportWizardSteps.tsx (+ test)               T3, aria-current
client/src/components/ci-runs/**                                    T8 (status, links, format)
client/src/components/ci-runs/CiRunsTable/**, CiRunDrawer/** T8
client/src/app/ci-runs/page.tsx, _components/CiRunsView/**        T12
client/src/app/agents/[id]/_components/ExportWizard/**            T13 (Preview/Install stubs), T15 (Preview/Install)
client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/**  T16
client/src/app/agents/[id]/_components/AgentEditor/{constants.ts,AgentEditor.tsx}  T16 append-only
```

## Common brief (dispatcher вставляет этот блок в prompt каждого implementer)
- Worktree: `C:\Users\music\emdash\worktrees\dev-digest-fb5fbd4d\emdash-chilly-views-win-xr75c`. Ветка содержит
  `lab-L07@fe507fb` (P1). Спека: `specs/export-to-ci.md` (SPEC-07). План: `docs/plans/export-to-ci.md`, твоя задача
  и разделы Architecture, Decisions.
- Перед работой прочитай `CLAUDE.md` в корне, `CLAUDE.md` и `INSIGHTS.md` своего модуля (`server/`, `client/`,
  `agent-runner/` + `agent-runner/insights/INSIGHTS.md`).
- **FROZEN, не править никогда:**
  - `server/src/vendor/shared/**`, `client/src/vendor/shared/**`;
  - `server/src/db/schema/**`, `server/src/db/migrations/**`;
  - `client/src/vendor/ui/nav.ts`, `client/messages/en/shell.json`, `client/src/lib/hooks/index.ts`;
  - `server/src/modules/reviews/**`, `server/src/modules/pulls/**`, `client/src/app/repos/[repoId]/pulls/**`;
  - `server/src/modules/index.ts`, `server/src/platform/config.ts`, `server/package.json`, lockfiles,
    onion baselines (`server/.dependency-cruiser-known-violations.json`, `.onion-conventions-known.json`, `.shared-parity-known.json`).
  Не хватает shared-изменения → остановись и сообщи точное изменение (файл, схема, поле). Не обходи это.
- Правь только свои Owned paths. Нужен файл вне них → остановись и сообщи.
- Код, комментарии, сообщения — на английском. Комментарии только JSDoc `/** */` с `@param`/`@returns`, никогда `//`.
- Без новых зависимостей, без `pnpm install`/`npm ci`, без миграций, без запуска API/web, без коммитов, без вызовов GitHub
  (тесты — только фейки или loopback-сервер).
- Секреты только через `SecretsProvider`. Server не читает `process.env` вне `platform/config.ts`.
  Исключение: `agent-runner` читает env CI (см. `agent-runner/CLAUDE.md`).
- Server: после правок `cd server && bash ../.claude/skills/onion-architecture/scripts/check-boundaries.sh` — 0 новых нарушений.
  Если `pnpm exec vitest` падает с `ERR_PNPM_IGNORED_BUILDS`, запускай `node node_modules/vitest/vitest.mjs run <file>`
  (server/INSIGHTS 2026-11-29). Файлы с `\` и `\u…` пиши через Write, не heredoc, и потом grep на невидимые символы
  (server/INSIGHTS 2026-11-27). После правки CRLF-файлов смотри `git diff --stat`.
- Client: из `@devdigest/shared` только `import type` (client/INSIGHTS 2026-11-22). Строки только из `ci.json`
  (namespace `ci`). Не хватает ключа → сообщи, `ci.json` правит только T3 (D24). Vitest фильтруй по имени файла:
  пути со скобками не матчатся (client/INSIGHTS 2026-12-05).
- В отчёте перечисли изменённые файлы, запущенные команды с результатом и закрытые AC id.

## Tasks

### Phase 1 — Фундамент (W1)

#### T1 — Server: каркас модуля `ci` (константы, доменные типы, порты)
- Action:
  1. `server/src/modules/ci/constants.ts`, только литералы с JSDoc:
     - `CI_BRANCH = 'devdigest/ci'`, `CI_CHECK_NAME = 'devdigest-review'`, `CI_WORKFLOW_FILE = 'devdigest-review.yml'`,
       `CI_WORKFLOW_PATH = '.github/workflows/devdigest-review.yml'`, `CI_PR_TITLE = 'Add DevDigest CI review'`;
     - `CI_RESULT_ARTIFACT = 'devdigest-result'`, `CI_RESULT_FILE = 'devdigest-result.json'`,
       `CI_WORKFLOW_TEMPLATE_VERSION = 1` (D23);
     - `CI_ACTION_PINS` — три объекта `{ action, sha, tag }` из D3;
     - `CI_RUNS_PER_REFRESH = 30`, `CI_RESULT_MAX_BYTES = 256 * 1024`, `CI_RESULT_MAX_ZIP_ENTRIES = 16`,
       `CI_WORKFLOW_MAX_CHARS = 20000`, `CI_RUNS_PAGE_SIZE = 50`, `CI_OPENROUTER_SECRET = 'OPENROUTER_API_KEY'`;
     - `CI_RATE_LIMITS = { repoCheck: 30, preview: 30, zip: 30, install: 5, refresh: 6 }`, все `{ max, timeWindow: '1 minute' }`;
     - тексты причин из раздела "Статус рана" (AC-85/86/87 дословно из спеки, шаблоны AC-88/89).
  2. `server/src/modules/ci/domain/types.ts` — все доменные типы из Architecture. Только типы и `import type`
     из `@devdigest/shared`.
  3. `server/src/modules/ci/domain/github-failure.ts`: `CI_GITHUB_REASONS` (`as const`: `github_token_missing`, `repo_not_found`,
     `not_found`, `forbidden`, `rate_limited`, `unavailable`, `github_workflow_scope_missing`), тип `CiGitHubReason`,
     чистая `githubFailureOf(err: unknown): { reason: CiGitHubReason; retryAt: string | null; message: string } | null`
     (читает `details.reason`/`details.retry_at` у объекта-ошибки). Без импорта `platform/errors`.
  4. `server/src/modules/ci/application/ports.ts` — интерфейсы ровно как в Architecture → Порты, с JSDoc на каждом методе
     (контракт ошибок из словаря) и re-export доменных типов.
  5. Тест `server/test/ci-constants.test.ts`:
     - pins — 40 hex-символов, tag вида `vN.N.N`, три ожидаемых action;
     - лимиты: 20000, 256 KiB, 30, 50;
     - rate limits AC-136;
     - `githubFailureOf` на объектах с и без `details.reason`.
- Satisfies: AC-62, AC-136 (константы). Enables AC-10…AC-17, AC-20…AC-27, AC-42…AC-67, AC-79…AC-99, AC-104, AC-116, AC-124…AC-147,
  AC-154, AC-155, AC-160…AC-164 · Decisions: D3, D4, D5, D6, D23
- Module: server
- Type: backend
- Skills to use: onion-architecture, fastify-best-practices, drizzle-orm-patterns, zod, typescript-expert, security
- Owned paths: `server/src/modules/ci/constants.ts`, `server/src/modules/ci/domain/types.ts`, `server/src/modules/ci/domain/github-failure.ts`,
  `server/src/modules/ci/application/ports.ts`, `server/test/ci-constants.test.ts`
- Depends-on: —
- Known gotchas:
  - доменные типы живут в `domain/`, `ports.ts` только реэкспортирует: `domain-not-to-outer-rings` запрещает domain → ports
    даже для типов (server/INSIGHTS 2026-12-03);
  - никаких строк из Drizzle-типов в портах;
  - `routes.ts` (stub) не трогать: им владеет T14.
- Acceptance:
  - `cd server && pnpm typecheck` → 0 ошибок;
  - `cd server && pnpm exec vitest run test/ci-constants.test.ts` → зелёный (AC-62, AC-136);
  - `cd server && bash ../.claude/skills/onion-architecture/scripts/check-boundaries.sh` → 0 новых нарушений.

#### T2 — agent-runner: provenance, verdict, канарейка секретов, post-as, CLAUDE.md
- Action:
  1. Новый `agent-runner/src/provenance.ts`: `resolveProvenance(env, event)` → `ArtifactProvenance`.
     - `repoId` ← `GITHUB_REPOSITORY_ID`, `runId` ← `GITHUB_RUN_ID`, `runAttempt` ← `GITHUB_RUN_ATTEMPT`: строгий парсинг
       `/^[1-9]\d*$/` + `Number.isSafeInteger`;
     - `headSha` ← `pull_request.head.sha` из payload `GITHUB_EVENT_PATH`: ровно 40 hex;
     - чего-то нет или значение кривое → `RunnerError` с именем переменной, без её значения (AC-69, AC-70).
  2. `context.ts`: расширить тип payload полем `pull_request.head.sha`. Вынести `readEventPayload` для повторного
     использования (payload читается один раз).
  3. `run.ts`:
     - provenance разрешается первым шагом внутри `try`, до манифеста, diff, LLM, записи файла и постинга;
     - `PLACEHOLDER_PROVENANCE` удалить из production-пути. Опциональный `deps.provenance` оставить только как override
       для тестов, с JSDoc;
     - verdict в артефакте остаётся `payload.event` (AC-71), добавить JSDoc-обоснование;
     - `agent_version`/`skill_versions` из манифеста или null (AC-72, уже так, закрепить тестом).
  4. Новый `agent-runner/src/redact.ts`: `createRedactor(values: (string | undefined)[])` → `(text: string) => string`,
     заменяет каждое непустое значение секрета на `***`. Применить:
     - к телу review и comment перед постингом (`payload.body`, `comments[].body`);
     - к строковым полям артефакта перед `writeFile` (артефакт перепроверить `CiResultArtifact.safeParse`);
     - к сообщению ошибки `RunCiFailure.error`;
     - ко всем `console.log`/`console.error` в `index.ts` (AC-73).
     Секреты: `OPENROUTER_API_KEY`, `GITHUB_TOKEN` из env.
  5. `index.ts`: `DEVDIGEST_POST_AS` → `resolvePostAs` (уже есть). Неизвестное значение → `github_review`, это отражено
     в JSDoc. Покрыть тестом три режима и неизвестное значение.
  6. Убрать устаревшие ссылки на `server/src/modules/ci/constants.ts`, `workflow.ts`, `manifest.ts` в JSDoc
     (`index.ts`, `manifest.ts`, `context.ts`). Новые реальные пути: `server/src/modules/ci/domain/workflow.ts`,
     `server/src/modules/ci/domain/manifest.ts`.
  7. `agent-runner/CLAUDE.md`:
     - сборка даёт `dist/index.js` + chunk `<n>.index.js` + `dist/package.json` (`{"type":"module"}`); все файлы `dist/`
       экспортируются в `.devdigest/runner/`;
     - env-контракт: `OPENROUTER_API_KEY`, `GITHUB_TOKEN`, `PR_NUMBER`, `DEVDIGEST_POST_AS` + стандартные `GITHUB_*`;
     - provenance, канарейка;
     - "Read when" указывает на `server/src/modules/ci/domain/`.
  8. Тесты (vitest, фейки fs/fetch/LLM):
     - `provenance.test.ts`: каждая переменная отсутствует, нулевая, нечисловая; sha не 40 hex;
     - `run.test.ts`, дополнить:
       - результат валиден по v2 и несёт provenance из env (AC-68, AC-69);
       - сбой provenance → exitCode 1, `writeFile` и `fetch` не вызваны (AC-70);
       - без находок → `verdict: 'APPROVE'`, хотя запостили `COMMENT` (AC-71);
       - gate → `REQUEST_CHANGES` + exit 1, иначе 0 (AC-74);
       - версии (AC-72);
     - `redact.test.ts` + сценарий в `index.test.ts`: канареечные значения секретов эхом идут из фейкового LLM и тела
       ошибки fetch; ни в файле результата, ни в постах, ни в перехваченных stdout/stderr их нет (AC-73).
- Satisfies: AC-68, AC-69, AC-70, AC-71, AC-72, AC-73, AC-74 (и env-контракт AC-61)
- Module: agent-runner
- Type: core
- Skills to use: typescript-expert, zod, security
- Owned paths: `agent-runner/src/**`, `agent-runner/CLAUDE.md`
- Depends-on: —
- Known gotchas:
  - сужать union по `result.artifact === null`, не по `error` (agent-runner INSIGHTS);
  - `pnpm typecheck` требует `reviewer-core/node_modules`, он уже установлен (P2);
  - не трогать grounding/`assemblePrompt`/`INJECTION_GUARD` (`agent-runner/CLAUDE.md`);
  - секреты читаются только из env CI, это легальное исключение. Никогда не логировать значения;
  - `agent-runner/README.md` и `insights/` не править (doc-writer и `/engineering-insights` позже).
- Acceptance:
  - `cd agent-runner && pnpm typecheck && pnpm test && pnpm build` → зелёные (AC-68…AC-74);
  - `ls agent-runner/dist` показывает `index.js`, один `*.index.js` и `package.json`.

#### T3 — Client: hooks, api blob, каталог строк, ExportWizardSteps a11y
- Action:
  1. `client/src/lib/hooks/ci.ts` (TanStack Query 5, только `import type` из `@devdigest/shared`):
     - `ciKeys`: `all ['ci']`, `repoCheck(agentId, repo)`, `preview(agentId, input)`, `agentState(agentId)`, `runs(params)`;
     - `useCiRepoCheck(agentId, repo | null)`: GET, `enabled: repo !== null`, `retry: false`;
     - `useCiPreview(agentId, input | null)`: POST как query, `enabled: input !== null`, `placeholderData: keepPreviousData`,
       `retry: false`, `staleTime: Infinity`;
     - `useCiInstall(agentId)`: mutation 201 → `CiExport`, `meta.skipToast: () => true` (ошибки inline, AC-48/144/145).
       `onSuccess` инвалидирует `ciKeys.agentState(agentId)` и `['ci','runs']`;
     - `useCiZipDownload(agentId)`: `apiFetchBlob` → object URL → `<a download="devdigest-ci-<slug>.zip">` → revoke.
       Slug берётся из пути манифеста preview (AC-51);
     - `useAgentCiState(agentId)`;
     - `useCiRuns(params)`: `useInfiniteQuery`, `next_cursor`, `limit` 50 (AC-104);
     - `useCiRefresh()`: mutation `POST /ci/refresh`. `meta.skipToast` для 4xx: ошибка токена inline (AC-123).
       `onSuccess` инвалидирует `['ci','runs']` и `['ci','agent']`;
     - `useCiRefreshOnMount(scope)`: один POST за монтирование, ref-guard от двойного эффекта StrictMode (D20, AC-75, AC-76).
       Отдаёт `{ refresh, result, isRefreshing, error }` для кнопки Refresh (AC-77);
     - ни одного `refetchInterval` (AC-78).
  2. `client/src/lib/api.ts` — append-only `apiFetchBlob(path, init): Promise<Blob>` с тем же разбором envelope в `ApiError`
     (D10; если пользователь отклонит D10 — та же функция приватно в `lib/hooks/ci.ts`).
  3. `client/messages/en/ci.json` — переписать целиком. Legacy-ключи (`publishDialog`, `exportWizard.blockMergeDesc`,
     `ciTab.*`, `runs.autoRefresh`, `runs.table.source`) удалить: ни один компонент их не использует. Каталог ниже,
     ключи обязательны для T8, T12, T13, T15, T16. Тексты AC — дословно.
     - `common`: `refresh` "Refresh", `refreshing` "Refreshing…", `retry` "Retry", `lastRefreshed` "Last refreshed {time}",
       `copy` "Copy", `copied` "Copied", `cancel` "Cancel", `tokenMissing` "Add a GitHub token in Settings → API Keys",
       `tokenMissingRuns` "Add a GitHub token in Settings → API Keys to load CI runs", `apiKeysLink` "Settings → API Keys",
       `refreshError` "Could not refresh {repo}: {message}", `rateLimited` "GitHub rate limit reached, try again after {time}",
       `dash` "—";
     - `status`: `running` "Running", `completed` "Completed", `failed` "Failed", `unverified` "Unverified";
     - `verdict`: `APPROVE` "Approved", `COMMENT` "Commented", `REQUEST_CHANGES` "Changes requested";
     - `installStatus`: `pending` "Pending PR", `active` "Active", `closed` "Closed", `removed` "Removed";
     - `secret`: `set` "set", `not_set` "not set", `unknown` "unknown", `ready` "ready";
     - `failOn`: `never` "Never", `critical` "Critical", `warning` "Warning +", `any` "Any";
     - `runs`:
       - `title` "CI Runs", `subtitle` "Agent reviews executed inside CI · not local runs";
       - `emptyTitle` "No CI runs yet", `emptyBody` "Once you export an agent to CI, every automated review shows up here.",
         `emptyAction` "Set up CI for an agent",
         `emptyInstalledBody` "Runs appear here after the DevDigest workflow runs on a pull request and you refresh.";
       - `noMatch` "No CI runs match the selected time range and filters", `listError` "Could not load CI runs",
         `loadMore` "Load more";
       - `filters.{agent,allAgents,repo,allRepos,status,allStatuses,range}`;
       - `range.{24h,7d,30d,all}` = "Last 24 hours", "Last 7 days", "Last 30 days", "All time";
     - `table`:
       - заголовки `time` "Time", `repository` "Repository", `pullRequest` "Pull request", `commit` "Commit", `agent` "Agent",
         `verdict` "Verdict", `findings` "Findings", `cost` "Cost", `duration` "Duration", `status` "Status", `job` "Job";
       - `deleted` "{name} (deleted)", `agentVersion` "v{version}",
         `findingsLabel` "{critical} critical, {warning} warning, {suggestion} suggestion", `seconds` "{value}s",
         `openDetails` "Open run details";
     - `drawer`: `title` "CI run", подписи полей AC-117 (`agent`, `provider`, `model`, `runnerVersion`, `runnerDigest`, `skills`,
       `noSkills`, `repository`, `pullRequest`, `headSha`, `runId`, `attempt`, `verification`, `verified`, `unverified`,
       `notChecked`, `reason`, `findings`, `blockers`, `tokens` "{in} in · {out} out", `cost`, `duration`, `job` "Open the job on GitHub");
     - `wizard`:
       - `title` "Export to CI", `subtitle` "Run {agentName} automatically on pull requests";
       - `steps.{target,preview,configure,install}`, `back`, `continue`,
         `continueBlocked` "Fix the repository problems above to continue";
       - `discardTitle` "Discard your workflow edits?", `discardBody` "Closing the wizard loses the changes you made to the workflow.",
         `discardConfirm` "Discard and close", `keepEditing` "Keep editing";
     - `target`:
       - `gha` "GitHub Actions", `ghaDesc` "Runs on pull_request events";
       - `repoLabel` "Target repository", `repoHint` "owner/name", `repoFormat` "Use owner/name: letters, digits, -, _ and . only";
       - `checking` "Checking {repo}…", `defaultBranch` "Default branch", `visibility` "Visibility", `public` "public", `private` "private";
       - `notFound` "Repository not found or not accessible with your GitHub token", `noPush` "Your GitHub token cannot push to {repo}";
       - `otherAgent` "{repo} already runs {agentName}", `otherAgentLink` "Open its CI tab";
       - `updateMode` "This agent already runs in {repo}; installing updates its CI config.", `outdatedRepo` "Repository to update",
         `checkFailed` "Could not check the repository: {message}";
     - `preview`:
       - `filesToCreate` "FILES TO CREATE", `readOnly` "read-only", `editable` "editable", `runnerMeta` "{size} · SHA-256 {sha}";
       - `runnerMissing` "Runner not built — run `cd agent-runner && pnpm build`";
       - `publicNotice` "{repo} is public: the system prompt and skills in these files will be readable by anyone.";
       - `generating` "Generating files…", `checking` "Checking the workflow…", `violations` "Workflow problems",
         `violationAt` "Line {line}: {message}";
       - `tooLong` "The workflow is longer than 20,000 characters";
       - `reset` "Reset to generated", `showChanges` "Show changes", `hideChanges` "Hide changes", `error` "Could not generate the files: {message}";
     - `configure`:
       - `triggers` "Trigger", `alwaysOn` "always on";
       - `postAs` "Post results as", `githubReview` "GitHub review", `prComment` "PR comment", `none` "None (exit code only)",
         `recommended` "recommended";
       - `secrets` "Secrets expected", `githubTokenAuto` "Auto-provided by Actions",
         `secretUnknownHint` "DevDigest cannot read this repository's secret names; check them on GitHub.";
       - `mergeTitle` "Blocking merges", `failOnValue` "Fail CI on: {value}", `checkName` "Check name";
       - `rulesetNote` "Only a GitHub ruleset blocks merges and stops a pull request from bypassing the check: a required status check devdigest-review plus code-owner review on .devdigest/** and .github/workflows/**.";
       - `noRulesets` "DevDigest does not configure rulesets.";
       - `regenerateTitle` "Regenerate the workflow and lose your edits?", `regenerate` "Regenerate";
     - `install`:
       - `openPr` "Open a PR with these files",
         `openPrBody` "DevDigest opens a PR in {repo} titled “Add DevDigest CI review” with the {count} generated files";
       - `zip` "Copy files as a zip",
         `zipBody` "Downloads devdigest-ci-{slug}.zip. Nothing is written to GitHub or stored in DevDigest, so runs of files you add by hand are not listed.";
       - `recommended`, `install` "Install", `update` "Update CI config", `installing` "Installing…";
       - `fixWorkflow` "Fix the workflow problems in Preview",
         `scopeMissing` "Your GitHub token cannot change workflow files. Give it the `workflow` scope (classic token) or “Workflows: Read and write” (fine-grained token) and retry.";
       - `failed` "Install failed: {message}", `successTitle` "Pull request ready", `viewPr` "Open the pull request";
       - `checklistReview` "Review the PR's permissions, triggers and secrets",
         `checklistSecret` "Add OPENROUTER_API_KEY in the repository's Actions secrets", `checklistSecretLink` "Open Actions secrets",
         `checklistMerge` "Merge the PR",
         `checklistRuleset` "Optionally add a ruleset that requires the check devdigest-review and code-owner review on .devdigest/** and .github/workflows/**",
         `zipDone` "Downloaded {file}";
     - `tab`:
       - `emptyTitle` "Not in CI yet",
         `emptyBody` "Deploy this agent to run automatically on every pull request in a repo's CI pipeline.";
       - `addToCi` "Add to CI", `addRepository` "Add repository", `updateConfig` "Update CI config", `update` "Update";
       - `heading` "CI deployment", `activeIn` "{count, plural, one {Active in # repo} other {Active in # repos}}" (D18);
       - `agentDisabled` "Enable the agent to export it to CI", `providerNotSupported` "The CI runner supports OpenRouter agents only",
         `allUpToDate` "All installations are up to date";
       - `failOn` "Fail CI on", `failOnHelp` "Exit non-zero when a finding at or above this severity lands. Takes effect in CI after the “Update CI config” PR is merged. Pair with a required status check to block merges.";
       - `githubActions` "GitHub Actions", `viewPr` "View PR", `upToDate` "Up to date", `outOfDate` "Out of date",
         `runnerUnknown` "Unknown — runner not built";
       - `secretNotSet` "OPENROUTER_API_KEY is not set in this repository's Actions secrets", `openSecrets` "Open Actions secrets";
       - `versions` "Agent v{agent} · workflow v{workflow}", `lastRun` "Last run: {status}, {time}", `noRuns` "No runs yet",
         `workflowFile` "Workflow file";
       - `stopNote` "Disabling or deleting this agent in DevDigest does not stop CI. To stop it, delete .github/workflows/devdigest-review.yml in the repository.";
       - `runsHeading` "CI runs", `openInCiRuns` "Open in CI Runs".
  4. `client/messages/en/agents.json` — append `editor.tabs.ci: "CI"`.
  5. `client/src/vendor/ui/ExportWizardSteps.tsx`:
     - семантика `<ol>`/`<li>`;
     - `aria-current="step"` у текущего шага (AC-150);
     - номера шагов и галочки не теряют текст лейбла;
     - визуал не меняется (showcase уже монтирует компонент).
  6. Тесты:
     - `client/src/lib/hooks/ci.test.ts`: реальные hooks, stub `fetch` по `method + pathname + search`:
       - `useCiRefreshOnMount` под `<StrictMode>` → ровно 1 POST (AC-75/76);
       - нет повторных запросов по таймеру (AC-78, fake timers `shouldAdvanceTime`);
       - infinite query тянет следующую страницу по `cursor` (AC-104);
       - zip-мутация вызывает `URL.createObjectURL` с blob и имя `devdigest-ci-<slug>.zip` (AC-51);
     - `client/src/vendor/ui/ExportWizardSteps.test.tsx`: ровно один `aria-current="step"`, на нужном шаге (AC-150).
- Satisfies: AC-1 (label), AC-6, AC-27 (preview hook), AC-51, AC-75, AC-76, AC-78, AC-150. Enables все строковые AC
  групп A–E, I, J (D24) · Decisions: D10, D18, D20, D24
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths: `client/src/lib/hooks/ci.ts`, `client/src/lib/hooks/ci.test.ts`, `client/src/lib/api.ts` (append only),
  `client/messages/en/ci.json`, `client/messages/en/agents.json` (append only), `client/src/vendor/ui/ExportWizardSteps.tsx`,
  `client/src/vendor/ui/ExportWizardSteps.test.tsx`
- Depends-on: —
- Known gotchas:
  - `lib/hooks/index.ts` заморожен: CI hooks импортируются как `@/lib/hooks/ci`;
  - тестировать hooks с реальными fetch-stubs, без моков своих hooks (client/INSIGHTS 2026-12-05);
  - fake timers только `{ shouldAdvanceTime: true }` (client/INSIGHTS 2026-12-05);
  - ICU plural для счётчиков (client/INSIGHTS 2026-11-29);
  - query-ошибки toast только на сеть/5xx, мутации — если `skipToast` не вернул true (`lib/providers.tsx:45-57`);
  - глобально `refetchOnWindowFocus: false` (`providers.tsx:40`), не переопределять в true;
  - JSON без комментариев; в ICU одинарная кавычка перед `{` экранирует, не ставить её там.
- Acceptance:
  - `cd client && pnpm exec vitest run ci.test ExportWizardSteps` → зелёные (AC-51, AC-75, AC-76, AC-78, AC-104 (hook), AC-150);
  - `cd client && pnpm typecheck` → 0 ошибок;
  - `cd client && pnpm exec vitest run smoke` → зелёный (showcase монтирует изменённый `ExportWizardSteps`).

### Phase 2 — Домен, адаптеры, инфраструктура, общие UI-компоненты (W2)

#### T4 — Server domain: экспорт (slug, манифест, хэши, bundle, workflow, проверка, актуальность)
- Action (чистые синхронные функции, без I/O, часов и env; разрешены `yaml`, `node:crypto`, `@devdigest/shared`):
  1. `domain/slug.ts`: `slugify(name, fallback: 'agent' | 'skill')` + `uniqueSkillSlugs(names)`: lowercase, неподходящие
     последовательности → `-`, обрезка `-`, пусто → fallback, дубли `-2`, `-3` в порядке связи (AC-18).
  2. `domain/manifest.ts`: `serializeManifest(agent: CiAgentConfig, skills: { slug; version }[]): string` по D8.
     `yaml.stringify` с `lineWidth: 0`, затем `yaml.parse` и `AgentManifest.safeParse`, сравнение каждого текстового поля.
     Не совпало → это поле double-quoted (`Scalar.QUOTE_DOUBLE`), повторная проверка. Не совпало и после этого →
     `Error`, баг (AC-20).
  3. `domain/hashing.ts`: `sha256Hex(bytes)`, `gitBlobSha(bytes)` (`sha1("blob " + len + "\0" + bytes)`),
     `runnerDigest(files)` (строки `"<sha256>  <rel path>\n"`, сортировка по пути побайтно, затем sha256, AC-154).
  4. `domain/workflow.ts`:
     - `generateWorkflow({ agentSlug, postAs, triggers, templateVersion, pins })` → текст ровно по шаблону из Architecture;
     - `triggers` нормализуются в порядке `opened, synchronize, reopened`;
     - `post_as` выбирает права и `DEVDIGEST_POST_AS` (AC-53…AC-66).
  5. `domain/workflow-check.ts`: `checkWorkflow(text, postAs): CiWorkflowViolation[]`. `yaml.parseDocument` + `LineCounter`
     для номеров строк:
     - (a) `pull_request_target` в `on` (любой формы: строка, массив, ключ);
     - (b) top-level `permissions` не ровно `{ contents: read, pull-requests: write|read по postAs }`; нет блока — тоже нарушение;
     - (c) каждый `uses:` без `@<40 hex>`;
     - (d) каждая ссылка `secrets.<NAME>` / `secrets['NAME']` кроме двух разрешённых;
     - (e) `${{ … }}` с `github.event` или `github.head_ref` (точка, скобки, пробелы) внутри значения `run:`;
     - (f) у каждой job нет `if:` с проверкой "head repo == base repo". Принимаются формы
       `github.event.pull_request.head.repo.full_name == github.repository` и
       `github.event.pull_request.head.repo.id == github.event.pull_request.base.repo.id`, в любом порядке операндов
       и с обёрткой `${{ }}`;
     - нечитаемый YAML → D14.
     Сообщения короткие английские, `line` — номер строки с 1 или null (AC-26).
  6. `domain/bundle.ts`: `buildExportFiles({ agent, skills, runner, options, workflowOverride? })` → `{ files: ExportFile[],
     manifestPath, agentSlug, generatedWorkflow, runnerDigest }`.
     - Порядок AC-17: манифест, скиллы в порядке связи, `memory.jsonl`, runner-файлы по пути, workflow.
     - Каждый `ExportFile`: `path`, `kind`, `bytes`, `contents` (null для runner), `editable` (только workflow),
       `sizeBytes`, `sha256`, `blobSha`.
     - `toPreviewFile(file)` → `CiPreviewFile`.
     - `toExportedVersion(...)` → `CiExportedVersion`: все файлы, `generated_workflow_blob_sha`, `manifest_path`, digest (AC-47).
     - При `runner.available === false` runner-файлов нет, digest null (AC-21…AC-24).
  7. `domain/freshness.ts`: `isUpToDate(latest: CiExportedVersion, current)`. Совпадают пути и blob sha манифеста,
     скиллов и runner (memory и workflow не входят), и blob sha workflow, сгенерированного сейчас для `latest.post_as/triggers`,
     равен `latest.generated_workflow_blob_sha` (AC-129).
  8. Тесты `server/test/ci-domain-{slug,manifest,bundle,workflow,workflow-check,freshness}.test.ts`:
     - slug: имена из символов, дубли, юникод;
     - манифест: round-trip `system_prompt` с `:`, `#`, кавычками, ведущими пробелами, `\n\n` в конце, `\r\n`, одиночным `\r`,
       табами, U+2028, `---`/`...`; без скиллов → `skills: []`;
     - bundle: порядок, skill-текст === входной `text`, memory 0 байт, runner без содержимого, digest против эталона,
       посчитанного в тесте, blob sha против известного значения `git hash-object` (пустой файл → `e69de29…`);
     - workflow: каждое AC-53…AC-66 отдельным `it`, плюс AC-67 (`checkWorkflow(generate(...)) === []` для всех 6 комбинаций
       post_as × reopened);
     - workflow-check: по тесту на каждое правило с номером строки + нечитаемый YAML;
     - freshness: правка скилла, ребилд раннера, смена шаблона → false; правка workflow пользователем → true.
- Satisfies: AC-17, AC-18, AC-20, AC-21, AC-22, AC-23, AC-26, AC-37, AC-47, AC-53, AC-54, AC-55, AC-56, AC-57, AC-58, AC-59,
  AC-60, AC-61, AC-62, AC-63, AC-64, AC-65, AC-66, AC-67, AC-129, AC-140, AC-154 · Decisions: D7, D8, D14, D23
- Module: server
- Type: backend
- Skills to use: onion-architecture, zod, typescript-expert, security
- Owned paths: `server/src/modules/ci/domain/{slug,manifest,hashing,bundle,workflow,workflow-check,freshness}.ts`,
  `server/test/ci-domain-{slug,manifest,bundle,workflow,workflow-check,freshness}.test.ts`
- Depends-on: T1
- Known gotchas:
  - никаких `new Date()`, `Date.now()`, `process.env` (конвенция `core-no-ambient-io`);
  - regex по тексту пользователя: не писать `[ \t]*(.*)$` (U+2028 даёт квадратичное время), брать `[\s\S]*` + `trim`
    (server/INSIGHTS 2026-11-27);
  - тестовые строки с `\r`, `\u2028` писать через Write и проверять grep на невидимые символы (server/INSIGHTS 2026-11-27, 2026-12-05);
  - доменные типы брать из `domain/types.ts`; новые локальные типы — в своём файле, `ports.ts` не трогать.
- Acceptance:
  - `cd server && pnpm exec vitest run test/ci-domain-slug.test.ts test/ci-domain-manifest.test.ts test/ci-domain-bundle.test.ts test/ci-domain-workflow.test.ts test/ci-domain-workflow-check.test.ts test/ci-domain-freshness.test.ts`
    → зелёные (AC-17…AC-23, AC-26, AC-37, AC-53…AC-67, AC-129, AC-154);
  - `cd server && pnpm typecheck` и check-boundaries → 0 ошибок, 0 новых нарушений.

#### T5 — Server domain: ingest, статус установки, строки ранов, запрос списка
- Action (чистые функции, `now`/время приходят аргументом):
  1. `domain/installation-status.ts`: `nextInstallationStatus({ previous, workflowOnDefault, prOpen })`:
     `active` → иначе `pending` если PR открыт → иначе `removed` если было `active` → иначе `closed` (AC-79).
  2. `domain/ingest.ts`:
     - `isFinalAttemptStored(run, stored?)` (AC-82): stored attempt ≥ `run.attempt` и `final`;
     - `runPhase(run)` → `running` (queued/in_progress/waiting/requested/pending, AC-83) | `skipped`
       (completed + conclusion `skipped`, AC-84) | `completed`;
     - `outcomeWithoutResult(run, kind: 'absent' | 'expired')` (AC-84/85/86): success + absent → `remove`;
       cancelled → failed "Cancelled — a newer run replaced it"; прочие → "No result file — see the job log";
       expired → "Result file expired (kept 30 days)";
     - `parseResultFile(bytes)`: `TextDecoder('utf-8', { fatal: true })` → `JSON.parse` → `CiResultArtifact.safeParse`
       → ok/invalid (AC-87);
     - `checkRunMetadata(run, artifact, installation)` → первая не прошедшая проверка или null (AC-88), в порядке спеки:
       1. repo id (артефакт == ран == установка);
       2. номер PR (артефакт ∈ `run.pullNumbers`);
       3. head sha;
       4. run id;
       5. attempt;
       6. `run.path === CI_WORKFLOW_PATH`;
       7. `run.event === 'pull_request'`;
       8. `run.headRepoId === run.repoId`;
     - `dirsToCheck(exportedVersions)` → родительские каталоги путей (без memory);
     - `matchExportedVersion(versions, headShas: Map)` → совпавшая версия или причина по первому пути последней версии,
       которого нет или он отличается (AC-89). Сравниваются workflow, runner, манифест, скиллы; memory не сравнивается;
     - `decideOutcome(...)` собирает `RunOutcome` (`skip | remove | running | failed | unverified | verified`).
       Для повторной попытки — D17: `running` сохраняет `agentRunId` прошлой попытки, финальный исход возвращает
       `deleteAgentRunId` (AC-93).
  3. `domain/run-rows.ts`:
     - `ciRunWrite(...)`: `status` из артефакта (`no_findings`/`succeeded`) или `failed`/`running`; `agentName` из
       `artifact.agent`, иначе имя агента установки; `source: 'gha'`; `githubUrl = run.htmlUrl`; `prTitle = run.displayTitle`;
       `ranAt = run.startedAt ?? run.createdAt`;
     - `agentRunWrite(artifact, installation, run)` (AC-91);
     - `ciTrace(...)` → `RunTrace` (AC-92):
       - `config { agent, version: String(agent_version) | null, provider, model, pr, source: 'ci', commit_sha,
         dependencies { runner_version, runner_digest (совпавшей версии), skills [{slug, version}] },
         ci { repo, pr_number, github_run_id, run_attempt, job_url, workflow_version } }`;
       - `stats` из артефакта;
       - `prompt_assembly { system: '', user: '' }`, `tool_calls: []`, `raw_output: ''`, `memory_pulled: []`,
         `specs_read: []`, `log: []`;
       - результат проверяется `RunTrace.safeParse`.
  4. `domain/runs-query.ts`:
     - `rangeStart(now: Date, range)` → ISO или null (AC-160);
     - `encodeCursor`/`decodeCursor` (base64url JSON `{ r, i }`; кривой cursor → `null` + флаг ошибки);
     - `displayStatusOf(record)` по таблице статусов (AC-114);
     - `CI_RUNS_STATUS_SEMANTICS` — JSDoc-таблица для T7.
  5. Тесты `server/test/ci-domain-{installation-status,ingest,run-rows,runs-query}.test.ts`: каждое правило AC-79,
     AC-82…AC-93 отдельным `it` с AC id в названии; trace проходит `RunTrace.safeParse` и не содержит текста промпта;
     cursor round-trip; диапазоны на границах 24h/7d/30d.
- Satisfies: AC-79, AC-82, AC-83, AC-84, AC-85, AC-86, AC-87, AC-88, AC-89, AC-91, AC-92, AC-93, AC-104, AC-114, AC-160 · Decisions: D17
- Module: server
- Type: backend
- Skills to use: onion-architecture, zod, typescript-expert, security
- Owned paths: `server/src/modules/ci/domain/{installation-status,ingest,run-rows,runs-query}.ts`,
  `server/test/ci-domain-{installation-status,ingest,run-rows,runs-query}.test.ts`
- Depends-on: T1
- Known gotchas:
  - stored/upstream данные проверять `safeParse`, никогда `.parse()`: ZodError становится 422 (server/INSIGHTS 2026-11-25);
  - артефакт недоверенный: все строки — данные, числа уже проверены схемой;
  - нет `new Date()` и `Date.now()`; `rangeStart` получает `now`.
- Acceptance:
  - `cd server && pnpm exec vitest run test/ci-domain-installation-status.test.ts test/ci-domain-ingest.test.ts test/ci-domain-run-rows.test.ts test/ci-domain-runs-query.test.ts`
    → зелёные (AC-79, AC-82…AC-93, AC-104, AC-114, AC-160);
  - typecheck + check-boundaries → 0.

#### T6 — Server adapter: GitHub для CI (`ci-actions.ts`)
- Action:
  1. `server/src/adapters/github/ci-actions.ts`: `createCiGitHub({ token: () => Promise<string | undefined>, timeoutMs = 15000, baseUrl? })`
     → `Promise<CiGitHub>` (структурно, без импорта модуля). Нет токена → `ValidationError` reason `github_token_missing`.
  2. Octokit: `retry: { enabled: false }`, `throttle: { enabled: false }`, `request: { signal }` + `withTimeout`
     на каждый вызов (server/INSIGHTS 2026-11-27).
  3. Методы порта:
     - `getRepo` → `GET /repos/{o}/{r}`, маппинг `permissions.push`;
     - `getRepoById` → `GET /repositories/{id}`;
     - `secretStatus` → `GET /repos/{o}/{r}/actions/secrets`, пагинация до 10 страниц; 403/404 → `unknown` (AC-34/35);
     - `branchHead` → `git/ref/heads/{branch}`, 404 → null;
     - `fileExists` → `contents/{path}?ref`, `type === 'file'`;
     - `commitToBranch` (AC-42/43/155):
       - `git.createBlob` base64 на каждый файл;
       - `createTree` на дереве родителя, `deletePaths` → `{ path, mode: '100644', type: 'blob', sha: null }`;
       - `createCommit` с `parents [parentSha]`;
       - `createRef` если `createBranch`, иначе `updateRef` с `force: false`;
       - возвращает blob sha по путям. Пишет только ref `heads/${input.branch}`;
     - `findOpenPull` → `pulls?state=open&head=<owner>:<branch>`;
     - `openPull`;
     - `pullState` (merged → closed);
     - `listWorkflowRuns` → `actions/workflows/{file}/runs?event=pull_request&created=>=<iso>&per_page`, маппинг в
       `WorkflowRunMeta`: `pull_requests[].number` только для PR, у которых base repo = этот репозиторий;
     - `fetchResultArtifact` → `actions/runs/{id}/artifacts?name=`: нет → absent; `expired` → expired;
       `size_in_bytes > maxZipBytes` → too_large; иначе `downloadArtifact` (zip) с повторной проверкой длины. Подписанный URL
       нигде не возвращается и не логируется (AC-86, AC-87, NFR);
     - `blobShasAt` → `contents/{dir}?ref` на каждый каталог, только `type === 'file'`, 404 → пусто (AC-89).
  4. Маппинг ошибок — строго по словарю Architecture: rate limit по `x-ratelimit-remaining: 0` / `retry-after` / тексту
     "secondary rate limit", `retry_at` из `x-ratelimit-reset` (AC-96); workflow scope (AC-144); 5xx/сеть (AC-145).
  5. Тест `server/test/ci-github-adapter.test.ts`: loopback `node:http` сервер + `baseUrl`, считать запросы на проводе
     (server/INSIGHTS 2026-12-05). Сценарии:
     - нет токена → 422 reason;
     - 404 repo → `repo_not_found`;
     - 403 rate limit → `rate_limited` + `retry_at`;
     - 502 → `unavailable`;
     - отказ workflow scope → `github_workflow_scope_missing`;
     - `commitToBranch` пишет только `refs/heads/devdigest/ci`, `force` false, удаление через `sha: null`;
     - секреты 403 → `unknown`;
     - артефакт: expired, too_large без download, zip-байты;
     - ни один ответ/ошибка не содержит токен (ищем канареечный токен в сообщениях).
- Satisfies: AC-10, AC-11, AC-12, AC-34, AC-35, AC-42, AC-43, AC-44, AC-80, AC-81, AC-82, AC-86, AC-87, AC-89, AC-96,
  AC-137, AC-144, AC-145, AC-155 · Decisions: D6
- Module: server
- Type: backend
- Skills to use: onion-architecture, fastify-best-practices, zod, typescript-expert, security
- Owned paths: `server/src/adapters/github/ci-actions.ts`, `server/test/ci-github-adapter.test.ts`
- Depends-on: T1
- Known gotchas:
  - адаптер не импортирует `src/modules/*` (`adapters-not-to-modules`): тип `CiGitHub` объявить локально структурно
    или импортировать только `import type` — проверить depcruise (type-only импорт модуля из адаптера тоже под правилом,
    поэтому безопаснее локальный структурный тип);
  - Octokit `RequestError` несёт `request` с заголовками: не класть его в `details` и не логировать;
  - ветка-константу передаёт use case, адаптер не знает `CI_BRANCH`;
  - `vi.mock('octokit')` запрещён (`tests-fake-own-ports`): только loopback-сервер.
- Acceptance:
  - `cd server && pnpm exec vitest run test/ci-github-adapter.test.ts` → зелёный
    (AC-11, AC-12, AC-35, AC-42, AC-43, AC-86, AC-87, AC-96, AC-137, AC-144, AC-145, AC-155);
  - typecheck + check-boundaries → 0.

#### T7 — Server infrastructure: репозиторий, UoW, runner bundle, zip writer
- Action:
  1. `infrastructure/repository.ts` — `DrizzleCiStore(db | tx)` реализует `CiStore`. Все запросы с `workspaceId`.
     - `saveInstall`: insert (status `pending`) или update по `(workspace_id, github_repo_id)`, `exported_versions` дописываются
       в конец, `updated_at = now`.
     - `replaceRun`: upsert по `ci_runs_ws_run_uq` (AC-98).
     - `insertCiAgentRun`: `agent_runs` с `source 'ci'`, `status 'done'`, `prId`/`batchId`/`multiAgentRunId` null,
       `ranAt` из входа (AC-91). JSDoc: спека разрешает CI свой путь записи, потому что `createAgentRun` пишет `local`
       и требует PR (`spec Modules`).
     - `saveCiTrace` → `run_traces` (AC-92).
     - `listRuns`: `ORDER BY ran_at DESC NULLS LAST, github_run_id DESC`, keyset по cursor, `since` → `ran_at >= since`,
       фильтр статуса по таблице статусов, `repo`, `agentId`, `limit + 1` для `next` (AC-104, AC-116, AC-160).
     - `hasRuns`, `hasInstallations` (AC-161).
     - Маппинг строк в `mappers.ts`: `exported_versions` и `triggers` через `safeParse` (`CiExportedVersion`, `CiTriggerEvent`).
  2. `infrastructure/unit-of-work.ts` — `DrizzleCiUnitOfWork`: `db.transaction(tx => work(new DrizzleCiStore(tx)))` (AC-90, AC-93).
  3. `infrastructure/runner-bundle.ts` — `FsRunnerBundleReader(dir)`:
     - рекурсивный обход, только regular files (`lstat`), относительные пути через `/`;
     - сортировка побайтно;
     - `available` = есть `index.js` и `package.json` в корне; каталога нет → `available: false` (AC-23, AC-24).
  4. `infrastructure/zip-writer.ts` — `FflateZipWriter.write(files)`: `zipSync`, порядок как во входе, фиксированный
     `mtime` 1980-01-01 (воспроизводимость) (AC-51).
  5. Тесты:
     - `server/test/ci-store.it.test.ts` (testcontainers):
       - insert/update установки + append версии (AC-47);
       - уникальность (AC-98);
       - транзакция all-or-none: ошибка внутри `uow.run` откатывает 3 записи (AC-90);
       - замена попытки удаляет старый `agent_runs` (AC-93);
       - сортировка и keyset-пагинация с равными `ran_at` (AC-104);
       - фильтры статуса по таблице, `repo`, `agentId` (AC-116);
       - `since` (AC-160);
       - флаги (AC-161);
       - CI-ран не создаёт `reviews`/`findings`, `pr_id` null (AC-147);
       - чужой workspace не виден;
     - `server/test/ci-runner-bundle.test.ts` (temp dir): нет каталога; нет `package.json`; вложенный файл; симлинк пропущен;
     - `server/test/ci-zip-writer.test.ts`: round-trip через `FflateZipReader`, порядок и байты.
- Satisfies: AC-14, AC-23, AC-24, AC-47, AC-51, AC-90, AC-91, AC-92, AC-93, AC-98, AC-104, AC-116, AC-147, AC-160, AC-161
- Module: server
- Type: backend
- Skills to use: onion-architecture, drizzle-orm-patterns, zod, typescript-expert, security
- Owned paths: `server/src/modules/ci/infrastructure/**`, `server/test/ci-store.it.test.ts`, `server/test/ci-runner-bundle.test.ts`,
  `server/test/ci-zip-writer.test.ts`
- Depends-on: T1
- Known gotchas:
  - `bigint(mode: number)` для github ids уже в схеме;
  - unique violation — `err.code === '23505'` + `constraint_name` (server/INSIGHTS 2026-11-27);
  - `$inferSelect` не выходит из infrastructure;
  - DB-тесты только `*.it.test.ts`, харнесс `test/helpers/pg.ts`;
  - `.it` под `dockerAvailable()` молча пропускаются. В отчёте показать, что тесты реально выполнились, а не skipped;
  - на Windows нет `O_NOFOLLOW`: `lstat` + проверка внутри каталога (server/INSIGHTS 2026-12-05);
  - сырые строки `run_traces.trace` и `exported_versions` не возвращать без `safeParse`.
- Acceptance:
  - `cd server && pnpm exec vitest run test/ci-runner-bundle.test.ts test/ci-zip-writer.test.ts` → зелёные (AC-23, AC-24, AC-51);
  - `cd server && pnpm exec vitest run ci-store.it.test` (Docker) → зелёный, 0 skipped
    (AC-47, AC-90…AC-93, AC-98, AC-104, AC-116, AC-147, AC-160, AC-161);
  - typecheck + check-boundaries → 0.

#### T8 — Client: таблица CI-ранов, drawer и общие помощники
- Action:
  1. `client/src/components/ci-runs/`:
     - `run-status.ts`: `displayStatus(run: CiRun)` по таблице статусов из Architecture (AC-114, parity с T5);
     - `format.ts`:
       - `formatRunTime(iso)` → `YYYY-MM-DD HH:mm` в локальной зоне (AC-105);
       - `formatDurationSeconds(s)` → `x.y` или null (AC-113);
       - `shortSha` (AC-108);
     - `links.ts`: `repoUrl`, `prUrl` (через `githubPrUrl`), `commitUrl`, `workflowFileUrl(repo, branch)`,
       `actionsSecretsUrl(repo)` → `https://github.com/<repo>/settings/secrets/actions`.
     Тесты `*.test.ts` рядом.
  2. `client/src/components/ci-runs/CiRunsTable/`:
     - props `{ runs: CiRun[]; loading: boolean; hasMore: boolean; loadingMore: boolean; onLoadMore(): void; onOpen(run): void }`;
     - 11 колонок в порядке AC-103:
       - Repository — ссылка (AC-106);
       - Pull request — `#n title` в одну строку, ellipsis, `title` и accessible name = полный заголовок, ссылка, ссылка
         `display: block` (AC-107);
       - Commit (AC-108);
       - Agent: имя + `v<version>`, при `agent_id === null` → "(deleted)" (AC-109);
       - Verdict: текст + иконка или "—" (AC-110);
       - Findings: `SeverityCounts` внутри обёртки с `role="img"` и `aria-label` из `table.findingsLabel`, "—" при нулях
         (AC-111);
       - Cost: `formatUsd` (AC-112);
       - Duration (AC-113);
       - Status: текст + иконка + причина вторым текстом для Failed/Unverified (AC-114);
       - Job: ссылка `target="_blank" rel="noopener noreferrer"` (AC-115);
     - строка активируется кликом и Enter (`tabIndex=0`, `role="button"` или кнопка в первой ячейке) → `onOpen` (AC-117);
     - skeleton rows при `loading` (AC-118);
     - "Load more" (AC-104);
     - статусы и verdict — текстом (AC-152).
  3. `client/src/components/ci-runs/CiRunDrawer/`: kit `Drawer` с `trapFocus`, все поля AC-117, длинный текст переносится,
     все строки — plain text.
  4. Тесты `CiRunsTable.test.tsx`, `CiRunDrawer.test.tsx` с `NextIntlClientProvider` (namespace `ci`).
- Satisfies: AC-103, AC-104, AC-105, AC-106, AC-107, AC-108, AC-109, AC-110, AC-111, AC-112, AC-113, AC-114, AC-115, AC-117,
  AC-118, AC-133 (общие компоненты), AC-152 · Decisions: D11, D17
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths: `client/src/components/ci-runs/**`, `client/src/components/ci-runs/CiRunsTable/**`,
  `client/src/components/ci-runs/CiRunDrawer/**`
- Depends-on: T3
- Known gotchas:
  - ссылка в `nowrap` + ellipsis контейнере — `display: block` (client/INSIGHTS 2026-12-05);
  - обёртка `overflowX: auto` с sr-only → `position: relative` (client/INSIGHTS 2026-12-13);
  - `<Icon.X />`, не `<Icon name>` (client/INSIGHTS 2026-11-29);
  - severity в тестах искать по DOM-тексту, uppercase — это CSS (client/INSIGHTS 2026-11-22);
  - overlays порталятся в `document.body` (client/INSIGHTS 2026-12-13);
  - время в тестах — фиксированная TZ или сравнение с локальным форматированием той же даты.
- Acceptance:
  - `cd client && pnpm exec vitest run CiRunsTable CiRunDrawer run-status format links` → зелёные (AC-103…AC-115, AC-117, AC-118, AC-152);
  - `cd client && pnpm typecheck` → 0.

### Phase 3 — Use cases и экраны (W3)

#### T9 — Server application: export (repo-check, preview, install, zip)
- Action: `application/export-service.ts`, класс `CiExportService(deps: { store, uow, agents, skills, runner, github, zip, now })`:
  1. `repoCheck(ws, { repo, agent_id })`:
     - агент (404 `not_found`, AC-135);
     - `github()` → 422 токена (AC-11);
     - `getRepo` → 404 `repo_not_found` (AC-12);
     - установка по repo id: свой агент → `update` (AC-15), чужой → `blocked` + `other_agent_installed` +
       `installed_agent` (AC-14), иначе `!can_push` → `blocked` + `no_push` (AC-13), иначе `install`;
     - `secretStatus` (AC-34).
  2. `preview(ws, agentId, input)`:
     - агент 404; `exportable` → 422 `agent_disabled`/`provider_not_supported` (AC-138); `target !== 'gha'` → 422 (AC-139);
     - GitHub repo + режим; чужой агент → 409 по D13;
     - runner + skills → `buildExportFiles` с `input.workflow` как override (AC-17, AC-21, AC-24);
     - `violations = checkWorkflow(workflowText, post_as)`;
     - результат `CiExportPreview`, `base_branch` = default branch (D15).
  3. `install(ws, agentId, input)`:
     1. агент 404 → 422 AC-138 → AC-139;
     2. in-memory lock по `${ws}:${repo.toLowerCase()}`: занят → 409 `install_in_progress` без вызова GitHub (AC-142);
        lock снимается в `finally`;
     3. runner недоступен → 422 `runner_bundle_missing` (AC-143);
     4. `github()` → `getRepo`;
     5. установка другого агента → 409 `other_agent_installed` + `{ agent_id, agent_name }` (AC-141);
     6. файлы + нарушения → 422 `validation_error` с `details.violations` (AC-140);
     7. `head = branchHead(repo, CI_BRANCH)`; `parent = head ?? branchHead(repo, default_branch)` (AC-42, AC-46);
     8. если путь манифеста последней версии ≠ новому и файл есть в `parent` (`fileExists`) → `deletePaths` (AC-155);
     9. `commitToBranch(CI_BRANCH, …)`; полученные blob sha сверить с локальными, расхождение → `ExternalServiceError`;
        ветка всегда `CI_BRANCH` (AC-43);
     10. `findOpenPull` ?? `openPull({ head: CI_BRANCH, base: default_branch, title: CI_PR_TITLE, body })` (AC-44, AC-45, AC-46);
     11. только после успеха GitHub: `uow.run(store.saveInstall(...))` с exported version (AC-47). Любая ошибка GitHub
         пробрасывается, БД не трогается (AC-48);
     12. результат — `CiExport`.
  4. `zip(ws, agentId, input)`: проверки AC-138/139/143/140, `zip.write(files)` → `{ fileName: devdigest-ci-<slug>.zip, bytes }`.
     Ни GitHub, ни store не вызываются (AC-51, AC-52).
  5. Тест `server/test/ci-export-service.test.ts` с фейками всех портов (in-memory store, `uow: { run: w => w(store) }`,
     записывающий фейк GitHub). По `it` с AC id на AC-10…AC-15, AC-17, AC-21, AC-24, AC-34, AC-42…AC-48, AC-51, AC-52,
     AC-135, AC-138…AC-144, AC-155. Обязательно:
     - фейк GitHub записал refs только `devdigest/ci` (AC-43);
     - ошибка на `commitToBranch`/`openPull` → store пуст (AC-48);
     - параллельный второй install → 409, у фейка 0 записей (AC-142);
     - zip → 0 вызовов GitHub и store (AC-52);
     - переименование → `deletePaths` содержит старый манифест (AC-155).
- Satisfies: AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-17, AC-21, AC-24, AC-34, AC-42, AC-43, AC-44, AC-45, AC-46, AC-47,
  AC-48, AC-51, AC-52, AC-135, AC-138, AC-139, AC-140, AC-141, AC-142, AC-143, AC-144, AC-155 · Decisions: D5, D7, D13, D15
- Module: server
- Type: backend
- Skills to use: onion-architecture, fastify-best-practices, zod, typescript-expert, security
- Owned paths: `server/src/modules/ci/application/export-service.ts`, `server/test/ci-export-service.test.ts`
- Depends-on: T1, T4
- Known gotchas:
  - никакого HTTP внутри `uow.run` (`server/CLAUDE.md`);
  - ошибки — подклассы `AppError` (`ConflictError` 409, `ValidationError` 422 с `details.reason`, `NotFoundError`);
  - конструктор получает deps-объект, не `Container` (`service-takes-narrow-deps`);
  - `now` инжектится;
  - lock — `Map`/`Set` в экземпляре, экземпляр один на приложение (D5).
- Acceptance:
  - `cd server && pnpm exec vitest run test/ci-export-service.test.ts` → зелёный (AC перечислены в Satisfies);
  - typecheck + check-boundaries → 0.

#### T10 — Server application: refresh (ingest)
- Action: `application/refresh-service.ts`, `CiRefreshService(deps: { store, uow, agents, github, artifacts, now })`:
  1. `refresh(ws, input)` сериализован по workspace цепочкой промисов: второй вызов ждёт первый (AC-97).
  2. Порядок:
     - `agent_id` → `agents.get` или 404 (AC-135, D16);
     - `github()` → 422 токена;
     - установки агента или workspace.
  3. Для каждой установки в `try`:
     - `getRepoById` → новое `repo` (AC-80);
     - `fileExists(workflow на default branch)`, `pullState` → `nextInstallationStatus` (AC-79);
     - `secretStatus` (AC-81);
     - `saveRefreshState`;
     - `listWorkflowRuns(createdFrom = installed_at, perPage = 30)` (AC-82);
     - `storedAttempts`;
     - по каждому рану: `isFinalAttemptStored` → skip; `runPhase`; для completed — `fetchResultArtifact` →
       `outcomeWithoutResult` / `parseResultFile` (через `artifacts.list` + `read(CI_RESULT_FILE, CI_RESULT_MAX_BYTES)`;
       ошибка чтения → invalid) → `checkRunMetadata` → `blobShasAt(head sha, dirsToCheck)` (кэш по head sha внутри refresh)
       → `matchExportedVersion` → `decideOutcome`;
     - применение исхода — отдельная `uow.run` на каждый ран (AC-90, AC-93, AC-94):
       - `remove` → `removeRun` (+ удалить `agent_runs` прошлой попытки);
       - `verified` → `deleteAgentRun` старой попытки → `insertCiAgentRun` → `saveCiTrace` → `replaceRun` с `agentRunId`;
       - остальные → `replaceRun`;
     - счётчики `ingested`, `unverified`, `failed`, `running` (AC-99).
  4. `catch` по установке через `githubFailureOf`:
     - `rate_limited` → error `{ code: 'rate_limited', retry_at }`, остановить весь refresh, вернуть накопленное (AC-96);
     - `not_found` / `repo_not_found` → `not_found`, `forbidden` → `forbidden`, иначе → `unavailable`, и следующая
       установка (AC-95);
     - не-GitHub ошибки пробрасываются (уже сохранённые раны остаются, AC-94).
  5. Ответ `CiRefreshResult { refreshed_at = now(), installations_checked, … , errors }` (AC-99).
  6. Тест `server/test/ci-refresh-service.test.ts` с фейками. По `it` на AC-79…AC-97, AC-99, AC-135. Обязательно:
     - второй refresh стартует только после завершения первого (gate-промис в фейке, без коротких таймаутов — server/INSIGHTS 2026-12-12);
     - rate limit на 2-й установке оставляет данные 1-й, 3-я не тронута;
     - ошибка store на 2-м ране оставляет 1-й;
     - повтор попытки по D17;
     - 30 ранов и `createdFrom = installed_at`.
- Satisfies: AC-79, AC-80, AC-81, AC-82, AC-83, AC-84, AC-85, AC-86, AC-87, AC-88, AC-89, AC-90, AC-93, AC-94, AC-95, AC-96,
  AC-97, AC-99, AC-135 · Decisions: D16, D17
- Module: server
- Type: backend
- Skills to use: onion-architecture, zod, typescript-expert, security
- Owned paths: `server/src/modules/ci/application/refresh-service.ts`, `server/test/ci-refresh-service.test.ts`
- Depends-on: T1, T5
- Known gotchas:
  - вызовы GitHub — до и после транзакции, никогда внутри;
  - `withTimeout` не отменяет работу (server/INSIGHTS 2026-11-21), сериализация должна ждать реального завершения;
  - не логировать URL артефактов и ошибки Octokit целиком;
  - RunBus и JobRunner не использовать (спека: "Neither Install nor refresh uses …").
- Acceptance:
  - `cd server && pnpm exec vitest run test/ci-refresh-service.test.ts` → зелёный (AC из Satisfies);
  - typecheck + check-boundaries → 0.

#### T11 — Server application: чтение (agent CI state, CI runs)
- Action: `application/query-service.ts`, `CiQueryService(deps: { store, agents, skills, runner, now })`:
  1. `agentState(ws, agentId)`:
     - агент 404 (AC-135);
     - `exportable`/`not_exportable_reason` (AC-4, AC-5);
     - `runner.read()` → `runner_available`;
     - установки агента + `lastRunsOfInstallations` (AC-127);
     - `up_to_date`: при недоступном раннере null (AC-130); иначе `buildExportFiles` для опций последней версии + `isUpToDate` (AC-129);
     - `workflow_version = CI_WORKFLOW_TEMPLATE_VERSION`, `agent_version` текущая;
     - результат — `AgentCiState` (AC-124, AC-132 получает данные для выбора устаревших).
  2. `runs(ws, query)`:
     - `agent_id` не из workspace → 404 (D16);
     - `decodeCursor` (кривой → 422);
     - `rangeStart(now, query.range)` (AC-160);
     - `store.listRuns`;
     - имена через `agents.namesOf`: существующий агент → текущее имя, иначе сохранённое `agent_name` (AC-109);
     - маппинг в `CiRun` (`duration_s = duration_ms / 1000`);
     - `next_cursor`, `workspace_has_runs`, `workspace_has_installations` (AC-104, AC-116, AC-161).
  3. Тест `server/test/ci-query-service.test.ts` с фейками: AC-4, AC-5, AC-124, AC-127, AC-129, AC-130, AC-135, AC-160
     (фиксированный `now`), AC-161, удалённый агент.
- Satisfies: AC-4, AC-5, AC-104, AC-116, AC-124, AC-127, AC-129, AC-130, AC-132, AC-135, AC-160, AC-161 · Decisions: D16
- Module: server
- Type: backend
- Skills to use: onion-architecture, zod, typescript-expert, security
- Owned paths: `server/src/modules/ci/application/query-service.ts`, `server/test/ci-query-service.test.ts`
- Depends-on: T1, T4, T5
- Known gotchas:
  - GitHub здесь не вызывается вообще (NFR);
  - ответ строго соответствует response-схеме: enum, int, nullable (server/INSIGHTS 2026-11-25 о serializer).
- Acceptance:
  - `cd server && pnpm exec vitest run test/ci-query-service.test.ts` → зелёный (AC из Satisfies);
  - typecheck + check-boundaries → 0.

#### T12 — Client: страница `/ci-runs`
- Action:
  1. `client/src/app/ci-runs/page.tsx` — тонкая страница: `AppShell` (crumb "CI Runs") + `<CiRunsView />`.
  2. `client/src/app/ci-runs/_components/CiRunsView/`:
     - URL-параметры в `helpers.ts`: `agent`, `repo`, `status`, `range`; неизвестный/нет `range` → `7d` (AC-116, AC-157, AC-158);
     - шапка: title, subtitle, "Last refreshed {relative}" из результата refresh (`lib/relative-time.ts`), Refresh
       (disabled + "Refreshing…" в процессе), без индикатора auto-refresh (AC-99, AC-101, AC-102);
     - `useCiRefreshOnMount({})` при открытии (AC-75), Refresh → тот же scope (AC-77);
     - ошибки refresh: по строке на репозиторий + Retry над таблицей (AC-121); 422 `github_token_missing` → сообщение
       со ссылкой `/settings/api-keys`, список виден (AC-123); rate limit — тот же список ошибок;
     - фильтры:
       - Agent — из `useAgents`;
       - Repository — по D19;
       - Status — Running/Completed/Failed/Unverified;
       - Time range — 4 пресета (AC-116, AC-156);
       - смена фильтра → `router.replace` + первая страница с API (AC-159);
     - `useCiRuns(params)` → `CiRunsTable`/`CiRunDrawer` из T8 (AC-104, AC-117, AC-118);
     - состояния:
       - нет установок и ранов → "No CI runs yet" + ссылка `/agents` (AC-119);
       - установки есть, ранов нет → другой текст (AC-120);
       - раны есть, но не подошли → "No CI runs match…" с видимыми фильтрами (AC-161);
       - ошибка списка → `ErrorState` + Retry (AC-122).
  3. Тест `CiRunsView.test.tsx` (паттерн client/INSIGHTS 2026-12-05: реальные hooks, stub `fetch`, мок `AppShell` и `next/navigation`):
     - ровно 1 POST refresh при открытии (AC-75);
     - Refresh disabled во время запроса (AC-102);
     - дефолт `range=7d` (AC-158), неизвестный → 7d;
     - смена фильтров уходит в query (AC-116, AC-159);
     - все состояния AC-119…AC-123 и AC-161;
     - "Load more" (AC-104);
     - нет запросов по таймеру (AC-78);
     - `NAV` из `@devdigest/ui` содержит `ci-runs` → `/ci-runs` в секции GLOBAL (AC-100).
- Satisfies: AC-75, AC-77, AC-78, AC-99, AC-100, AC-101, AC-102, AC-104, AC-116, AC-118, AC-119, AC-120, AC-121, AC-122,
  AC-123, AC-156, AC-157, AC-158, AC-159, AC-161 · Decisions: D19, D20
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths: `client/src/app/ci-runs/page.tsx`, `client/src/app/ci-runs/_components/CiRunsView/**`
- Depends-on: T3, T8
- Known gotchas:
  - страницы — клиентские, данные только через hooks;
  - `useSearchParams` под Suspense уже даёт `layout.tsx`;
  - значения из `@devdigest/shared` не импортировать: списки статусов и диапазонов — локальные `as const`;
  - ключи `ci.json` не добавлять (D24).
- Acceptance:
  - `cd client && pnpm exec vitest run CiRunsView` → зелёный (AC из Satisfies);
  - `cd client && pnpm typecheck` → 0.

#### T13 — Client: Export Wizard — каркас, состояние, Target, Configure
- Action: `client/src/app/agents/[id]/_components/ExportWizard/`:
  1. `ExportWizard.tsx`:
     - kit `Modal` с `trapFocus`, title "Export to CI", subtitle с именем агента, `ExportWizardSteps` с 4 шагами
       (AC-6, AC-148, AC-150);
     - фокус: эффект в `ExportWizard` (он родитель `Modal`, поэтому его эффект идёт после фокуса панели) ставит фокус
       на первый контрол шага при открытии и при смене шага (AC-148);
     - возврат фокуса делает `Modal`;
     - `onClose` при `isEdited` → `confirm-dialog` (AC-149).
     Props: `{ agent: Agent; open: boolean; onClose(): void; mode: { kind: 'new' } | { kind: 'update'; repos: string[];
     initialRepo?: string } }`, экспорт через `index.ts`.
  2. `useExportWizard.ts` — вся логика и данные (D12):
     - step;
     - `repoInput`/`confirmRepo` (Enter или blur), regex `^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$`, до 200 символов; ошибка
       формата без запроса (AC-9, AC-10);
     - `useCiRepoCheck`;
     - опции `{ post_as: 'github_review', triggers: ['opened','synchronize'] }` (AC-32, AC-33);
     - `workflowDraft` (null = сгенерированный) и `isEdited`;
     - `useCiPreview` с debounce 2 с на правки draft (D9, AC-27). Длиннее 20 000 символов → запрос не шлётся,
       флаг `tooLong` (AC-163);
     - `resetWorkflow` (AC-29);
     - `requestOptionChange` с подтверждением при `isEdited` (AC-37, AC-38, AC-153);
     - `installChoice`, `install()` через `useCiInstall`, `downloadZip()` через `useCiZipDownload` (AC-48, AC-51);
     - `mode` install/update (AC-15).
  3. `_components/TargetStep/`:
     - одна карточка "GitHub Actions" / "Runs on pull_request events", выбрана; других целей нет (AC-7);
     - поле "Target repository" (AC-8). В update mode с несколькими `repos` — выбор из устаревших (AC-131, AC-132);
     - результат проверки: default branch + visibility (AC-10);
     - сообщения AC-11 (ссылка `/settings/api-keys`), AC-12, AC-13 (по `repo.can_push`), AC-14 (ссылка
       `/agents/<id>?tab=ci`), AC-15, 5xx → inline + Retry (AC-145);
     - Continue: `aria-disabled` + видимая причина через `aria-describedby`, пока проверка идёт, упала или есть AC-11…14
       (AC-16, AC-151).
  4. `_components/ConfigureStep/`:
     - чипы `opened`, `synchronize` (заблокированы, "always on") и `reopened` (переключается, выкл. по умолчанию) (AC-32);
     - "Post results as": 3 варианта, первый с бейджем "recommended" (AC-33);
     - "Secrets expected": `OPENROUTER_API_KEY` со статусом и подсказкой для unknown, `GITHUB_TOKEN` "Auto-provided by Actions"
       / "ready" (AC-34, AC-35);
     - заметка о merge: текущее `ci_fail_on`, check name + Copy (clipboard), текст ruleset и "DevDigest does not configure
       rulesets." (AC-36);
     - статусы текстом (AC-152).
  5. `_components/PreviewStep/` и `_components/InstallStep/` — минимальные заглушки с финальными props
     (`{ model: WizardModel }`), чтобы собиралось; тела делает T15.
  6. Тесты `ExportWizard.test.tsx`, `useExportWizard.test.tsx`, `TargetStep.test.tsx`, `ConfigureStep.test.tsx` (stub `fetch`):
     - AC-3: при открытии поле пустое;
     - AC-6, AC-7, AC-8;
     - AC-9: нет запроса при плохом формате;
     - AC-10…AC-16;
     - AC-27: debounce → один POST preview после паузы, fake timers;
     - AC-29;
     - AC-32…AC-38 и AC-153: cancel оставляет draft и старую опцию;
     - AC-148: фокус на первом контроле; Tab не выходит; после закрытия фокус на открывшей кнопке;
     - AC-149: Esc с правками → диалог;
     - AC-151, AC-163.
- Satisfies: AC-3, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-27, AC-29, AC-32, AC-33, AC-34,
  AC-35, AC-36, AC-37, AC-38, AC-48, AC-51, AC-131, AC-132, AC-145, AC-148, AC-149, AC-151, AC-152, AC-153, AC-163 · Decisions: D9, D12
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths: `client/src/app/agents/[id]/_components/ExportWizard/**`
- Depends-on: T3
- Known gotchas:
  - у панели `Modal` нет своего `onKeyDown`: Escape и Tab обрабатывает `useFocusScope` со стеком ловушек
    (client/INSIGHTS 2026-12-12);
  - кнопка Close у Modal: `getAllByRole("button", { name: "Close" }).at(-1)` (client/INSIGHTS 2026-12-12);
  - blocked-действия — `aria-disabled="true"` + no-op click + `aria-describedby`, настоящий `disabled` только на время запроса;
    в тестах `toHaveAttribute('aria-disabled','true')` + `toHaveAccessibleDescription` (client/INSIGHTS 2026-12-12);
  - popup в Modal — popover + fixed (client/INSIGHTS 2026-11-27, `SearchableSelect`);
  - мутация install живёт в `useExportWizard`, а не в шаге: результат переживает смену шага (client/INSIGHTS 2026-12-08);
  - `navigator.clipboard` в jsdom застабить;
  - значения из `@devdigest/shared` не импортировать (regex и списки локально).
- Acceptance:
  - `cd client && pnpm exec vitest run ExportWizard useExportWizard TargetStep ConfigureStep` → зелёные (AC из Satisfies);
  - `cd client && pnpm typecheck` → 0.

### Phase 4 — HTTP, Preview/Install, вкладка CI (W4)

#### T14 — Server http: маршруты, `routes.ts`, getter в контейнере
- Action:
  1. `http/schemas.ts`: response-схемы = shared контракты (`CiRepoCheck`, `CiExportPreview`, `CiExport`, `AgentCiState`,
     `CiRunsPage`, `CiRefreshResult`), `IdParams` из `_shared/schemas.ts`.
  2. `http/export-routes.ts`: repo-check (querystring `CiRepoCheckQuery`), preview, install (`reply.code(201)`), zip, `GET /agents/:id/ci`.
     Zip:
     - JSDoc строкой выше `app.post(`: `/** onion-allow route-declares-response: binary zip body, not JSON */`;
     - заголовки `content-type: application/zip`, `content-disposition: attachment; filename="devdigest-ci-<slug>.zip"`;
     - `reply.send(Buffer.from(bytes))`.
  3. `http/runs-routes.ts`: `GET /ci/runs` (querystring `CiRunsQuery`), `POST /ci/refresh` (body `CiRefreshInput`, уже nullish).
  4. Каждый handler: `getContext(container, req)` → один вызов use case. `config.rateLimit` из `CI_RATE_LIMITS` (AC-136).
  5. `routes.ts` (заменить тело stub): берёт `app.container.ciPorts`, строит `CiExportService`, `CiRefreshService`,
     `CiQueryService` один раз и регистрирует оба sub-plugin с сервисами в options (D5).
  6. `server/src/platform/container.ts` — append-only:
     - импорты;
     - `private _ciPorts?: CiPorts;`;
     - один getter `get ciPorts(): CiPorts`, который собирает:
       - `store`, `uow` (T7);
       - `agents` — object literal над `agentsRepo.get`/`list`;
       - `skills` — над `skillsForAgent.forAgent` (`name`, `version`, `text`, D7);
       - `runner: new FsRunnerBundleReader(this.config.ciRunnerDistDir)`;
       - `github: () => createCiGitHub({ token: () => this.secrets.get('GITHUB_TOKEN') })`;
       - `artifacts: new FflateZipReader()`, `zip: new FflateZipWriter()`, `now: () => new Date()`.
  7. Тест `server/test/ci-routes.test.ts` (голый `Fastify()`, zod compilers, `setErrorHandler` как в `app.ts`,
     `@fastify/rate-limit { global: false }` до `register`, decorated `container { auth, ciPorts: фейки }` —
     server/INSIGHTS 2026-12-05/12-08/12-12):
     - реальный 429 на 31-м/6-м/7-м запросе для каждого из 5 маршрутов (AC-136);
     - 422 `github_token_missing` на repo-check, preview, install, refresh (AC-137);
     - 422 reasons AC-138;
     - `target: 'circle'` → 422 (AC-139);
     - `workflow` длиной 20 001 → 422, `details` содержит issue с `path ['workflow']` и `maximum 20000` (AC-162);
     - нарушения → `details.violations` (AC-140);
     - 404 для агента чужого workspace на каждом маршруте (AC-135);
     - фейк GitHub с 503 → 502 `external_service_error` (AC-145);
     - 201 + `CiExport` на install;
     - zip: `content-type` и разархивированные пути (AC-51);
     - repo-check возвращает branch и visibility (AC-10);
     - preview: skill-файл равен блоку, который отдаёт фейковый `skills` (AC-21, проводка).
- Satisfies: AC-10, AC-11, AC-21, AC-51, AC-135, AC-136, AC-137, AC-138, AC-139, AC-140, AC-145, AC-162 · Decisions: D5, D6, D7, D21
- Module: server
- Type: backend
- Skills to use: onion-architecture, fastify-best-practices, zod, typescript-expert, security
- Owned paths: `server/src/modules/ci/routes.ts`, `server/src/modules/ci/http/**`, `server/src/platform/container.ts`
  (append only: импорты, одно поле, один getter), `server/test/ci-routes.test.ts`
- Depends-on: T6, T7, T9, T10, T11
- Known gotchas:
  - `inject()` в `buildApp` не даёт 429 (`nodeEnv === 'test'` отключает плагин): реальный 429 только на голом Fastify
    (server/INSIGHTS 2026-12-08);
  - без `setErrorHandler` у ответа 429 `error` — строка (server/INSIGHTS 2026-12-12);
  - response-схема строже данных → 500 (server/INSIGHTS 2026-11-25);
  - bodyless POST приходит в валидатор как `null` → body-схема nullish (server/INSIGHTS 2026-12-12);
  - `reply.code(4xx)` в routes запрещён (`route-throws-errors`), только throw;
  - `container.ts` может быть CRLF: править Edit, потом `git diff --stat` (server/INSIGHTS 2026-12-02);
  - `modules/index.ts` заморожен, запись `ci` уже есть.
- Acceptance:
  - `cd server && pnpm exec vitest run test/ci-routes.test.ts` → зелёный (AC из Satisfies);
  - `cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'` → весь unit-набор зелёный;
  - check-boundaries → 0 новых нарушений.

#### T15 — Client: Export Wizard — шаги Preview и Install
- Action (props `{ model: WizardModel }` из T13; хук и каркас не менять, нужен новый field → сообщить):
  1. `_components/PreviewStep/`:
     - "FILES TO CREATE" из `preview.files` в порядке ответа (AC-17);
     - при открытии выбран workflow (AC-19);
     - не-workflow файлы с меткой "read-only", содержимое только для чтения; runner-файлы — размер и SHA-256 без содержимого
       (AC-23, AC-25);
     - `runner.available === false` → "Runner not built — run `cd agent-runner && pnpm build`" (AC-24);
     - workflow — моноширинный `Textarea`, правка → `model.setWorkflowDraft`;
     - нарушения под редактором ("Line N: …"), индикатор проверки (AC-27);
     - `tooLong` → сообщение (AC-163);
     - "Reset to generated" (AC-29);
     - "Show changes" при `isEdited`: line diff через `client/src/lib/line-diff.ts` с метками added/removed текстом (AC-30);
     - публичный репозиторий → предупреждение (AC-31).
  2. `_components/InstallStep/`:
     - две опции, первая выбрана с бейджем (AC-39); текст "Open a PR" с N = `preview.files.length` (AC-40);
     - Install (в update mode "Update CI config", AC-15): `aria-disabled` + видимая причина при нарушениях / `tooLong`
       ("Fix the workflow problems in Preview", AC-28, AC-164) или без раннера (сообщение AC-24, AC-41) (AC-151);
     - на время запроса "Installing…" + `disabled` (AC-49);
     - ошибка inline + Retry (AC-48, AC-145); `github_workflow_scope_missing` → текст AC-144;
     - success: ссылка на PR + чеклист из 4 пунктов со ссылкой на Actions secrets (AC-50);
     - zip → скачивание и подтверждение с именем файла (AC-51).
  3. Тесты `PreviewStep.test.tsx`, `InstallStep.test.tsx` с моделью-фикстурой и с реальным `useExportWizard` поверх stub `fetch`:
     AC-17, AC-19, AC-23…AC-25, AC-27, AC-28, AC-29…AC-31, AC-39…AC-41, AC-48…AC-51, AC-144, AC-145, AC-151, AC-163, AC-164.
- Satisfies: AC-15, AC-17, AC-19, AC-23, AC-24, AC-25, AC-27, AC-28, AC-29, AC-30, AC-31, AC-39, AC-40, AC-41, AC-48, AC-49,
  AC-50, AC-51, AC-144, AC-145, AC-151, AC-163, AC-164 · Decisions: D9
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths: `client/src/app/agents/[id]/_components/ExportWizard/_components/PreviewStep/**`,
  `client/src/app/agents/[id]/_components/ExportWizard/_components/InstallStep/**`
- Depends-on: T13
- Known gotchas:
  - тот же паттерн blocked-действий и Modal, что в T13;
  - `URL.createObjectURL` в jsdom застабить;
  - текст пользователя рендерится только как plain text, без `dangerouslySetInnerHTML`;
  - ключи `ci.json` не добавлять.
- Acceptance:
  - `cd client && pnpm exec vitest run PreviewStep InstallStep` → зелёные (AC из Satisfies);
  - `cd client && pnpm typecheck` → 0.

#### T16 — Client: вкладка CI агента + подключение в AgentEditor
- Action:
  1. `AgentEditor/constants.ts` — append `{ key: "ci", labelKey: "editor.tabs.ci", icon: "Workflow" }` после `evals`.
     `AgentEditor.tsx` — ветка `{tab === "ci" && <CiTab key={agent.id} agent={agent} />}` и JSDoc-строка о вкладке (AC-1).
  2. `AgentEditor/_components/CiTab/`:
     - `useAgentCiState`, `useCiRefreshOnMount({ agent_id })` при открытии (AC-76), Refresh (AC-77), "Last refreshed" (AC-99),
       ошибки refresh по репозиториям + Retry (AC-121);
     - 0 установок → "Not in CI yet" + текст + "Add to CI" (AC-2);
     - ≥ 1 → "CI deployment", "Active in N repos" (N = `active`), "Update CI config", "Add to CI" (AC-124);
     - "Add to CI" / "Add repository" открывают wizard `{ kind: 'new' }` с пустым полем (AC-3);
     - выключенный агент / не openrouter → все экспорт-действия `aria-disabled` с причиной (AC-4, AC-5, AC-151);
     - "Update CI config": есть устаревшие → wizard update с выбором репо; нет → disabled "All installations are up to date"
       (AC-132);
     - "Fail CI on": собственный radiogroup-контрол (стрелки, Space/Enter) Never/Critical/Warning +/Any + help, сохранение
       через `useUpdateAgent` `{ ci_fail_on }`, затем инвалидация `ciKeys.agentState` (AC-125, AC-126);
     - строки установок (AC-127, AC-128, AC-130, AC-131, AC-134):
       - репо-ссылка, бейдж "GitHub Actions";
       - статус ("Pending PR" со ссылкой на PR / Active / Closed / Removed);
       - последний ран (статус + относительное время);
       - версии агента и шаблона;
       - Up to date / Out of date / "Unknown — runner not built";
       - секрет не задан → предупреждение + ссылка на Actions secrets;
       - "Update" в устаревшей строке → wizard update для этого репо;
       - ссылка на файл workflow;
     - заметка "Disabling or deleting this agent…" (AC-134);
     - история ранов: `useCiRuns({ agent_id })` без `range` + `CiRunsTable`/`CiRunDrawer` через
       `@/app/ci-runs/_components/...` (D11) + ссылка "Open in CI Runs" → `/ci-runs?agent=<id>` (AC-133);
     - все статусы текстом (AC-152).
  3. Тест `CiTab.test.tsx`: рендер `AgentEditor` с `tab="ci"` (вкладка после Evals) + все AC-1…AC-5, AC-76, AC-77, AC-99,
     AC-121, AC-124…AC-134, AC-151, AC-152. Stub `fetch`, реальные hooks, `PUT /agents/:id` с `ci_fail_on`.
- Satisfies: AC-1, AC-2, AC-3, AC-4, AC-5, AC-76, AC-77, AC-78, AC-99, AC-121, AC-124, AC-125, AC-126, AC-127, AC-128, AC-129
  (отображение), AC-130, AC-131, AC-132, AC-133, AC-134, AC-151, AC-152 · Decisions: D11, D18, D20
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths: `client/src/app/agents/[id]/_components/AgentEditor/_components/CiTab/**`,
  `client/src/app/agents/[id]/_components/AgentEditor/constants.ts` (append), `client/src/app/agents/[id]/_components/AgentEditor/AgentEditor.tsx` (append)
- Depends-on: T3, T8, T13
- Known gotchas:
  - `key={agent.id}` сбрасывает состояние при переходе на другого агента: App Router не размонтирует компонент
    (client/INSIGHTS 2026-12-13);
  - `AgentEditor.test.tsx` не трогать: он проверяет Evals после Context, новая вкладка его не ломает;
  - Config остаётся смонтированным под `hidden` (client/INSIGHTS 2026-11-27), не менять;
  - ключи `ci.json` не добавлять.
- Acceptance:
  - `cd client && pnpm exec vitest run CiTab AgentEditor` → зелёные (AC из Satisfies);
  - `cd client && pnpm typecheck` → 0.

### Phase 5 — Сквозная проверка с реальной БД (W5)

#### T17 — Server: сквозные `.it` тесты CI API
- Action:
  1. `server/test/ci-api.it.test.ts` (testcontainers): реальные `DrizzleCiStore`/`DrizzleCiUnitOfWork`, фейки GitHub,
     runner и skills, голый `Fastify()` + `ciRoutes` с decorated `container { auth (workspace из seed-фикстуры теста), ciPorts }`.
     Сценарии:
     - install пишет установку и exported version (AC-47);
     - сбой фейка на `openPull` → 0 строк `ci_installations` (AC-48);
     - zip → счётчики строк всех CI-таблиц и `agent_runs` не изменились (AC-52);
     - refresh с проверенным раном → ровно 1 `agent_runs` (`source 'ci'`, `pr_id` null, `multi_agent_run_id` null),
       1 `run_traces`, 1 `ci_runs` `verified` (AC-90);
     - сбой на втором ране оставляет первый (AC-94);
     - новая attempt заменяет строку и удаляет старый `agent_runs` (AC-93);
     - `GET /ci/runs?range=24h` на ранах 2 ч и 3 дня назад → только первый (AC-160);
     - агент и раны другого workspace → 404 и невидимы (AC-135).
  2. `server/test/ci-run-detail.it.test.ts`: `buildApp` с БД testcontainers (харнесс `runs-detail.it.test.ts`). Записать
     проверенный CI-ран через `DrizzleCiStore`, затем:
     - `GET /runs/:id` → 200, `status: 'done'`, `review: null`, `pr_id`/`repo_full_name`/`pr_number` null (AC-146);
     - строк `reviews`/`findings` нет, `pr_id` null (AC-147).
- Satisfies: AC-47, AC-48, AC-52, AC-90, AC-93, AC-94, AC-135, AC-146, AC-147, AC-160 · Decisions: D21
- Module: server
- Type: test
- Skills to use: onion-architecture, drizzle-orm-patterns, typescript-expert, security
- Owned paths: `server/test/ci-api.it.test.ts`, `server/test/ci-run-detail.it.test.ts`
- Depends-on: T7, T14
- Known gotchas:
  - `.it` при отсутствии Docker молча пропускаются: в отчёте показать "passed", не "skipped";
  - testcontainers поднимает свою БД и миграции, `devdigest_ci` не трогается;
  - на rebase после SPEC-06 этот тест — главный сторож AC-146 (reviews меняет A);
  - не использовать `offlineOverrides` для LLM: CI не вызывает модель; GitHub только фейк.
- Acceptance:
  - `cd server && pnpm exec vitest run ci-api.it.test ci-run-detail.it.test` (Docker) → зелёные, 0 skipped
    (AC-47, AC-48, AC-52, AC-90, AC-93, AC-94, AC-135, AC-146, AC-147, AC-160).

## Parallel waves
Dispatcher: модель `sonnet`, ≤ 5 implementers одновременно, в каждый prompt — Common brief + текст задачи + ссылка на план.
- Wave 1: T1, T2, T3 — 3 implementer (пути не пересекаются).
- Wave 2: T4, T5, T6, T7, T8 — 5 implementer (T4/T5 — разные файлы `domain/`, T6 — адаптер, T7 — `infrastructure/`, T8 — client).
- Wave 3: T9, T10, T11, T12, T13 — 5 implementer (три разных файла `application/`, два client-каталога).
- Wave 4: T14, T15, T16 — 3 implementer (`http/` + `routes.ts` + `container.ts`; `ExportWizard/_components/{PreviewStep,InstallStep}`; `CiTab` + AgentEditor).
- Wave 5: T17 — 1 implementer.
- После каждой волны: `cd server && pnpm typecheck` и `cd client && pnpm typecheck`. Если в волне был backend — ещё
  check-boundaries. Сообщения о недостающих ключах `ci.json` или shared-изменениях обрабатываются до следующей волны.
- После W5: `architecture-reviewer`, потом `plan-verifier` (матрица AC → task → test), потом `test-writer` для AC без теста,
  потом `doc-writer`, потом `/engineering-insights`.

DAG: T1, T2, T3 → (T4, T5, T6, T7 ← T1; T8 ← T3) → (T9 ← T1, T4; T10 ← T1, T5; T11 ← T1, T4, T5; T12 ← T3, T8; T13 ← T3)
→ (T14 ← T6, T7, T9, T10, T11; T15 ← T13; T16 ← T3, T8, T13) → T17 ← T7, T14. Циклов нет.

## Testing
| Код | Файл(ы) | Задача |
|---|---|---|
| S-const | `server/test/ci-constants.test.ts` | T1 |
| S-slug, S-manifest, S-bundle, S-wf, S-wfcheck, S-fresh | `server/test/ci-domain-{slug,manifest,bundle,workflow,workflow-check,freshness}.test.ts` | T4 |
| S-status, S-ingest, S-rows, S-query | `server/test/ci-domain-{installation-status,ingest,run-rows,runs-query}.test.ts` | T5 |
| S-gh | `server/test/ci-github-adapter.test.ts` (loopback HTTP) | T6 |
| S-store.it, S-bundle-fs, S-zip | `server/test/ci-store.it.test.ts`, `ci-runner-bundle.test.ts`, `ci-zip-writer.test.ts` | T7 |
| S-export | `server/test/ci-export-service.test.ts` | T9 |
| S-refresh | `server/test/ci-refresh-service.test.ts` | T10 |
| S-read | `server/test/ci-query-service.test.ts` | T11 |
| S-routes | `server/test/ci-routes.test.ts` (голый Fastify, реальный 429) | T14 |
| S-api.it, S-detail.it | `server/test/ci-api.it.test.ts`, `ci-run-detail.it.test.ts` | T17 |
| R-prov, R-run, R-canary, R-index | `agent-runner/src/{provenance,run,redact,index}.test.ts` | T2 |
| C-hooks, C-steps | `client/src/lib/hooks/ci.test.ts`, `client/src/vendor/ui/ExportWizardSteps.test.tsx` | T3 |
| C-table, C-drawer, C-lib | `client/src/app/ci-runs/_components/{CiRunsTable,CiRunDrawer}/*.test.tsx`, `_lib/*.test.ts` | T8 |
| C-page | `client/src/app/ci-runs/_components/CiRunsView/CiRunsView.test.tsx` | T12 |
| C-wiz | `ExportWizard/{ExportWizard,useExportWizard}.test.tsx`, `TargetStep`, `ConfigureStep` | T13 |
| C-preview, C-install | `ExportWizard/_components/{PreviewStep,InstallStep}/*.test.tsx` | T15 |
| C-tab | `AgentEditor/_components/CiTab/CiTab.test.tsx` | T16 |

Каждый `it` называет AC id (например, `it('AC-93 replaces an earlier attempt …')`), чтобы plan-verifier собрал матрицу.
Ручная проверка на демо-репозитории (спека, Manual verification 1–7) — после всех волн и только с явного "да" пользователя
на каждую запись в GitHub, с названием репозитория.

## Final verification (main session после W5, по спеке)
```sh
cd agent-runner && pnpm typecheck && pnpm test && pnpm build
cd reviewer-core && npm test && npm run typecheck
cd server && pnpm typecheck && pnpm exec vitest run --exclude '**/*.it.test.ts'
cd server && pnpm exec vitest run .it.test                    # Docker
cd server && pnpm verify:l06
cd server && bash ../.claude/skills/onion-architecture/scripts/check-boundaries.sh
cd client && pnpm test && pnpm typecheck
git diff --name-only lab-L07...HEAD   # только owned + append-only: container.ts, AgentEditor/{constants.ts,AgentEditor.tsx}, agents.json, api.ts (D10), docs/plans/export-to-ci.md
```
`pnpm install --frozen-lockfile` из спеки main session запускает только после разрешения пользователя (P2).
Evals изменённого `agent-runner/CLAUDE.md` (`evals/README.md`) требуют LLM-ключей и денег: только с согласия пользователя.
После rebase на смёрженный SPEC-06 весь список повторяется.

## Risks
- R0 — P1: база worktree не та. Без fast-forward на `lab-L07` implementers не увидят контракты и упадут на typecheck.
- R1 — Rebase на A: конфликты в append-only `container.ts`. A может поменять `reviews/repository/run.repo.ts`
  (`getRunDetailBase`) — тогда AC-146 ловит `ci-run-detail.it.test.ts`. A должен исключать `source = 'ci'` из своих чтений.
- R2 — Поведение GitHub проверяется только вручную на демо:
  - код ответа при отказе записи workflow без scope (AC-144);
  - `path` и `pull_requests` у workflow run (AC-88);
  - права на список секретов (AC-35);
  - redirect при скачивании артефакта.
  Маппинг адаптера сделан с запасом (403/404/422 + текст "workflow").
- R3 — Бюджет GitHub API: refresh ≈ 6 вызовов на новый ран (артефакты, download, 4 каталога), не больше 30 ранов на
  установку. Финальные раны пропускаются (AC-82), rate limit останавливает refresh (AC-96).
- R4 — Вне scope: Skills Lab stats (`reviews/repository/skill-usage.repo.ts:59-66`) считают все `done`-раны workspace,
  то есть CI-раны тоже. Модуль reviews заморожен. Нужен follow-up в отдельной задаче.
- R5 — Пересборка раннера меняет digest и runner-файлы, и все установки становятся "Out of date". Это ожидаемо (AC-129).
  Старые pins со временем устаревают: обновление pins поднимает `CI_WORKFLOW_TEMPLATE_VERSION` (D23).
- R6 — D10 (`api.ts`) и D11 (cross-route импорт `@/app/ci-runs/...`) отступают от обычной раскладки client, нужно
  подтверждение пользователя. Иначе путь вне owned-списка спеки или прямой `fetch` в hooks.
- R7 — Чтения спеки D7 (enabled-скиллы), D17 (попытки), NFR-note AC-129: если пользователь думает иначе, правится спека
  (`spec-creator` REVISE).
- R8 — Варианты фильтра Repository (D19) неполные, пока раны другого репо не загружены. Полный список требует
  shared-изменения (`CiRunsPage.repos`), а оно заморожено.
- R9 — `.it` тесты без Docker пропускаются молча. Acceptance требует "0 skipped".
- R10 — Документация (`server/README.md` API map, `client/README.md` route map, `agent-runner/README.md`, README модуля `ci`)
  пишется `doc-writer` после `/run-plan` и выходит за owned-список спеки (`server/README.md` SPEC-06 называет общим append-only).
  Пользователь подтверждает это при запуске `doc-writer`.

## Success criteria
- Все команды Final verification зелёные, `.it` выполнены (не skipped), onion check без новых нарушений,
  `git diff --name-only` только по разрешённым путям.
- plan-verifier: 164/164 AC с кодом и тестом.
- `architecture-reviewer`: PASS.
- Ручная проверка 1–7 из спеки на демо-репозитории проходит (с разрешения пользователя на каждую запись в GitHub).

## Red-flags check
- [x] Каждый AC → ≥ 1 задача, у каждой задачи есть `Satisfies:` с существующими AC id
- [x] Каждый AC доказан Acceptance-командой или тестовым файлом, который его называет (таблица AC, колонка "Доказано")
- [x] Ни одна задача не создаёт, не правит, не утверждает спеку и не меняет её статус; требования здесь не добавлялись (трактовки — D7, D17, NFR-note)
- [x] Спека прошла plan-readiness (`approved`, нет `NEEDS CLARIFICATION`)
- [x] Execution mode выбрал пользователь (multi-agent, sonnet, ≤ 5), форма плана ему соответствует
- [x] Зависимости образуют DAG
- [x] multi-agent: owned paths внутри каждой волны не пересекаются
- [x] Каждый Acceptance измерим (команда + ожидаемый результат + AC id)
- [x] Ни одна задача не трогает do-not-touch и FROZEN пути (миграции, схема, shared, baselines, seed, reviewer-core, lockfiles)
- [x] Ничего не исполнялось: нет правок кода, запусков implementer/reviewer и тестов; Status всё ещё draft
