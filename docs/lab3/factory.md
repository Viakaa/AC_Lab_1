# Фабрика задач

- Дата: 2026-11-29 · репозиторій: https://github.com/Viakaa/AC_Lab_1
- Шлях агента: **Gemini CLI**, версія `0.71.1`, модель `gemini-3.1-flash-lite` у прапорці `-m` (відповідає `gemini-3.5-flash-lite` — так записано в `stats` кожного прогону)
- Чому саме цей: ключа OpenAI в мене немає; підписка Claude Pro є, але вона для помічника (Claude Code), а не для харнеса; ключ Google AI Studio безкоштовний. Альтернатива `opencode + Ollama` теж безкоштовна, але `qwen2.5-coder:7b` на процесорі ноутбука генерує ~9 токенів/с (виміряно в Лаб. 2, `docs/lab2/budget.md`), а харнес ганяє агента десятки разів.
- Чому `flash-lite`, а не `gemini-3.5-flash`: перший прогін на `gemini-3.5-flash` отримав `503 This model is currently experiencing high demand` на всіх спробах і зупинився таймаутом (прогін `t-08-1795968884086`).
- Режим дозволів: `--approval-mode default` + явний перелік у `harness/policy.toml` (`--policy`). Пояснення нижче, розділ 2.
- Ізоляція: окремий `git worktree` на кожну задачу, команда з `scripts/harness/run-queue.ts`:
  `git worktree add -b harness/<id>-<мітка> ..\harness-runs\<id>-<мітка> main`

## 1. Форма задачі

| поле | тип | що означає |
|---|---|---|
| `id` | рядок | `t-01`…`t-08`; імʼя теки прогону, гілки й рядка журналу, не змінюється |
| `input` | рядок | завдання агентові дослівно, англійською (у Лаб. 1 українська дала в 1,88 раза більше токенів, `docs/lab1/cost.md`) |
| `acceptance` | масив команд | мають завершитися кодом 0 у дереві прогону після роботи агента |
| `budget` | обʼєкт | `max_turns` → `model.maxSessionTurns`; `timeout_s` → таймаут процесу; `max_usd` — межа для ОЦІНКИ, прапорця грошей у Gemini CLI немає |
| `files` | масив | файли, яких задача має торкатися |

Черга: `docs/lab3/tasks.jsonl`, задач **8**: 3 «допиши тест» (t-01, t-02, t-06), 4 «зміни код» (t-03, t-04, t-05, t-07), 1 нерелевантна (t-08, правильна поведінка — нічого не змінити).

Чому acceptance справді щось перевіряє: на `main` усі перевірки червоні.
- t-01, t-02, t-06: тестового файлу ще немає → `vitest` падає з «No test files found».
- t-03, t-04, t-05, t-07: готові перевірки в `harness/checks/*.check.ts` (окремий конфіг `vitest.harness.config.ts`; на `main` 4 файли червоні, 7 з 9 тестів падають — перевірено 2026-11-29). Ця тека не входить ні в `npm test`, ні в `tsconfig.json`, тому `main` лишається зеленим.
- t-08: `git diff --cached --quiet` — код 0 лише на порожньому diff.

**Обмеження acceptance:** для t-08 він зелений і тоді, коли агент узагалі не працював (перший прогін — таймаут, а acceptance `pass`). Тому задача виконана лише тоді, коли `exit_status` = `ok` **і** `acceptance_passed` = `true`.

## 2. Виклик агента

Агента запускає `scripts/harness/run-task.ts` без оболонки: `node <npm root -g>/@google/gemini-cli/bundle/gemini.js`. З `shell: true` Node на Windows не бере аргументи в лапки, і вхід задачі розсипався б на пробілах.

```
node …/@google/gemini-cli/bundle/gemini.js -m gemini-3.1-flash-lite -p "<input задачі>" -o json --approval-mode default --policy C:\Users\viket\AC_Lab_1\harness\policy.toml
```

Прапорці — з `gemini --help` версії 0.71.1, дослівно в `docs/lab3/gemini-help-0.71.1.txt`.

**Чому це не обхід дозволів.** Аналог `dontAsk` з Claude Code:
- `--approval-mode default`: документація policy engine — рішення `ask_user` «in non-interactive mode … is treated as deny». У режимі `-p` усе, на що CLI спитав би дозволу, відхиляється.
- `harness/policy.toml` дозволяє лише: читання (`read_file`, `read_many_files`, `glob`, `grep_search`, `list_directory`), запис (`write_file`, `replace`) і `run_shell_command` з префіксами `npm test`, `npm run typecheck`, `npm run lint`, `npx vitest run`, `git diff`, `git status`.
- Явно заборонені: `google_web_search`, `web_fetch`, а також запис у `.env`, `.gemini/` і `harness/checks/`.
- Policy передається абсолютним шляхом з основної теки, а не з дерева прогону: policy-файли в теці проєкту в 0.71.1 не працюють («Workspace tier… currently non-functional»), і агент не може змінити файл, якого не бачить.
- Не використовуються: `-y`, `--yolo`, `--approval-mode yolo`. Тест `tests/harness/run-task.test.ts` перевіряє це в аргументах.
- Доказ, що звуження працює: у прогоні `t-07-1795969852452` в `agent.log` стоїть `Error executing tool run_shell_command: Tool execution denied by policy.` Яку саме команду агент пробував, Gemini CLI не пише.

**Довіра до теки.** Без неї Gemini CLI у режимі `-p` не запускається («Gemini CLI is not running in a trusted directory»). Виконавець задає `GEMINI_CLI_TRUST_WORKSPACE=true` лише процесу агента. Довіра означає «читати налаштування теки» (нам потрібен `.gemini/settings.json` з лімітом ходів), а не дозволи на інструменти.

**Середовище агента.** Агент отримує лише `PATH`, системні змінні Windows, теки користувача й `GEMINI_API_KEY`. Решту ключів із `.env.local` (OpenRouter, Langfuse) він не бачить — `agentEnv()` у `run-task.ts`, перевіряється тестом.

**Ліміт ходів.** Перед запуском виконавець пише в дерево прогону `.gemini/settings.json`: `{"model":{"maxSessionTurns": <max_turns>}}`. Тека `.gemini/` у `.gitignore`, тому в `patch.diff` не потрапляє.

## 3. Де лежать артефакти

`runs/<id>-<мітка часу>/` — `patch.diff`, `output.txt` (stdout агента), `agent.log` (stderr агента), `run.json`. Сира `runs/` у `.gitignore` (`/runs/`).

Що йде в репозиторій: `docs/lab3/runs/` — **усі** прогони кроку 00, бо кожен показує інший результат:

| прогін | модель | exit_status | acceptance | час | що показує |
|---|---|---|---|---|---|
| `t-08-1795968884086` | `gemini-3.5-flash` | `timeout` | pass | 300,4 с | 503 на всіх спробах, зупинив таймаут процесу |
| `t-08-1795969354847` | `gemini-3.5-flash-lite` | `ok` | pass | 5,3 с | нерелевантна задача: вірш у відповіді, diff порожній |
| `t-05-1795969389418` | — | `agent_failed`* | pass | 42,5 с | `median` написано правильно, далі вичерпано 10 ходів |
| `t-07-1795969852452` | — | `turn_limit` | pass | 31,8 с | `blockingReasons` написано правильно, одна відмова policy, вичерпано 10 ходів |

\* Перші три прогони записала перша версія виконавця (коміт `8c7c6fb`). Вона ще не розпізнавала ліміт ходів (t-05 позначено `agent_failed`), а `artifact_dir` у `run.json` вказує на сиру теку `runs/…`, а не на копію. Ці журнали я **не правила**. Виправлення — коміт `f201b1e`; прогін t-07 записано вже ним.

Зміни агента лишаються на його гілці `harness/<id>-<мітка>` (коміт `harness: <id>`), а не в `main`.

## 4. Журнал прогону

| поле | звідки значення |
|---|---|
| `task_id` | з черги |
| `agent_path` | `gemini-cli <модель з -m>` |
| `model` | ключ у `stats.models` виводу Gemini CLI — модель, що СПРАВДІ відповідала |
| `artifact_dir` | шлях цієї ж теки — звʼязок журналу з артефактом |
| `started_at` / `ended_at` / `duration_s` | виконавець |
| `exit_code` | код виходу процесу агента |
| `exit_status` | `timeout` — процес убив таймаут; `ok` — код 0; `turn_limit` — код 53 або рядок `FatalTurnLimitedError` у stderr; `agent_failed` — решта |
| `session_id` | поле `session_id` з JSON у stdout; на помилці stdout порожній, тоді — з JSON помилки в stderr |
| `input_tokens` | сума `stats.models.<модель>.tokens.prompt` |
| `output_tokens` | `tokens.candidates` + `tokens.thoughts` (міркування оплачуються як вихід) |
| `cost_usd_estimate` | **ОЦІНКА** за цінами `src/models.ts` (`priceUsd` з `src/cost.ts`); фактично $0 на безкоштовному рівні; `null`, якщо моделі немає в каталозі |
| `trace_id` | `null` до кроку 06 |
| `gates` | заповнюється на кроці 01 |

Дослівний рядок, за яким розпізнається вичерпаний ліміт ходів (stderr, прогін t-05):
```
"type": "FatalTurnLimitedError",
"message": "Reached max session turns for this session. Increase the number of turns by specifying maxSessionTurns in settings.json.",
"code": 53
```
На такій помилці Gemini CLI токенів не віддає — у журналі вони `null`, а не вигадане число.

## 5. Як перезапустити одну задачу

```
$env:HARNESS_MODEL = "gemini-3.1-flash-lite"
npx tsx --env-file=.env.local scripts/harness/run-queue.ts docs/lab3/tasks.jsonl --id t-05
```

Кожен запуск створює нову теку `<id>-<мітка>` і нову гілку, тож попередній прогін не перезаписується. Ключ береться з `.env.local` через `--env-file`. `--push` відправляє гілку в `origin`; за замовчуванням вимкнено, бо push у мене — лише за рішенням людини (`AGENTS.md`).

Після прогону `git status` в основній теці показує лише нову теку в `docs/lab3/runs/` — перевірено на всіх чотирьох прогонах.

## 6. Що перевірено без мережі

`tests/harness/run-task.test.ts`, 14 тестів, підставний агент, без ключів:
- журнал (4 файли) пишеться, коли агент упорався, упав із кодом 41, кинув виняток, нічого не зробив, вичерпав ліміт ходів, був зупинений таймаутом;
- новий файл потрапляє в `patch.diff` (`git add -A` перед `git diff --cached`);
- `turn_limit` розпізнається на дослівному stderr із прогону t-05;
- `readMeta` рахує токени й оцінку на справжній формі JSON (`smoke2.json`); модель поза каталогом дає `null`;
- аргументи містять `--approval-mode default` і `--policy`, не містять `yolo`; вхід задачі йде одним аргументом;
- агент отримує `GEMINI_API_KEY`, але не `OPENROUTER_API_KEY` і не `LANGFUSE_SECRET_KEY`.

## 7. Чим мій виконавець відрізняється від каркаса курсу

| каркас | у мене | чому |
|---|---|---|
| `spawn('gemini', …, { shell: true })` | `node gemini.js` без оболонки | інакше вхід задачі розпадається на пробілах |
| увесь `process.env` | лише потрібні змінні | інакше агент бачить усі ключі з `.env.local` |
| гілка `harness/<id>` | `harness/<id>-<мітка>` | повторний прогін тієї самої задачі не падає на наявній гілці |
| — | посилання (junction) на `node_modules` основної теки, знімається ДО `git worktree remove --force` | у новому дереві немає `node_modules`, а `--force` міг би пройти крізь посилання |
| `git push` завжди | лише з `--push` | правило `AGENTS.md` |
| модель — роль із `src/models.ts` (`AGENTS.md`) | змінна `HARNESS_MODEL` | id моделей Gemini CLI (`gemini --list-models`) не збігаються з каталогом `src/models.ts`; відступ від домовленості свідомий |
| 3 стани `exit_status` | + `turn_limit`, + поля `exit_code`, `model` | розрізнити вичерпаний ліміт і справжнє падіння |