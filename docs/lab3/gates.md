# Ланцюг детермінованих брам

- Workflow: [.github/workflows/gates.yml](../../.github/workflows/gates.yml) · свідок: [scripts/harness/record-gates.mjs](../../scripts/harness/record-gates.mjs)
- Порядок: types → lint → tests → build → record
- Чому такий порядок: найдешевша й найвизначеніша перевірка — першою. Поки `types` червоні, решту не запускають: на червоному прогоні [46290819000](https://github.com/Viakaa/AC_Lab_1/actions/runs/46290819000) ланцюг зупинився за 59 с замість ~4,5 хв повного прогону.
- Concurrency: `group: ${{ github.workflow }}-${{ github.ref }}`, `cancel-in-progress: true`
- Артефакти: `actions/upload-artifact@v7` / `actions/download-artifact@v8`
- Версії дій звірено з релізами на GitHub 2026-11-29: `checkout` v7.0.1, `setup-node` v7.1.0, `upload-artifact` v7.0.2, `download-artifact` v8.0.2. У каркасі методички `checkout@v6`; беру `@v7`, на якому вже працює мій `ci.yml`. Node 24 — як у `ci.yml` і локально.

## 1. Таблиця брам

Час — з зеленого прогону на main [46285937132](https://github.com/Viakaa/AC_Lab_1/actions/runs/46285937132). Кожна задача — окрема машина, тому ~50 с із кожної йде на `npm ci`.

| брама | що доводить | чого коштує | що пише |
|---|---|---|---|
| types | код узгоджений із власними типами: немає звернень до полів, яких немає (`tsc --noEmit`, strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) | 65 с; `timeout-minutes: 5` | `verdict=pass` у вихід задачі; вивід компілятора в лог |
| lint | дотримані правила, яких не видно з типів (`eslint .`, конфіг Next.js) | 79 с; `timeout-minutes: 5` | `verdict`; перелік порушень у лог |
| tests | поведінка не змінилася там, де не мала: 157 юніт-тестів Vitest без мережі, зокрема тести виконавця харнеса | 71 с; `timeout-minutes: 10` | `verdict`; артефакт `gate-tests`: журнали прогонів харнеса (`docs/lab3/runs/**`) і JUnit-звіт `test-report/junit.xml` |
| build | застосунок справді збирається (`next build`): немає відсутніх залежностей і неімпортованих модулів | 70 с, найдорожча; `timeout-minutes: 15` | `verdict`; артефакт `gate-build` — маніфести збірки з `.next/` (Next.js збирає в `.next/`, а не в `dist/`, як у каркасі) |
| record | не брама, а свідок: звʼязує вердикти з прогоном харнеса | 7–12 с; `timeout-minutes: 5`; `if: ${{ !cancelled() }}` | `gate-record.json`; на гілці `harness/<id>-<мітка>` — копія `run.json` того прогону з заповненим полем `gates` |

**Два джерела вердикту.** `record` бере `needs.<job>.result` як факт, а `needs.<job>.outputs.verdict` — як підтвердження, що крок дійшов до кінця. Брама з `success`, але без `verdict=pass`, записується як `fail` (`gateVerdict()` у `record-gates.mjs`, покрито тестами).

**Окремо від брам** лишається старий `ci.yml` (Лабораторні 1–2: валідатор еталонного набору, Playwright). В обовʼязкових перевірках його немає.

## 2. Обовʼязкові перевірки

Набір правил `gates-main` на `main`:
- Enforcement: **Active**; Bypass list: **порожній** (себе не додавала, інакше брама стає порадою)
- «Require status checks to pass»: **увімкнено**, перевірки `types`, `lint`, `tests`, `build`
- «Require branches to be up to date before merging»: **вимкнено** — у репозиторії працюю сама, паралельних змін у `main` немає; налаштування змушувало б підтягувати гілку перед кожним злиттям, не ловлячи нічого нового
- «Restrict deletions», «Block force pushes»: увімкнено — захищають історію з доказами
- Скріншоти: [gates-ruleset-1.png](gates-ruleset-1.png) (статус, ціль, bypass), [gates-ruleset-2.png](gates-ruleset-2.png) (перелік перевірок)

Доказ, що правило охороняє `main`, а не лише радить — дві відмови прямого push:

| коміт | відповідь GitHub | що означає |
|---|---|---|
| `fff96b6` | `GH013: Repository rule violations … 4 of 4 required status checks are expected.` | брами на цьому SHA ще не запускались |
| `c9470f9` | `GH013: … 4 of 4 required status checks have not succeeded: 3 expected.` | брами запущені, але ще не всі завершились |

Робочий порядок відтоді: push у гілку `work/…` → зелені брами на цьому SHA → push того самого коміту в `main`.

## 3. Навмисне падіння

- Гілка: [`harness/red-2026-11-29`](https://github.com/Viakaa/AC_Lab_1/tree/harness/red-2026-11-29) · що саме зламано: у `mean()` (`src/metrics.ts`, рядок 47) `values.length` замінено на `values.size` — поле, якого немає в типі `readonly number[]`
- Прогін: https://github.com/Viakaa/AC_Lab_1/actions/runs/46290819000
- Очікувано червона брама: **types**; анотація GitHub: `src/metrics.ts#L47: Property 'size' does not exist on type 'readonly number[]'`
- Що показали наступні брами: `lint`, `tests`, `build` — **skipped** (а не failure), тобто `needs` не розірвані
- `record` виконалась: **так** (12 с) · `gate-record.json`: [gates-red-record.json](gates-red-record.json)
  ```json
  "gates": { "types": "fail", "lint": "skipped", "tests": "skipped", "build": "skipped" }
  ```
- Скріншот: [gates-red.webp](gates-red.webp)
- Гілку не зливаю й не переписую: вона — доказ.

## 4. Звʼязок із фабрикою

Прогін харнеса з `--push` віддав гілку агента на перевірку брамам:
- task_id **t-03**, artifact_dir [`docs/lab3/runs/t-03-1795972270967`](runs/t-03-1795972270967/), гілка `harness/t-03-1795972270967`, коміт агента `e51781f`
- Прогін брам: https://github.com/Viakaa/AC_Lab_1/actions/runs/46288260915 — усі чотири `success`
- [gate-record.json](runs/t-03-1795972270967/gate-record.json): `task_id: "t-03"`, `gates` — усі `pass`
- У [run.json](runs/t-03-1795972270967/run.json) поле `gates` заповнене з артефакту `record`. В історії це окремий коміт, у якому змінилося лише це поле (`5095525` → `c9470f9`).

Для цього `run-queue.ts` комітить на гілку агента і сам артефакт прогону: інакше брами в CI не мали б `run.json`, куди дописати `gates`.