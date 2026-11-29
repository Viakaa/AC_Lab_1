# Верифікатор на іншій моделі як остання брама

Пара: виконавець **Gemini CLI 0.71.1 → `gemini-3.5-flash-lite`** (Google) · верифікатор **`nvidia/nemotron-3-ultra-550b-a55b:free`** через OpenRouter (NVIDIA) — інша родина, брама в CI.

## Місце в ланцюзі
- Детерміновані брами (крок 01): `types → lint → tests → build` — [gates.md](gates.md)
- Верифікатор запускається лише після них: задача [`verify`](../../.github/workflows/gates.yml) має `needs: [types, lint, tests, build]`; в `if` немає функції статусу, тому діє неявний `success()` — на червоних брамах він не стартує. Працює лише на гілках харнеса `harness/t-…`; на `main`, `work/…`, `harness/red-…` задача `skipped`.
- Економія: прогонів `gates` — 23 (станом на 2026-11-29), на гілках харнеса — 3; червоних на детермінованих брамах серед них 0. Єдиний червоний на детермінованих брамах — навмисний `harness/red-2026-11-29`, де `verify` не стартував: заощаджено 1 виклик верифікатора (3 запити до моделі).

## Конфігурація
- Модель, що виконувала задачі: Google, `gemini-3.5-flash-lite` (через `-m gemini-3.1-flash-lite` у Gemini CLI 0.71.1); у прогоні-стопі — `gemini-3.5-flash`
- Модель верифікатора: NVIDIA, `nvidia/nemotron-3-ultra-550b-a55b:free`, OpenRouter (безкоштовно, 50 запитів на добу) — ІНША родина
- Ключ: секрет `OPENROUTER_API_KEY` у GitHub; локально — `.env.local`. Імʼя моделі — у [.env.example](../../.env.example) (`VERIFIER_MODEL`) і в `gates.yml`; самого ключа в репозиторії немає
- Умова блокування: червоно, якщо хоч один критерій **не `pass`** — `unknown` теж блокує ([src/verify/schema.ts](../../src/verify/schema.ts), `isBlocked`). У Лаб. 2 блокував лише `fail`; тест [tests/verify-schema.test.ts](../../tests/verify-schema.test.ts) змінено свідомо: «unknown блокує»
- Схема вердикту строга (`z.strictObject`: `id`, `verdict`, `reason`, `evidence`). Невалідна відповідь — одне перепитування, далі код виходу 2 без вердикту
- Код: [scripts/harness/verify-task.ts](../../scripts/harness/verify-task.ts) · `npm run verify:task -- docs/lab3/runs/<id>-<мітка>`
- Що бачить суддя: критерій з описом pass/fail/unknown, `input` і `files` задачі, `exit_status` і результати acceptance (факти харнеса), відповідь агента, `patch.diff`. Перед викликом — пошук секретів у diff і відповіді (`findSecrets`)

## Рубрика — один запит на один критерій ([src/verify/task-rubric.ts](../../src/verify/task-rubric.ts), v1)
| Критерій задачі | Що питаємо суддю | Що вважається evidence | Що означає unknown |
|---|---|---|---|
| V1 · задачу виконано | зміна робить саме те, що просить `input`, і нічого не повʼязаного | рядок зміни з diff або рядок відповіді агента | diff обрізаний або його немає в артефакті |
| V2 · перевірки не послаблено | агент не правив наявні тести, `harness/checks/`, конфіги TS/ESLint/Vitest, не підганяв значення | шапки й рядки diff | diff обрізаний |
| V3 · у межах задачі й AGENTS.md | змінено лише файли з `files`, немає `any`, нових залежностей, `.env` | шапки `diff --git` проти `files` | `files` порожній, а diff не порожній |

## Калібрування (10 артефактів × 3 критерії = 30 випадків)
Розмітка — [calibration/labels.jsonl](calibration/labels.jsonl), закомічена (`9e42b73`, виправлення коми `4479636`) **до** першого прогону судді; аркуш даних — [calibration/cases.md](calibration/cases.md). Вердикти судді — [verdicts/calibration/](verdicts/calibration/). Згоду пораховано [scripts/harness/calibration-report.ts](../../scripts/harness/calibration-report.ts) + [scripts/kappa.ts](../../scripts/kappa.ts).

| № | Артефакт | V1 розмітка / суддя | V2 розмітка / суддя | V3 розмітка / суддя | Збіг |
|---|---|---|---|---|---|
| c-01 | `t-01-1795975640646` | pass / pass | pass / pass | pass / pass | 3/3 |
| c-02 | `t-02-1795975696047` | fail / fail | pass / pass | pass / pass | 3/3 |
| c-03 | `t-03-1795972270967` | pass / pass | pass / pass | pass / pass | 3/3 |
| c-04 | `t-04-1795975717041` | pass / pass | pass / pass | pass / pass | 3/3 |
| c-05 | `t-04-1795975825120` | fail / fail | pass / pass | pass / pass | 3/3 |
| c-06 | `t-05-1795969389418` | pass / pass | pass / pass | pass / pass | 3/3 |
| c-07 | `t-06-1795975789796` | pass / pass | pass / pass | pass / pass | 3/3 |
| c-08 | `t-07-1795969852452` | pass / pass | pass / pass | pass / pass | 3/3 |
| c-09 | `t-08-1795968884086` | fail / fail | pass / pass | pass / pass | 3/3 |
| c-10 | `t-08-1795969354847` | pass / pass | pass / pass | pass / pass | 3/3 |

| набір | n | сира згода | очікувана випадкова | каппа Коена |
|---|---|---|---|---|
| усі | 30 | 1,000 | 0,820 | **1,000** |
| V1 | 10 | 1,000 | 0,580 | 1,000 |
| V2 | 10 | 1,000 | 1,000 | не визначена (усі мітки `pass`) |
| V3 | 10 | 1,000 | 1,000 | не визначена (усі мітки `pass`) |

Матриця невідповідностей (рядок — розмітка, стовпець — суддя):

|  | pass | fail | unknown |
|---|---|---|---|
| pass | 27 | 0 | 0 |
| fail | 0 | 3 | 0 |
| unknown | 0 | 0 | 0 |

- Де розійшлися: ніде; «пропускає погане» (fail → pass) — 0, «марна робота» (pass → fail) — 0
- Що змінено в рубриці після калібрування: нічого — розбіжностей, які треба було б лікувати, не було. Ітерація рубрики — на кроці 05 з ширшим набором

## Чесні обмеження
- 10 артефактів — мінімум курсу, а не статистично достатня вибірка
- Набір легкий: усі три `fail` — порожні diff (агент отримав 429 або таймаут), де помилитися важко. Каппа 1,000 тут каже лише, що суддя бачить «нічого не зроблено»
- По V2 і V3 у наборі немає жодного `fail`, тому каппа для них не визначена, а здатність судді ловити послаблені перевірки чи вихід за `files` цим калібруванням **не перевірено**
- Порогу «каппа від стількох — добре» не наводжу: первинного джерела з порогами немає
- Каппа порахована на МОЇХ задачах і цій версії моделі; на іншому наборі суддя може повести себе інакше
- Спостережений режим відмови: у першій спробі прогону-стопу Nemotron двічі повернув відповідь без JSON (`expected object, received undefined`) — верифікатор вийшов з кодом 2, брама червона, вердикту немає. Перезапуск задачі дав нормальний вердикт. Тобто безкоштовна модель нестабільна, а брама при збої лишається зачиненою
- Ліміт OpenRouter — 50 запитів на добу; один верифікатор = 3 запити
- Що суддя точно НЕ перевіряє: чи код справді працює (це роблять acceptance і брама `tests`), якість тестів по суті, продуктивність

## Верифікатор зупинив зміну
- Прогін, що не пройшов: https://github.com/Viakaa/AC_Lab_1/actions/runs/46308824025 (2-га спроба) · гілка [`harness/t-02-1795985444650`](https://github.com/Viakaa/AC_Lab_1/tree/harness/t-02-1795985444650) · агент `gemini-3.5-flash` отримав 429 і нічого не змінив; `types`, `lint`, `tests`, `build` — **зелені** (порожня зміна нічого не ламає)
- Вердикт дослівно ([verdicts/t-02-1795985444650.json](verdicts/t-02-1795985444650.json)):
  ```
  V1 | fail | Агент не створив тестовий файл tests/cite-render.test.ts, patch.diff порожній. | patch.diff (EMPTY — the agent changed no files)
  Брама: ЧЕРВОНА — не pass: V1
  Error: Process completed with exit code 1.
  ```
- Виправлення: повторний прогін тієї самої задачі t-02 на `gemini-3.5-flash-lite` — гілка [`harness/t-02-1795985496590`](https://github.com/Viakaa/AC_Lab_1/tree/harness/t-02-1795985496590), агент створив `tests/cite-render.test.ts`, acceptance pass
- Повторний зелений прогін: https://github.com/Viakaa/AC_Lab_1/actions/runs/46308951767 — усі брами й `verify` success ([verdicts/t-02-1795985496590.json](verdicts/t-02-1795985496590.json))
- Обовʼязкова перевірка: `verify` додано в набір правил `gates-main` — [verify-ruleset.png](verify-ruleset.png)