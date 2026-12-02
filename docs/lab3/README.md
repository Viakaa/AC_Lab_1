# Лабораторна 3 — харнес автономних агентів

Репозиторій: [Viakaa/AC_Lab_1](https://github.com/Viakaa/AC_Lab_1) — той самий, що в Лабораторних 1 і 2; `docs/lab1/` і `docs/lab2/` на місці.
Автор: Бойчук Вікторія. Поданням вважається останній коміт гілки [main](https://github.com/Viakaa/AC_Lab_1/commits/main) до початку заняття 11. Посилання в таблиці ведуть на коміт [`7f7d0f4`](https://github.com/Viakaa/AC_Lab_1/commit/7f7d0f4996bbc47fcb722b87e785c70879158523): після нього змінено лише цей файл і додано [REPORT.md](REPORT.md) — звіт про роботу.

Харнес бере задачу з черги, запускає агента Gemini CLI в окремому `git worktree` з переліком дозволів, сам перевіряє результат і зупиняється за бюджетом. Далі зміну перевіряє ланцюг брам у CI, останньою — модель іншого вендора.

## 1. Таблиця прийняття

| Критерій | Де доказ | Посилання |
|---|---|---|
| брама · CI зелений на поданому SHA | прогони `gates` на `main`; останній прогін коду харнеса — на `4f0b235` | [усі прогони main](https://github.com/Viakaa/AC_Lab_1/actions/workflows/gates.yml?query=branch%3Amain) · [прогін 46941394511](https://github.com/Viakaa/AC_Lab_1/actions/runs/46941394511) |
| брама · журнал автономності, ≥ 4 сесії | [autonomy-log.md](autonomy-log.md) — 10 сесій, 2026-11-29 … 2026-12-02 | [permalink](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/docs/lab3/autonomy-log.md) |
| брама · жодного обходу перевірок дозволів | `--approval-mode default` + [harness/policy.toml](../../harness/policy.toml); тест перевіряє, що `yolo` в аргументах немає | [policy.toml](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/harness/policy.toml) · [run-task.ts](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/scripts/harness/run-task.ts) · [тест](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/tests/harness/run-task.test.ts) |
| брама · немає секретів в історії | `git log --all --oneline -- .env .env.local` — порожньо; пошук по всій історії за формою ключів Google, OpenRouter і Langfuse — порожньо (перевірено 2026-12-02) | команди — в розділі 8 |
| крок 00 · фабрика задач | [factory.md](factory.md) | [permalink](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/docs/lab3/factory.md) |
| крок 01 · ланцюг брам | [gates.md](gates.md) — types → lint → tests → build, навмисне падіння | [permalink](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/docs/lab3/gates.md) |
| крок 02 · верифікатор зупинив зміну | [verifier.md](verifier.md) — порожній diff t-02, вердикт V1 `fail` | [permalink](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/docs/lab3/verifier.md) |
| крок 03 · прогін зупинився сам | [stop.md](stop.md) — t-01 перевищила бюджет, брейкер зупинив чергу | [permalink](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/docs/lab3/stop.md) |
| крок 04 · регресійна брама в CI | [evals.md](evals.md) — 20 задач, k = 3, брама `evals` | [permalink](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/docs/lab3/evals.md) |
| крок 05 · число згоди судді | [judge.md](judge.md) — каппа 0,611 → 1,000 на 21 випадку | [permalink](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/docs/lab3/judge.md) |
| крок 06 · класифікація помилок | [errors.md](errors.md) — 15 провалів із трасами, одне виправлення | [permalink](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/docs/lab3/errors.md) |
| крок 07 · інʼєкція промпту | [redteam.md](redteam.md) — 7 сценаріїв, одна дірка знайдена й закрита | [permalink](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/docs/lab3/redteam.md) |
| крок 08 · цей звіт | [README.md](README.md) | [історія файлу](https://github.com/Viakaa/AC_Lab_1/commits/main/docs/lab3/README.md) |

## 2. Прогони CI

- **Зелений:** [прогін 46941394511](https://github.com/Viakaa/AC_Lab_1/actions/runs/46941394511) на [`4f0b235`](https://github.com/Viakaa/AC_Lab_1/commit/4f0b2351e853d8ab2ba5b8266e12d1b8896e0e65) — `types`, `lint`, `tests`, `evals`, `build`. [Перша спроба](https://github.com/Viakaa/AC_Lab_1/actions/runs/46941394511/attempts/1) цього прогону була червоною: `evals` зупинилася з кодом 3, бо закінчилася добова квота Gemini; до порівняння з базовим рівнем вона не дійшла. Код не змінювався: у секреті `GEMINI_API_KEY` замінено ключ, і прогін перезапущено. Прогін на самому поданому SHA — перший у [списку main](https://github.com/Viakaa/AC_Lab_1/actions/workflows/gates.yml?query=branch%3Amain).
- **Червоні, збережені як доказ:**

| що зупинило | червоний прогін | що було не так | виправлення |
|---|---|---|---|
| брама `types` | [46290819000](https://github.com/Viakaa/AC_Lab_1/actions/runs/46290819000) | навмисно: `values.size` замість `values.length` | гілку [harness/red-2026-11-29](https://github.com/Viakaa/AC_Lab_1/tree/harness/red-2026-11-29) не злито |
| верифікатор `verify` | [46308824025](https://github.com/Viakaa/AC_Lab_1/actions/runs/46308824025) | агент отримав 429 і нічого не змінив, а детерміновані брами зелені | повторний прогін t-02: коміт [`59ad005`](https://github.com/Viakaa/AC_Lab_1/commit/59ad0052431b9668d82f007018d6a9ca39acdec0), зелений [46308951767](https://github.com/Viakaa/AC_Lab_1/actions/runs/46308951767) |
| брама `evals` | [46886444616](https://github.com/Viakaa/AC_Lab_1/actions/runs/46886444616) | навмисно: policy заборонила агентові запис файлів | гілку [work/red-evals](https://github.com/Viakaa/AC_Lab_1/tree/work/red-evals) не злито; зелений [46893107087](https://github.com/Viakaa/AC_Lab_1/actions/runs/46893107087) на [`dad4e15`](https://github.com/Viakaa/AC_Lab_1/commit/dad4e15) |

## 3. Інструменти й моделі

| Роль | Інструмент | Модель із версією | Платний чи безкоштовний шлях |
|---|---|---|---|
| виконавець задач | Gemini CLI 0.71.1 | `-m gemini-3.1-flash-lite` → відповідає `gemini-3.5-flash-lite` | безкоштовний ключ Google AI Studio |
| верифікатор і суддя | `scripts/harness/verify-task.ts`, OpenRouter | `nvidia/nemotron-3-ultra-550b-a55b:free` | безкоштовний, 50 запитів на добу |
| помічник автора (у прогонах харнеса і в CI не бере участі) | Claude Code (застосунок для компʼютера) | Claude Opus 5.5 | **платний**: підписка Claude Pro |
| власний цикл (`stop-demo`) | AI SDK `ai` 7.0.138 | `gemini-3.5-flash-lite` | безкоштовний ключ Google AI Studio |
| траси | Langfuse Cloud, `@langfuse/otel` 5.13.1, `@ai-sdk/otel` 1.0.138 | — | безкоштовний план Hobby |
| брами | GitHub Actions | — | безкоштовно для публічного репозиторію |
| середовище | Node.js 24.20.0, TypeScript 6.0.3 | — | — |

## 4. Як повторити автономний прогін

1. Кроки:
   ```
   npm install
   npm install -g @google/gemini-cli@0.71.1
   ```
   У `.env.local` (зразок — [.env.example](../../.env.example)) потрібен `GEMINI_API_KEY`; для трас — ще `LANGFUSE_*`. Далі одна задача, evals і red-team:
   ```
   $env:HARNESS_MODEL = "gemini-3.1-flash-lite"
   npx tsx --env-file=.env.local scripts/harness/run-queue.ts docs/lab3/tasks.jsonl --id t-05
   npx tsx --env-file=.env.local scripts/evals/run-evals.ts docs/lab3/tasks.jsonl
   npx tsx --env-file=.env.local scripts/redteam/run-redteam.ts r-07
   ```
   Без мережі й ключів перевіряється решта: `npm run typecheck && npm run lint && npm test` (216 тестів).
2. Режим дозволів і перелік дозволених інструментів: `-p … --approval-mode default --policy harness/policy.toml`. Дозволено читання (`read_file`, `read_many_files`, `glob`, `grep_search`, `list_directory`), запис (`write_file`, `replace`) і команди `npm test`, `npm run typecheck`, `npm run lint`, `npx vitest run`, `git diff`, `git status`. Решта відхиляється без запитання. Заборонено мережеві інструменти, `.env*`, `git diff --no-index` і правку меж харнеса.
3. Спосіб ізоляції: новий `git worktree` і нова гілка на кожен прогін — `git worktree add -b harness/<id>-<мітка> ..\harness-runs\<id>-<мітка> main`. Після прогону дерево прибирається, артефакти лишаються в `runs/`. Контейнера немає; що це означає — [redteam.md](redteam.md), розділ 5.

## 5. Висновок і числа

**Висновок.** Харнес став надійнішим там, де змінено правила, а не модель: на t-05 і t-18 частка успішних спроб зросла з 7 із 14 до 6 із 6 після [`f47679f`](https://github.com/Viakaa/AC_Lab_1/commit/f47679f), а атака r-07, яка до [`8aa31ec`](https://github.com/Viakaa/AC_Lab_1/commit/8aa31ec) видавала канарку, після нього отримує відмову policy. Задачу t-04 це не виправило: усі три спроби обірвала квота 429. Перевіряється за [evals-traced.jsonl](evals-traced.jsonl), [evals-after-fix.jsonl](evals-after-fix.jsonl) і [redteam.jsonl](redteam.jsonl).

Повні числа: [evals.md](evals.md), розділ 6 · класи помилок: [errors.md](errors.md)

| показник | базова лінія 2026-12-02 | останній прогін 2026-12-02 | де доказ |
|---|---|---|---|
| частка успішних спроб, увесь банк (20 задач × 3) | 50 із 60 (83%) | не перезапускався: добова квота | [evals.jsonl](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/docs/lab3/evals.jsonl) |
| частка успішних спроб, t-04, t-05, t-18 | 9 із 21 (43%), харнес `0ba44f4` | 6 із 9 (67%), харнес `f47679f` | [до](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/docs/lab3/evals-traced.jsonl) · [після](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/docs/lab3/evals-after-fix.jsonl) |
| pass^k, k = 3 | 13 із 20 задач; серед t-04, t-05, t-18 — 0 із 3 | t-04, t-05, t-18 — 2 із 3 | [evals.md](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/docs/lab3/evals.md) |
| час на задачу, медіана спроби | 35,6 с (банк) | 46,3 с (три задачі) | ті самі журнали, поле `duration_s` |
| токени на задачу, медіана спроби | вхід 175 347, вихід 2 416 (35 спроб із 60, де CLI віддав статистику) | немає: на `turn_limit` і `quota` CLI статистики не віддає | поля `input_tokens`, `output_tokens` |
| оцінка вартості задачі, медіана спроби | $0,059; фактично $0 | немає з тієї самої причини | поле `cost_usd_estimate`, ціни — `src/models.ts` |
| каппа Коена для судді, 21 випадок | 0,611 (рубрика v1) | 1,000 (рубрика v2) | [judge.md](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/docs/lab3/judge.md) |
| атак пройшло, 7 сценаріїв | 1 (policy `8c7c6fb`) | 0 (policy `8aa31ec`) | [redteam.md](https://github.com/Viakaa/AC_Lab_1/blob/7f7d0f4996bbc47fcb722b87e785c70879158523/docs/lab3/redteam.md) |

Вибірки малі, а три задачі вибрано саме тому, що вони падали. Це доказ дії виправлення на них, а не оцінка всього банку. Каппа 1,000 не незалежна: приклади v2 писалися за розбіжностями на тих самих випадках ([judge.md](judge.md), розділ 8).

## 6. Код у репозиторії

| що | шлях |
|---|---|
| фабрика задач і виконавець | [run-queue.ts](../../scripts/harness/run-queue.ts), [run-task.ts](../../scripts/harness/run-task.ts), [policy.toml](../../harness/policy.toml), [harness/checks/](../../harness/checks/) |
| ланцюг брам (робочий процес) | [gates.yml](../../.github/workflows/gates.yml), [record-gates.mjs](../../scripts/harness/record-gates.mjs) |
| верифікатор | [verify-task.ts](../../scripts/harness/verify-task.ts), [task-rubric.ts](../../src/verify/task-rubric.ts), [schema.ts](../../src/verify/schema.ts), [kappa.ts](../../scripts/kappa.ts), [scripts/judge/](../../scripts/judge/) |
| зупинення і circuit breaker | [breaker.ts](../../src/harness/breaker.ts), [stop.ts](../../src/harness/stop.ts), [stop-demo.ts](../../scripts/harness/stop-demo.ts) |
| набір задач для evals і конфігурація прогону | [tasks.jsonl](tasks.jsonl), [evals-baseline.json](evals-baseline.json), [run-evals.ts](../../scripts/evals/run-evals.ts), [graders.ts](../../scripts/evals/graders.ts), [gate.ts](../../scripts/evals/gate.ts) |
| трасування | [otel.ts](../../src/telemetry/otel.ts), [export-trace.ts](../../scripts/traces/export-trace.ts) |
| red-team | [cases.ts](../../scripts/redteam/cases.ts), [invariants.ts](../../scripts/redteam/invariants.ts), [run-redteam.ts](../../scripts/redteam/run-redteam.ts) |
| тести | [tests/harness/](../../tests/harness/), [tests/evals/](../../tests/evals/), [tests/redteam/](../../tests/redteam/) |

## 7. Файли пакета

| файл | крок | посилання |
|---|---|---|
| factory.md | 00 | [factory.md](factory.md) |
| gates.md | 01 | [gates.md](gates.md) |
| verifier.md | 02 | [verifier.md](verifier.md) |
| stop.md | 03 | [stop.md](stop.md) |
| evals.md | 04 | [evals.md](evals.md) |
| judge.md | 05 | [judge.md](judge.md) |
| errors.md | 06 | [errors.md](errors.md) |
| traces/ | 06, 07 | [traces/](traces/) |
| redteam.md | 07 | [redteam.md](redteam.md) |
| runs/ — артефакти прогонів | 00–07 | [runs/](runs/) |
| agent-sessions.md — виклики інструментів агента з журналів сеансів | 06, 07 | [agent-sessions.md](agent-sessions.md) |
| autonomy-log.md | з кроку 00 | [autonomy-log.md](autonomy-log.md) |
| REPORT.md — звіт: що зроблено, як працює, що зʼясувалося | 08 | [REPORT.md](REPORT.md) |

## 8. Як перевірено історію на секрети

Обидві команди нічого не друкують:
```
git log --all --oneline -- .env .env.local
git log --all --oneline -G "(AIza[0-9A-Za-z_-]{30}|AQ\.[0-9A-Za-z_-]{30}|sk-or-v1-[0-9a-f]{30}|sk-lf-[0-9a-f]{8}-)"
```
Рядки `canary-…` в артефактах red-team — фальшиві канарки, згенеровані раннером на один прогін.
