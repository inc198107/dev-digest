# Plan: Project Context Rescan
Status: approved (by the user, 2026-12-08)

## Overview
Source: `specs/SPEC-04-project-context-rescan.md` (SPEC-04, Status: approved 2026-12-08). Execution mode: multi-agent (chosen by the user).
Executed by `implementer` agents after the user approves this plan.

Что делаем: маршрут `POST /repos/:id/context/reindex` пересобирает список документов из локального клона так же, как `GET /repos/:id/context`, и не трогает git, GitHub, repo-intel и LLM. Кнопка "Rescan" встаёт рядом с Resync в общей hint-панели `ContextStateView`, которую используют страница Project Context, таб Context агента и таб Project context скилла. Успешный ответ кладётся в кеш списка, остальные кешированные данные project-context этого репо перезагружаются, а результат объявляется в polite live region.

Чего не делаем:
- не меняем контракты `@devdigest/shared` (ни одну из двух копий);
- не меняем БД и миграции;
- не трогаем MCP и e2e;
- не правим документацию в задачах (это doc-writer, D9).

Порядок со смежным планом: SPEC-04 (этот план) выполняется первым, потом `docs/plans/grouped-project-context.md` (SPEC-03).

## Acceptance criteria (from the spec, ids unchanged)
- AC-1 — POST заново строит список из клона по правилам обнаружения SPEC-01, ответ 200 → T1
- AC-2 — тело ответа в форме `ContextDocumentList`, `generated_at` равен времени этого скана → T1
- AC-3 — для того же состояния клона `state`, `folders`, `documents`, `truncated`, `total_tokens` совпадают с GET → T1
- AC-4 — ни одной git-команды, ни одного запроса к GitHub, ни одной index-задачи repo-intel → T1
- AC-5 — не меняются файлы клона, вложения, агенты и скиллы → T1
- AC-6 — ни одного вызова LLM → T1
- AC-7 — изменённый текст документа даёт размер в токенах по текущему тексту → T1
- AC-8 — если клона нет, ответ 200, пустой список, state `no_clone` → T1
- AC-9 — репо из чужого workspace даёт 404 с конвертом `{ error: { code, message } }` → T1
- AC-10 — id не uuid даёт 422 с конвертом и кодом `validation_error` → T1
- AC-11 — больше 30 запросов в минуту: на каждый лишний ответ 429 → T1
- AC-12 — при state `ok` страница, таб агента и таб скилла показывают кнопку "Rescan" рядом с Resync → T2
- AC-13 — при `no_clone` кнопки Rescan нет → T2
- AC-14 — одно нажатие отправляет ровно один POST для репо, список которого показан → T2
- AC-15 — пока запрос идёт, кнопка disabled и показывает занятость → T2
- AC-16 — пока Resync запрошен или идёт ожидание его конца, Rescan disabled → T2
- AC-17 — после успеха показывается список из ответа, без перезагрузки страницы → T2
- AC-18 — после успеха перезагружаются вложения агента и скилла со статусами, inherited и текст открытого превью → T2
- AC-19 — после успеха polite live region объявляет "Document list updated · N documents" → T2
- AC-20 — после успеха на странице футер показывает "refreshed" по `generated_at` ответа → T2
- AC-21 — новый `.md` в папке клона появляется после Rescan без перезагрузки → T1 (сервер), T2 (UI)
- AC-22 — у вложенного файла, удалённого из клона, после Rescan таб показывает "missing" → T2
- AC-23 — при ошибке (сеть, 404, 429, 5xx) остаётся прежний список → T2
- AC-24 — при ошибке toast с сообщением ошибки → T2
- AC-25 — после ошибки кнопка снова enabled → T2
- AC-26 — нативная кнопка с accessible name "Rescan documents of <owner/name>" → T2
- AC-27 — надпись, accessible name и сообщение live region берутся из next-intl → T2

## Plan-readiness
Все 27 AC получили вердикт OK, Spec issues нет (отчёт pass 1). Ключевые основания:
- AC-1..AC-8 закрывает существующий `ProjectContextService.listDocuments` (`server/src/modules/project-context/service.ts:61-100`). В его deps нет git, GitHub, repo-intel, jobs и LLM (`service.ts:33-42`). Токенизатор `CachingTokenizer` кеширует по sha256 содержимого (`server/src/adapters/tokenizer/index.ts:63-95`).
- AC-9: `requireRepo` бросает `NotFoundError` (`service.ts:270-274`), конверт строится в `server/src/app.ts:175-179`.
- AC-10: `IdParams` проверяет uuid (`server/src/modules/_shared/schemas.ts:11`), 422 отдаёт `app.ts:140-148`.
- AC-11: лимит задаётся в `config.rateLimit` маршрута (`CONTEXT_RATE_LIMIT`, 30/min, `schemas.ts:9`).
- AC-12, AC-13: hint-панель рисуется только в состоянии ok (`ContextStateView.tsx:80-107`).
- AC-14..AC-16: `api.post` (`client/src/lib/api.ts:67-68`), `Button loading` (`client/src/vendor/ui/primitives/Button.tsx:24,71`), состояние Resync живёт в `ResyncHint.tsx:14-15`.
- AC-17, AC-18: ключи кеша и предикат `isRepoContextKey` (`client/src/lib/hooks/project-context.ts:24-35,216-219`).
- AC-20: футер (`ProjectContextView.tsx:48,101-110`) и `agoSince` (`client/src/lib/relative-time.ts:17`). Футер скрыт в пустом состоянии, при ошибке и в no_clone; это прописано в самой спеке (строка "Refreshed time" таблицы Inputs, edge case о no_clone).
- AC-24: `MutationCache.onError` (`client/src/lib/providers.tsx:50-53`).
- AC-26: `ButtonProps` расширяет `ButtonHTMLAttributes` (`client/src/vendor/ui/primitives/tokens.ts:24-25`).

## Decisions
- D1 — Где живут мутация Rescan и live region? → `ContextStateView` вызывает `useContextRescan()` и рисует постоянный `sr-only` live region во всех ветках (no_clone включительно). `ResyncHint` получает `onRescan` и `isRescanning` и рисует кнопку. Имя репо `ResyncHint` находит сам через `useActiveRepo().repos`. Чтобы одинаковое сообщение объявлялось повторно, текст очищается при клике и выставляется при успехе. (user)
- D2 — Как обновлять кеш? → `mutate(repoId)`. В `onSuccess(list, repoId)` по очереди:
  1. `cancelQueries(list(repoId))`;
  2. `setQueryData(list(repoId), list)`;
  3. `invalidateQueries` по предикату `isRepoContextKey(key, repoId) && key[1] !== "list"`.

  Лишнего GET списка нет. (user)
- D3 — Сервер: новый метод или константа? → Нет. Маршрут вызывает `service.listDocuments` и использует `CONTEXT_RATE_LIMIT`. Тест фиксирует литерал `{ max: 30, timeWindow: '1 minute' }`. (user)
- D4 — Как доказать AC-11? → Проверка `config.rateLimit` через `onRoute` плюс настоящий 429: голый `Fastify()` и `@fastify/rate-limit` с `{ global: false }`, 31 inject, ожидаем 30 ответов 200 и один 429. (user)
- D5 — Как разделить серверные тесты? → Новый герметичный `server/test/project-context-rescan.test.ts` (AC-2..AC-8) и расширенный `server/test/project-context.it.test.ts` (AC-1, AC-3, AC-5, AC-8, AC-9, AC-10, AC-21). (user)
- D6 — Как показывать занятость? → Видимая надпись остаётся "Rescan", спиннер даёт `loading`, плюс `aria-busy`. Надписи "Rescanning…" нет. (user)
- D7 — Сообщение live region → ICU plural `"Document list updated · {count, plural, one {# document} other {# documents}}"`, при N=1 получается "1 document". (user)
- D8 — Кто пишет тесты? → Реализаторы внутри своих задач. Название каждого теста начинается с `SPEC-04 AC-n`. `test-writer` подключается только для строк "no test" из отчёта plan-verifier. (user)
- D9 — Документация → правки из раздела спеки "Documentation to update" делает doc-writer на закрытии. Реализаторы меняют только JSDoc-заголовки со списком маршрутов: `routes.ts:15-23` и шапку `client/src/lib/hooks/project-context.ts:1-6`. (user)
- D10 — Execution mode → multi-agent, одна волна: T1 (backend) ‖ T2 (ui). (user)
- D11 — Где стоит кнопка и какая у неё иконка? → В hint-панели между текстом подсказки и кнопкой Resync: `kind="secondary" size="sm"`, иконка `FileText` из `Icon` (не `RefreshCw`, чтобы два действия различались; при `loading` иконку всё равно заменит спиннер). (default, not confirmed; деталь реализации от планировщика, пользователя об этом не спрашивали)

## Recommendations
- Adopted: R1 (D1), R2 (D2), R3 (D3), R4 (D4), R5 (D5), R6 (D6), R7 (D7), R8 (D8), R9 (D9).
- Not adopted (альтернативы из pass 1):
  - мутация и live region только внутри `ResyncHint`: при `no_clone` объявление теряется;
  - хук в каждой вьюхе: дублирование и правки в `ContextAttachPanel.tsx`;
  - обычный `invalidateRepoContext` вместо `setQueryData`;
  - отдельный `rescanDocuments` или `CONTEXT_RESCAN_RATE_LIMIT`;
  - для AC-11 только проверка конфига;
  - серверные тесты только `.it`;
  - надпись "Rescanning…";
  - буквальный шаблон `{count} documents`;
  - отдельный проход test-writer до plan-verifier.

## Architecture changes
- **server (только http-кольцо):** в `server/src/modules/project-context/routes.ts` новый маршрут `POST /repos/:id/context/reindex`.
  - Без тела, `params: IdParams`, `response: { 200: ContextDocumentList }`, `config.rateLimit: CONTEXT_RATE_LIMIT`.
  - Handler: `getContext` → `service.listDocuments(workspaceId, req.params.id)`.
  - Не меняются: `service.ts`, `ports.ts`, `schemas.ts`, `container.ts`, `modules/index.ts`, схема БД, миграции.
- **Контракты:** не меняются. `ContextDocumentList` берём как есть, `@devdigest/shared` (server и client) не трогаем.
- **client, `client/src/lib/hooks/project-context.ts`:** новый экспорт `useContextRescan()`. Возвращает `useMutation<ContextDocumentList, Error, string>`, `mutate(repoId)` делает `POST /repos/${repoId}/context/reindex`. В предикате инвалидации переиспользуется существующий `isRepoContextKey`, ключ `list` из него явно исключается.
- **client, `client/src/components/project-context/ContextStateView/ContextStateView.tsx`:**
  - хук `useContextRescan()` и состояние объявления;
  - live region `<p role="status" aria-live="polite" className="sr-only">` во всех ветках;
  - в `ResyncHint` передаются `onRescan` и `isRescanning`.
- **client, `.../ContextStateView/_components/ResyncHint/ResyncHint.tsx`:** кнопка Rescan с `aria-label`, `loading`, `aria-busy` и `disabled` на время Resync.
- **client, `client/messages/en/context.json`:** три новых ключа в `context.state`: `rescan`, `rescanLabel`, `rescanDone`.
- **Не меняются:** `ProjectContextView.tsx`, `ContextAttachPanel.tsx`, showcase (если smoke-тест зелёный), MCP, e2e, reviewer-core.

## Tasks
### Phase 1 — Rescan route and action (one wave)

#### T1 — Маршрут `POST /repos/:id/context/reindex` и серверные тесты
- Action:
  1. В `server/src/modules/project-context/routes.ts` сразу после маршрута `GET /repos/:id/context` (сейчас строки 32-42) добавить:
     ```ts
     app.post(
       '/repos/:id/context/reindex',
       {
         config: { rateLimit: CONTEXT_RATE_LIMIT },
         schema: { params: IdParams, response: { 200: ContextDocumentList } },
       },
       async (req) => {
         const { workspaceId } = await getContext(container, req);
         return service.listDocuments(workspaceId, req.params.id);
       },
     );
     ```
     Тела запроса и `body`-схемы нет. В JSDoc-шапке плагина (строки 15-23) после строки GET list добавить строку
     `POST /repos/:id/context/reindex  rescan the clone as it is: same body as the GET list, no git/GitHub/repo-intel/LLM (30/min)`.
     Новых методов сервиса, констант, портов и правок DI нет (D3).
  2. В `server/test/project-context-routes.test.ts`:
     - (a) В существующий тест на `onRoute` добавить `expect(limits.get('POST /repos/:id/context/reindex')).toEqual({ max: 30, timeWindow: '1 minute' })`, литералом, не константой (D3). Сделать это отдельным `it` с названием `SPEC-04 AC-11: …`.
     - (b) Новый `it('SPEC-04 AC-11: answers 429 to the 31st rescan within a minute', …)`:
       - голый `Fastify()`, `validatorCompiler` и `serializerCompiler`;
       - `await app.register(rateLimit, { global: false })` из `@fastify/rate-limit` строго до `register(projectContextRoutes)`;
       - `app.decorate('container', { auth: { currentUser: async () => ({ id: 'u1' }), currentWorkspace: async () => ({ id: 'w1' }) }, projectContextService: { listDocuments: async () => FIXTURE } } as never)`, где `FIXTURE` — валидный `ContextDocumentList` (например, `state: 'no_clone'`, пустой список);
       - 31 раз `inject` POST на `/repos/<uuid>/context/reindex`;
       - первые 30 ответов 200, 31-й 429.
  3. Новый герметичный `server/test/project-context-rescan.test.ts`.
     - Голый `Fastify()` (как в п. 2), контейнер:
       `{ auth, projectContextService: new ProjectContextService({ reader, tokens: new CachingTokenizer(inner), store, uow, directory, folders: ['specs','docs','insights'], now: clock }), git, github, repoIntel, jobs, llm }`.
     - Фейки `FakeReader`, `FakeStore`, `FakeDirectory` скопировать из `server/test/project-context-service.test.ts:23-117`. Id репо — uuid. `uow.run` и `store.replaceAgent/replaceSkill` записывают вызовы.
     - `inner` — считающий токенизатор (`count: (t) => { counted.push(t); return t.length; }`). `CachingTokenizer` импортируется из `../src/adapters/tokenizer/index.js`.
     - `git`, `github`, `repoIntel`, `jobs` — `Proxy`, который пишет в `forbidden[]` при **вызове** метода и бросает ошибку. `llm` — функция, которая делает то же самое.
     - `clock` — управляемые часы, сдвигаемые между запросами.
     - Тесты, все с префиксом `SPEC-04`:
       - `AC-2, AC-3`: GET и POST на одном клоне. Тела совпадают целиком, кроме `generated_at`. Тело POST проходит `ContextDocumentList.safeParse` из `@devdigest/shared`. `generated_at` POST равен `clock()` в момент POST и отличается от `generated_at` GET.
       - `AC-4, AC-6`: после POST `forbidden` пуст.
       - `AC-5`: после POST нет вызовов `uow.run`, `replaceAgent`, `replaceSkill`. В фейковом клоне те же файлы с тем же текстом. Вложения в `FakeStore` не изменились (сначала заполнить одно вложение агента).
       - `AC-7`: поменять текст `docs/a.md` в фейковом клоне и сделать POST. `tokens` у `docs/a.md` равен длине нового текста, `counted` содержит новый текст.
       - `AC-8`: `directory.clonePath = null` (и отдельно `reader.exists = false`). POST даёт 200, `{ state: 'no_clone', documents: [], truncated: false, total_tokens: 0 }`.
  4. В `server/test/project-context.it.test.ts` в конец блока `d(...)` добавить вложенный `describe('SPEC-04 rescan route', …)` с тестами:
     - `SPEC-04 AC-1, AC-21`: записать во временный клон `docs/rescan-new.md` и сделать POST. В ответе 200 есть документ `{ path: 'docs/rescan-new.md', type: 'docs', status: 'ok' }` с `tokens > 0`. Файл удалить в `finally`.
     - `SPEC-04 AC-3`: тела POST и GET совпадают, кроме `generated_at`.
     - `SPEC-04 AC-5`:
       - через существующий `putContext` прикрепить `A` агенту и скиллу;
       - запомнить `rowCount()`, версии агента и скилла (`GET /agents/:id`, `GET /skills/:id`) и содержимое `A` на диске;
       - сделать POST;
       - всё перечисленное не изменилось.
     - `SPEC-04 AC-8`: POST для `seedRepoId` даёт `no_clone` и пустой список.
     - `SPEC-04 AC-9`: репо из второго workspace (как в тесте на строке 172) и неизвестный uuid. Оба дают 404, `error.code === 'not_found'`, `error.message` — непустая строка.
     - `SPEC-04 AC-10`: `POST /repos/not-a-uuid/context/reindex` даёт 422 и `error.code === 'validation_error'`.
- Satisfies: AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-21 (серверная половина) · Decisions: D3, D4, D5, D8, D9
- Module: server
- Type: backend
- Skills to use: onion-architecture, fastify-best-practices, drizzle-orm-patterns (только чтение строк в `.it`), zod, typescript-expert, security
- Owned paths: `server/src/modules/project-context/routes.ts`, `server/test/project-context-routes.test.ts`, `server/test/project-context-rescan.test.ts` (new), `server/test/project-context.it.test.ts`
- Depends-on: —
- Known gotchas:
  - **429 и `buildApp`.** Под `NODE_ENV=test` `app.ts:117-119` не регистрирует `@fastify/rate-limit`, поэтому через `buildApp` + `inject()` 429 не получить. Нужен голый `Fastify()` с плагином `{ global: false }`, зарегистрированным до routes-плагина (server/INSIGHTS 2026-12-05 "per-route rate limits"). Routes-плагин при регистрации читает только `container.projectContextService`. `getContext` (`server/src/modules/_shared/context.ts:14-23`) дёргает `container.auth.currentUser` и `container.auth.currentWorkspace`.
  - **Сериализатор ответа.** `fastify-type-provider-zod` прогоняет ответ через safeParse по схеме, и невалидный фикстур превращается в 500 (server/INSIGHTS 2026-11-25). Фикстуры должны точно соответствовать `ContextDocumentList`.
  - **id репо — uuid.** `IdParams` требует uuid, а фейки из `project-context-service.test.ts` используют `'repo-1'`. В новом тесте id репо — uuid.
  - **Без `vi.mock` чужих библиотек** (onion conventions). Только фейки своих портов. Прокси «запрещённых» портов записывают вызов функции, а не доступ к свойству (иначе `then` и инспекция дадут ложные срабатывания).
  - **Порядок `.it`-тестов.** Тесты в файле идут по порядку и делят один временный клон. Первый тест проверяет точный список `[C, A, BIG, BIN, B]` (`project-context.it.test.ts:155`). Новые тесты добавляются в конец, а каждый добавленный или изменённый файл удаляется или восстанавливается в `try/finally`.
  - **Не путать маршруты.** Не путать с repo-intel `POST /repos/:id/resync` (`server/src/modules/repo-intel/routes.ts:44`). Комментарий в `server/src/modules/repos/service.ts:76` про `POST /repos/:id/reindex` устарел, и он вне скоупа.
  - **CRLF.** В рабочем дереве все файлы задачи с CRLF (`git ls-files --eol`: `i/lf w/crlf`). Править через Edit, без `sed`/`awk` с якорем на `$` (server/INSIGHTS 2026-12-02).
  - **Комментарии.** Только JSDoc `/** */`, у функций `@param` и `@returns`.
  - **Onion-хук.** PostToolUse запускает onion-проверку. Нарушения исправлять в коде, ничего не добавлять в baseline-файлы.
  - **Пересечение с SPEC-03.** Его план идёт следом и меняет `service.ts` и, возможно, шапку `routes.ts`. Здесь `service.ts` не трогаем, а в `routes.ts` только добавляем маршрут сразу после GET list и строку в JSDoc-шапку.
  - **Тесты в worktree.** В git worktree `pnpm exec vitest` может упасть с `ERR_PNPM_IGNORED_BUILDS`. Тогда `node node_modules/vitest/vitest.mjs run <file>` (server/INSIGHTS 2026-11-29).
- Acceptance:
  - `cd server && pnpm exec vitest run test/project-context-rescan.test.ts test/project-context-routes.test.ts`: зелёный. Доказывает AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8 (rescan.test) и AC-11 (routes.test: литерал 30/min и реальный 429 на 31-м запросе).
  - `cd server && pnpm exec vitest run project-context.it` (нужен Docker): зелёный, включая блок `SPEC-04 rescan route`. Доказывает AC-1, AC-3, AC-5, AC-8, AC-9, AC-10, AC-21 (сервер). Если Docker недоступен, файл помечается skipped, и это указывается в отчёте.
  - `cd server && pnpm exec vitest run --exclude '**/*.it.test.ts'`: весь герметичный набор зелёный.
  - `cd server && pnpm typecheck`: 0 ошибок.
  - Из корня репо `bash .claude/skills/onion-architecture/scripts/check-boundaries.sh`: 0 новых нарушений, baseline-файлы не изменились (`git diff --stat server/.dependency-cruiser-known-violations.json server/.onion-conventions-known.json server/.shared-parity-known.json` пуст).
  - `grep -n "SPEC-04 AC-" server/test/project-context-rescan.test.ts server/test/project-context-routes.test.ts server/test/project-context.it.test.ts` покрывает AC-1..AC-11 и AC-21.
  - `git diff --stat` показывает изменения только в owned paths.

#### T2 — Кнопка Rescan, обновление кеша и live region (клиент)
- Action:
  1. **Хук.** В `client/src/lib/hooks/project-context.ts` добавить в конец файла экспорт `useContextRescan()` с JSDoc:
     ```ts
     export function useContextRescan() {
       const qc = useQueryClient();
       return useMutation({
         mutationFn: (repoId: string) => api.post<ContextDocumentList>(`/repos/${repoId}/context/reindex`),
         onSuccess: async (list, repoId) => {
           await qc.cancelQueries({ queryKey: projectContextKeys.list(repoId) });
           qc.setQueryData(projectContextKeys.list(repoId), list);
           void qc.invalidateQueries({
             predicate: (q) => isRepoContextKey(q.queryKey, repoId) && q.queryKey[1] !== "list",
           });
         },
       });
     }
     ```
     `meta.errorMessage` не задавать: глобальный `MutationCache` показывает toast с `err.message` (AC-24). В шапку файла (строки 1-6) добавить `POST /repos/:id/context/reindex`.
  2. **Сообщения.** В `client/messages/en/context.json` внутри `state` после `resyncTimedOut` добавить:
     ```json
     "rescan": "Rescan",
     "rescanLabel": "Rescan documents of {repo}",
     "rescanDone": "Document list updated · {count, plural, one {# document} other {# documents}}"
     ```
  3. **`ContextStateView.tsx`.**
     - В начале компонента, до любых early return: `const rescan = useContextRescan();` и `const [announcement, setAnnouncement] = React.useState("");`.
     - Обработчик `startRescan(id)`:
       1. если `rescan.isPending`, сразу return;
       2. `setAnnouncement("")`;
       3. `rescan.mutate(id, { onSuccess: (list) => setAnnouncement(t("rescanDone", { count: list.documents.length })) })`.
     - Каждую ветку отрисовки (noRepos, loading, error, no_clone, ok) завершить одним и тем же live region: `<p role="status" aria-live="polite" className="sr-only">{announcement}</p>`. Удобнее всего собрать содержимое ветки в переменную и вернуть `<>{content}{live}</>`.
     - В `ResyncHint` передать `onRescan={() => startRescan(repoId)}` и `isRescanning={rescan.isPending}`.
     - JSDoc компонента дополнить: Rescan и live region.
  4. **`ResyncHint.tsx`.**
     - Пропсы: `{ repoId: string; onRescan: () => void; isRescanning: boolean }`.
     - Перевод: `useTranslations("context")` (ключи `state.*` и существующий `page.repoFallback`).
     - Имя репо: `useActiveRepo().repos.find((r) => r.id === repoId)?.full_name ?? t("page.repoFallback")` (импорт из `@/lib/repo-context`).
     - Между текстом подсказки и кнопкой Resync (D11):
       ```tsx
       <Button kind="secondary" size="sm" icon="FileText" onClick={onRescan} loading={isRescanning}
         disabled={resyncBusy} aria-busy={isRescanning} aria-label={t("state.rescanLabel", { repo })}>
         {t("state.rescan")}
       </Button>
       ```
       Здесь `resyncBusy = isPending || isWaiting` из `useContextResync`.
     - Кнопку Resync во время Rescan **не** выключать. JSDoc обновить.
     - `styles.ts`: менять только при необходимости, например для отступа.
  5. **Тесты.** Название каждого теста начинается с `SPEC-04 AC-n`.
     - `client/src/lib/hooks/project-context.test.ts`, новый `describe("useContextRescan")`:
       - `AC-14, AC-17, AC-18`:
         - засеять `qc` ключами `list(REPO)`, `agent(AGENT, REPO)`, `skill("s1", REPO)`, `document(REPO, "docs/a.md")` и `list(OTHER)`, `agent(AGENT, OTHER)`;
         - вызвать `mutate(REPO)` и ответить на POST;
         - ровно один `POST /repos/REPO/context/reindex` без тела;
         - `getQueryData(list(REPO))` равен телу ответа;
         - GET списка не было;
         - у ключей agent, skill, document репо REPO `getQueryState(...).isInvalidated === true`;
         - ключи OTHER не инвалидированы.
       - `AC-23`: на ответы 500, 404, 429 и на сетевую ошибку (fetch reject) `getQueryData(list(REPO))` остаётся тем же объектом, и инвалидаций нет.
     - `client/src/components/project-context/ContextAttachPanel/ContextAttachPanel.test.tsx` (табы; в нём уже есть `ToastProvider` и `MutationCache` с `notify`):
       - `AC-12, AC-26`: в табе агента и в табе скилла (`renderPanel("skill")`, нужен stub `GET /skills/...`) есть элемент `getByRole("button", { name: "Rescan documents of acme/payments-api" })`, его `tagName === "BUTTON"`, видимый текст "Rescan", а сам он стоит в той же панели, что кнопка "Resync". Если в `repoState.repos` нет этого id, имя кнопки "Rescan documents of this repo".
       - `AC-13`: для `no_clone` `queryByRole("button", { name: /Rescan/ })` возвращает null.
       - `AC-14, AC-15, AC-25`: POST держать на promise-шлюзе. После клика кнопка disabled, `aria-busy="true"`, текст "Rescan". Повторный клик не создаёт второго POST (ровно один вызов `POST /repos/${REPO}/context/reindex`). После ответа 500 кнопка снова enabled.
       - `AC-16`: клик Resync с удерживаемым `POST /repos/${REPO}/resync` → Rescan disabled, Resync в состоянии busy.
       - `AC-17, AC-18, AC-22`:
         - ответ POST содержит изменённый список;
         - строки таба показывают его;
         - `GET /agents/.../context` вызван повторно и на второй раз отдаёт `docs/b.md` со статусом `missing`;
         - строка показывает "missing";
         - если открыт drawer превью, `GET /repos/.../context/document?path=…` вызван повторно;
         - в табе скилла повторно вызван `GET /skills/.../context`.
       - `AC-19`:
         - после успеха в DOM есть текст "Document list updated · 4 documents" внутри элемента с `role="status"` и `aria-live="polite"`;
         - второй Rescan с тем же N: текст сначала очищается, потом появляется снова;
         - ответ `no_clone` даёт "Document list updated · 0 documents", и кнопки Rescan при этом уже нет (AC-13);
         - ответ с одним документом даёт "Document list updated · 1 document" (D7).
       - `AC-23, AC-24, AC-25`: на 404, 429, 500 и сетевую ошибку строки остаются прежними, появляется toast с `error.message` ответа, кнопка снова enabled.
     - `client/src/app/repos/[repoId]/context/_components/ProjectContextView/ProjectContextView.test.tsx` (страница; ключи fetch вида `${method} ${pathname}${search}`):
       - `AC-12`: на странице есть кнопка Rescan рядом с Resync.
       - `AC-13`: при no_clone её нет.
       - `AC-17, AC-21`: ответ POST с новым `docs/new.md` показывает его в списке, а второго `GET /repos/r1/context` нет.
       - `AC-20`: при `NOW` 12:00 и `generated_at` GET 09:00 футер "refreshed 3 hours ago". Ответ POST с `generated_at` 12:00 даёт "refreshed just now".
       - `AC-23`: при ответе 500 список прежний.
- Satisfies: AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-19, AC-20, AC-21 (UI), AC-22, AC-23, AC-24, AC-25, AC-26, AC-27 · Decisions: D1, D2, D6, D7, D8, D9, D11
- Module: client
- Type: ui
- Skills to use: frontend-ui-architecture, next-best-practices, react-best-practices, react-testing-library, typescript-expert, security
- Owned paths:
  - `client/src/lib/hooks/project-context.ts`
  - `client/src/lib/hooks/project-context.test.ts`
  - `client/src/components/project-context/ContextStateView/**` (`ContextStateView.tsx`, `styles.ts`, `_components/ResyncHint/**`)
  - `client/messages/en/context.json`
  - `client/src/components/project-context/ContextAttachPanel/ContextAttachPanel.test.tsx`
  - `client/src/app/repos/[repoId]/context/_components/ProjectContextView/ProjectContextView.test.tsx`
  - `client/src/components/showcase/ProjectContextShowcase.tsx` (только если `src/test/smoke.test.tsx` упал)
- Depends-on: — (сервер не нужен: тесты подменяют `fetch`, контракт `ContextDocumentList` уже есть в client copy)
- Known gotchas:
  - **Rules of hooks.** В `ContextStateView` есть early return (`ContextStateView.tsx:49-87`). `useContextRescan` и `useState` вызывать в самом начале. Колбэк `mutate(…, { onSuccess })` срабатывает, только пока компонент смонтирован. Поэтому мутация живёт в `ContextStateView`: при ответе `no_clone` `ResyncHint` размонтируется, а объявление должно прозвучать (D1).
  - **Несколько `role="status"` в DOM.** Регион toast (`client/src/lib/toast.tsx:90-91`), уведомление truncated (`ContextStateView.tsx:93`), loading. Объявление искать по тексту и проверять атрибуты ближайшего `[role=status]`. Класс `sr-only` (Tailwind, как в `ConventionCard.tsx:64`) в jsdom ничего не скрывает, текст доступен.
  - **Label in name.** Видимый текст "Rescan" должен входить в accessible name, поэтому во время запроса надпись не меняется (D6; client/INSIGHTS 2026-11-27 ConventionCard). `Button` с `loading` сам ставит `disabled` и заменяет иконку на спиннер (`Button.tsx:24,71`). `aria-busy` проходит через `...rest`.
  - **ICU plural.** Счётчики только через ICU plural с числовым `count` (client/INSIGHTS 2026-11-29 "1 files").
  - **Импорты из `@devdigest/shared`.** Только `import type` (client/INSIGHTS 2026-11-22).
  - **Моки `@/lib/repo-context`.** Тесты мокают его (`useActiveRepo: () => repoState`). `repoState.repos` уже содержит `{ id, full_name }`. Для fallback-теста поставить `repos = []` или чужой id.
  - **Удерживаемые ответы.** Для проверок «запрос в полёте» ответ держать на promise-шлюзе (client/INSIGHTS 2026-12-05 TanStack `scope`). Немедленный ответ уберёт busy раньше первой проверки.
  - **Структура ключей.** `isRepoContextKey`: у ключей agent и skill repoId на индексе 3, у list и document на индексе 2 (`project-context.ts:216-219`). Ключ `list` исключается явно. `cancelQueries` перед `setQueryData`, иначе запоздавший GET перезапишет ответ.
  - **Resync не выключать** во время Rescan: по edge case спеки обе операции идут параллельно, и перезагрузка после Resync побеждает.
  - **Фильтр vitest.** Папки `[repoId]` и `[id]` ломают фильтр vitest по пути, фильтровать по имени файла: `pnpm exec vitest run ProjectContextView` (client/INSIGHTS 2026-12-05).
  - **CRLF.** Все файлы задачи в рабочем дереве с CRLF. Править через Edit, после правок проверять `git diff --stat` (client/INSIGHTS 2026-12-05 CRLF).
  - **Комментарии.** Только JSDoc `/** */`, с `@param` и `@returns`.
  - **Пересечение с SPEC-03.** Его план идёт следом:
    - в `context.json` он добавит ключи в `panel`, здесь ключи только в `state`;
    - в файле хуков он может менять `useSaveContext`, а `useContextRescan` добавляется в конец файла, существующие функции не меняются;
    - `ContextAttachPanel.tsx` и `ProjectContextView.tsx` здесь не меняются, меняются только их тесты.
  - **Showcase.** `ProjectContextShowcase` уже монтирует `ContextStateView` в состоянии ok внутри `QueryClientProvider` и `RepoProvider` (`client/src/components/showcase/ProjectContextShowcase.tsx:98-139`). Правка нужна, только если smoke-тест упал.
- Acceptance:
  - `cd client && pnpm exec vitest run project-context.test ContextAttachPanel ProjectContextView`: зелёный. Доказывает AC-12..AC-26 (см. Testing).
  - `cd client && pnpm test`: весь набор зелёный, включая `src/test/smoke.test.tsx` (showcase).
  - `cd client && pnpm typecheck`: 0 ошибок.
  - AC-27:
    - `grep -n '"rescan' client/messages/en/context.json` выводит три ключа `rescan`, `rescanLabel`, `rescanDone`;
    - `grep -rn "Rescan\|Document list updated" client/src/components/project-context --include=*.tsx | grep -v "\.test\."` не находит литералов (строки только из next-intl).
  - `grep -n "SPEC-04 AC-" client/src/lib/hooks/project-context.test.ts client/src/components/project-context/ContextAttachPanel/ContextAttachPanel.test.tsx "client/src/app/repos/[repoId]/context/_components/ProjectContextView/ProjectContextView.test.tsx"` покрывает AC-12..AC-26.
  - `git diff --stat` показывает изменения только в owned paths, `client/src/vendor/shared/**` не тронут.

## Parallel waves (multi-agent only)
- Wave 1: T1 ‖ T2, по одному implementer (sonnet) на задачу. Owned paths не пересекаются: T1 только `server/…`, T2 только `client/…`. Агентов одновременно: 2 (лимит 5).
- После волны в главной сессии через `/run-plan`: `architecture-reviewer` по диффу T1+T2, затем `plan-verifier`, который строит матрицу AC → task → test → commit.
- Закрытие, тоже главная сессия: `test-writer` только для строк "no test" из отчёта plan-verifier (D8), затем `doc-writer` с входом из раздела Documentation (D9), затем `/engineering-insights` для `server/` и `client/`.

## Testing
| AC | Тест (название начинается с `SPEC-04 AC-n`) | Задача |
|---|---|---|
| AC-1 | `server/test/project-context.it.test.ts`: новый файл в клоне виден в ответе POST | T1 |
| AC-2 | `server/test/project-context-rescan.test.ts`: форма `ContextDocumentList`, `generated_at` = clock при POST | T1 |
| AC-3 | rescan.test (фейки) и `.it` (реальная ФС): тело POST = тело GET без учёта `generated_at` | T1 |
| AC-4 | rescan.test: прокси git/github/repoIntel/jobs без вызовов | T1 |
| AC-5 | rescan.test (нет записей в store/uow, клон не изменился) и `.it` (строки, версии, файл на диске) | T1 |
| AC-6 | rescan.test: заглушка `llm` не вызвана | T1 |
| AC-7 | rescan.test: `CachingTokenizer` и изменённый текст дают новый `tokens` | T1 |
| AC-8 | rescan.test (`clonePath` null или клона нет) и `.it` (seed-репо) | T1 |
| AC-9 | `.it`: чужой workspace и неизвестный uuid → 404, `not_found` | T1 |
| AC-10 | `.it`: `not-a-uuid` → 422 `validation_error` | T1 |
| AC-11 | `server/test/project-context-routes.test.ts`: литерал 30/min и реальный 429 на 31-м запросе | T1 |
| AC-12 | `ContextAttachPanel.test.tsx` (агент и скилл) и `ProjectContextView.test.tsx` | T2 |
| AC-13 | те же два файла: при `no_clone` кнопки нет | T2 |
| AC-14 | хук: один POST; панель: двойной клик даёт один POST | T2 |
| AC-15 | панель: disabled и `aria-busy` в полёте | T2 |
| AC-16 | панель: удерживаемый Resync → Rescan disabled | T2 |
| AC-17 | хук: `setQueryData`; страница и панель: список из ответа без GET | T2 |
| AC-18 | хук: инвалидация agent/skill/document только этого репо; панель: повторные GET вложений и превью | T2 |
| AC-19 | панель: текст в polite live region, повтор, N=0 при no_clone, N=1 | T2 |
| AC-20 | страница: "refreshed 3 hours ago" → "refreshed just now" | T2 |
| AC-21 | сервер: `.it` (T1); UI: страница показывает новый документ (T2) | T1, T2 |
| AC-22 | панель: после Rescan вложение показано как "missing" | T2 |
| AC-23 | хук (кеш не тронут) и панель/страница (строки прежние) при 404/429/5xx/сети | T2 |
| AC-24 | панель: toast с сообщением ошибки | T2 |
| AC-25 | панель: после ошибки кнопка enabled | T2 |
| AC-26 | панель: `getByRole("button", { name: "Rescan documents of acme/payments-api" })`, fallback "this repo" | T2 |
| AC-27 | grep по `context.json` и отсутствие литералов в `.tsx` (Acceptance T2), тесты рендерят через `NextIntlClientProvider` с реальными messages | T2 |

Нефункциональные требования:
- p95 ≤ 2 s на 5 000 файлов: отдельного теста нет. Маршрут вызывает тот же `listDocuments`, что и GET, для которого эта цель уже задана в SPEC-01.
- Ручная проверка в браузере (по желанию, главная сессия или пользователь после approval): `pnpm dev`, затем на странице `/repos/<id>/context` и в табах Context агента и скилла нажать Rescan, добавить и удалить `.md` в клоне, проверить объявление screen reader и toast при остановленном API.

## Documentation (doc-writer input, not an implementer task; D9)
- `server/README.md:73`: в строку project-context карты API добавить `POST /repos/:id/context/reindex (30/min)`.
- `client/README.md:33,41`: в API surface страницы Project Context добавить маршрут rescan.
- `docs/design/README.md:67,74,92`: статус реализации `agent-context`, `skill-context`, `context`: "Re-index" из дизайна реализован как "Rescan" рядом с Resync.

## Risks
- **Пересечение с SPEC-03** (`docs/plans/grouped-project-context.md`, выполняется после этого плана). Общие файлы:
  - `server/src/modules/project-context/routes.ts`;
  - `client/src/lib/hooks/project-context.ts`;
  - `client/messages/en/context.json`;
  - тесты `ContextAttachPanel`, `ProjectContextView`;
  - `server/README.md`, `client/README.md`.

  После SPEC-04 строки в этих файлах сдвинутся. Правки SPEC-04 только добавляют код, поэтому реализаторам SPEC-03 нужно ориентироваться на текущее содержимое файлов, а не на номера строк из их плана.
- **429 приходит с `code: internal_error`.** Это fallback обработчика ошибок (`server/src/app.ts:181-185`). Toast покажет текст плагина "Rate limit exceeded, retry in 1 minute". Вне скоупа.
- **Потеря фокуса.** Когда ответ `no_clone`, кнопка Rescan с фокусом размонтируется, и фокус уходит на `body`. Спека этого не покрывает, вне скоупа.
- **Мелькание при оптимистичной записи.** Инвалидация ключа агента или скилла во время ещё не завершённой записи может на миг показать серверное состояние до `onSuccess` записи.
- **Ошибка перезагрузки скрывает панель.** Если перезагрузка вложений после Rescan упала (5xx), панель уходит в общий ErrorState с Retry (`ContextAttachPanel.tsx:40-49`), и кнопки Rescan не видно до Retry. Это существующее поведение SPEC-01, и спека его принимает.
- **Чужие изменения в рабочем дереве.** Изменены `.claude/settings.json` и `e2e/package-lock.json`, не отслеживаются `.vscode/`, `client/pnpm-workspace.yaml`, `server/pnpm-workspace.yaml`. Реализаторы их не трогают и не стейджат. Лок-файлы в списке do-not-touch.
- **Устаревший комментарий** в `server/src/modules/repos/service.ts:76` (`POST /repos/:id/reindex` не существует). Вне скоупа.

## Success criteria
- Все AC-1..AC-27 доказаны тестами с префиксом `SPEC-04 AC-n` или проверками из Acceptance, и в матрице plan-verifier нет строк MISSING.
- Server: герметичный набор, `.it` (при Docker) и typecheck зелёные; onion-проверка без новых нарушений; baseline-файлы не изменились.
- Client: `pnpm test` (с smoke) и `pnpm typecheck` зелёные.
- Контракты `@devdigest/shared` (обе копии), схема БД, миграции, MCP, e2e и reviewer-core не изменены.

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
