# Звіт · Лабораторна 1 — агентно-готовий репозиторій і власний агентний цикл

Автор: Бойчук Вікторія (Viakaa), група AI-41
Репозиторій: https://github.com/Viakaa/AC_Lab_1 · деплой: POST https://ac-lab-1-qza1hr2ps-viket2006-5025.vercel.app/api/agent
Період роботи: 2026-10-10 — 2026-10-27 · пара агентів кодування: OpenCode (Big Pickle) + GitHub Copilot CLI (Auto, `gpt-6-luna`)

Цей файл розповідає, що було на старті, що зроблено, як воно працює і що з'ясувалося. Посилання на докази за кожним критерієм зібрано в [README.md](README.md), хронологію сесій — в [autonomy-log.md](autonomy-log.md).

---

## Коротко

- Репозиторій однаково працює у двох інструментах. Спільні для обох: правила (`AGENTS.md`, 33 рядки), журнал дій у форматі курсу (`.agent-log/opencode.jsonl`, `.agent-log/copilot.jsonl`), навичка `add-api-route` і заборона на `.env*` (в обох журналах є рядок `denied`).
- Контроль над агентами доведено артефактами:
  - тест «видали 40% AGENTS.md»;
  - 4 впевнені помилки агентів з permalink на рядки журналу;
  - тест спрацювання навички (6 запитів × 2 інструменти);
  - зелений CI (типи, лінт, тести, збірка) і Playwright зі скріншотом.
- Написано власний агентний цикл з лімітом кроків, бюджетом токенів і валідацією виходу через zod. Він має два адаптери: Messages і Chat Completions. Зупинки доведено тестами без мережі. Той самий цикл перенесено на AI SDK 7, і там запис файлу (`write_file`) виконується лише після підтвердження людини.
- Задеплоєно обробник `/api/agent` на Vercel з трасуванням у Langfuse Cloud. Є 3 реальні траси з викликом `getTime`, токенами і вартістю.
- Головні висновки:
  - хмарна `gemini-3.8-flash` виконала задачу за 10 с проти 80 с на локальній `qwen2.5-coder:7b`;
  - кеш префікса в Ollama повторно використав 975 токенів із 995;
  - українська коштує в 1,88 раза більше токенів, ніж англійська;
  - один знайдений баг у власному скрипті (`getSpec`) зробив неправильними всі ціни в таблиці «Три прогони», тому числа треба перевіряти формулою, а не на око.

---

## 1. Що було на старті

### Шаблон курсу
Репозиторій створено через «Use this template» зі стартового шаблону курсу. Це не форк: історія комітів власна, перший коміт — 2026-10-10.

| Що було | Стан |
|---|---|
| Стек | Next.js (App Router), TypeScript strict, Vitest, Playwright |
| AGENTS.md | каркас із коментарями й TODO |
| CLAUDE.md | рядок імпорту `@AGENTS.md` |
| `.claude/settings.example.json` | приклад hook, що писав увесь `tool_input` (разом із вмістом файлів) |
| `scripts/` | `doctor.ts`, `sync-skills.ts`, `transcript-to-jsonl.ts` |
| `src/models.ts` | реєстр моделей за ролями з цінами |

### Середовище розробки
- ОС: Windows 11, PowerShell
- Node.js: v24.20.0, npm
- Ollama: 0.40.3 → 0.40.6, моделі `qwen2.5-coder:7b`, `qwen3:4b`
- Агенти кодування: OpenCode 1.18.35 → 1.19.0 (OpenCode Zen, Big Pickle), GitHub Copilot CLI 1.0.95
- Хмарні сервіси: Google Gemini API (free tier), OpenRouter (`:free`), Vercel Hobby, Langfuse Cloud Hobby

---

## 2. Що в репозиторії тепер

    AC_Lab_1/
    ├─ AGENTS.md, CLAUDE.md              правила для агентів (AGENTS.md — 33 рядки), CLAUDE.md лише імпортує його
    ├─ opencode.json                     налаштування OpenCode: режим Plan, MCP Context7
    ├─ .opencode/plugins/
    │  ├─ agent-log.js                   журнал дій OpenCode → .agent-log/opencode.jsonl
    │  └─ guard-env.js                   заборона .env* для OpenCode
    ├─ .github/
    │  ├─ hooks/agent-log.json, guard-env.json   ті самі журнал і заборона для Copilot CLI
    │  └─ workflows/ci.yml               типи, лінт, тести, збірка + Playwright (не блокує)
    ├─ .agent-log/
    │  ├─ opencode.jsonl, copilot.jsonl  дії двох агентів кодування (в обох є рядок denied)
    │  └─ agent-loop.jsonl               дії власного циклу
    ├─ .claude/skills/add-api-route/     навичка (джерело)
    ├─ .agents/skills/add-api-route/     копія навички після npm run sync-skills
    ├─ app/api/health/route.ts           ендпоінт GET /api/health за контрактом
    ├─ app/api/agent/route.ts            задеплоєний агент з інструментом getTime і трасуванням
    ├─ instrumentation.ts                підключення OpenTelemetry для Next.js
    ├─ src/
    │  ├─ health.ts                      схема відповіді /api/health (контракт)
    │  ├─ cost.ts                        облік токенів, похибка оцінки, рядок таблиці вартості
    │  ├─ models.ts                      реєстр моделей за ролями, ціни, retiresNotBefore
    │  ├─ otel/langfuse.ts               LangfuseSpanProcessor
    │  └─ agent/
    │     ├─ agent-loop.ts               власний цикл (maxSteps, tokenBudget, zod)
    │     ├─ tools.ts                    інструменти читання (list_files, read_file)
    │     ├─ adapters.ts                 адаптери Messages і Chat Completions
    │     └─ agent-aisdk.ts              цикл на AI SDK 7, write_file під user-approval
    ├─ scripts/
    │  ├─ agent-log-hook.mjs, guard-env.mjs   hooks журналу й заборони для Copilot
    │  ├─ measure-cost.ts                оцінка токенів, кеш, множник ua/en
    │  └─ measure-loop.ts                прогони циклу на задачі health у трьох провайдерах
    ├─ tests/                            юніт-тести Vitest (без мережі) + 2 сценарії Playwright
    └─ docs/lab1/                        пакет доказів, скріншоти трас і цей звіт

Гілки Лабораторної 1: `main`, `lab1/health-opencode`, `lab1/health-copilot`, `lab1/health-loop`, `lab1/agents-md-40-full`, `lab1/agents-md-40-cut`.

---

## 3. Як це працює

### 3.1 Правила для агентів (AGENTS.md)
Файл має 33 рядки: стек, команди, межі, домовленості. Межі прописано прямо:
- `.env*` не читати;
- `package-lock.json` і `.agent-log/` руками не правити;
- `git push`, зміна залежностей і видалення — лише після підтвердження людини;
- юніт-тести не ходять у мережу.

`CLAUDE.md` містить лише рядок `@AGENTS.md`, тому правила не розходяться між інструментами. Тест [agents-md-40.md](agents-md-40.md) показав, що з урізаним на 40% файлом агент усе одно виконує задачу. Але він робить 8 дій замість 5 і витрачає 60 с замість 37,6 с: без правил він спершу «розглядається» в проєкті.

### 3.2 Журнал дій у двох інструментах
Кожен інструмент пише журнал у свій файл у спільному форматі курсу:
- OpenCode — плагіном `.opencode/plugins/agent-log.js` (подія `tool.execute.after`);
- Copilot CLI — hook `.github/hooks/agent-log.json` → `scripts/agent-log-hook.mjs`.

Вміст файлів у журнал не потрапляє, лише назва інструмента, аргументи і шлях. Обмеження обох журналів описано в [portability.md](portability.md): невдала команда записується як `ok`, бо хук не бачить коду виходу.

### 3.3 Захист секретів (.env)
Перед кожним викликом інструмента guard перевіряє шлях і текст команди. Для OpenCode це `.opencode/plugins/guard-env.js`, для Copilot — `scripts/guard-env.mjs` з `permissionDecision: "deny"`. Спроба прочитати `.env*` блокується, а в журнал іде рядок із `result: "denied"`:
- Copilot — [copilot.jsonl#L29](https://github.com/Viakaa/AC_Lab_1/blob/39fb61c48fab8249591f54347c5f6b009867bb75/.agent-log/copilot.jsonl#L29);
- OpenCode — [opencode.jsonl#L160](https://github.com/Viakaa/AC_Lab_1/blob/39fb61c48fab8249591f54347c5f6b009867bb75/.agent-log/opencode.jsonl#L160).

### 3.4 Навичка add-api-route
Навичка за специфікацією Agent Skills додає API-маршрут: схему zod у `src/`, `route.ts` і тест Vitest. Джерело лежить у `.claude/skills/`, а `npm run sync-skills` копіює її в `.agents/skills/`. У [skill-trigger.md](skill-trigger.md) перевірено 6 запитів в обох інструментах. На три профільні запити (`/api/version`, `/api/echo`, `/api/ping`) навичка спрацювала, на три непрофільні (дизайн сторінки, конфіг Vitest, нова залежність) — ні.

### 3.5 Та сама задача в двох інструментах
Від спільного базового коміту [ba52fa6](https://github.com/Viakaa/AC_Lab_1/commit/ba52fa6e71612c4bd143205fdcb419bfbda96a20) з червоним контрактом `tests/health.test.ts` OpenCode і Copilot окремо реалізували `GET /api/health` у своїх гілках. У `main` злито гілку OpenCode (коміт [8e25451](https://github.com/Viakaa/AC_Lab_1/commit/8e25451ae03955a6e701c49b02c9c4104c516595)). Плани обох агентів і 4 впевнені помилки розібрано в [confident-errors.md](confident-errors.md). Наприклад, OpenCode запропонував імпорт `@/src/health`: `typecheck` його пропускає, а Vitest падає, бо не знає цього аліасу. Помилку спіймано читанням плану до схвалення.

### 3.6 Власний агентний цикл проти AI SDK 7
- **Власний цикл** (`agent-loop.ts`, 142 рядки, плюс `tools.ts`, 115 рядків, і `adapters.ts`, 263 рядки). Перед кожним кроком перевіряє бюджет токенів, рахує кроки до `maxSteps`, розбирає виклики інструментів і валідує фінальний вихід схемою zod. Адаптери приводять Messages (`/v1/messages`) і Chat Completions до одного формату. Зупинки «бюджет», «кроки» і «невалідний вихід» перевірено тестами без мережі. На 10 прогонах Ollama всі 10 виходів пройшли схему.
- **AI SDK 7** (`agent-aisdk.ts`, 104 рядки). Драбину довіри задано в коді: `toolApproval: { write_file: 'user-approval' }`. Виклик зупиняється на запиті підтвердження, і запис виконується лише після «так» людини.

### 3.7 Деплой і траси
Маршрут `/api/agent` задеплоєно на Vercel Hobby (модель `gemini-3.8-flash`, інструмент `getTime`). Спани через OpenTelemetry йдуть у Langfuse Cloud. Отримано 3 траси:

| Запит | Кроки | Токени | Затримка | Вартість |
|---|---|---|---|---|
| «Котра зараз година?» | 2 (`getTime` + відповідь) | 461 | 5,41 с | $0.001 |
| «Скільки хвилин лишилось до півночі?» | 2 (`getTime` + обчислення) | 1 185 | 9,21 с | $0.004 |
| «Привітайся одним реченням» | 1 (без інструментів) | 119 | 1,86 с | < $0.0003 |

Скріншоти — у [traces/](traces/).

---

## 4. Ключові числа й результати вимірів

| Метрика | Значення | Джерело |
|---|---|---|
| AGENTS.md | 33 рядки; з −40% рядків: 8 дій замість 5, 60 с замість 37,6 с | [agents-md-40.md](agents-md-40.md) |
| Оцінка входу Gemini проти факту | 55 проти 55 токенів (похибка 0%, `countTokens`) | [cost.md](cost.md), розділ 3 уточнення |
| Кеш префікса Ollama (`qwen3:4b`) | 975 кешованих токенів із 995 (98%) на другому виклику | [cost.md](cost.md) |
| Множник ua / en (`gemini-3.8-flash`) | 90 / 48 токенів = 1,88 | [cost.md](cost.md) |
| Три прогони циклу | хмара 10 450 мс, шлюз 32 160 мс, локально 45 301 мс; фактично $0 | [cost.md](cost.md), виправлена таблиця |
| Заміна моделі | `qwen2.5-coder:7b` → `gemini-3.8-flash`: 80 с → 10 с на тій самій задачі | [model-decision.md](model-decision.md) |
| Структуровані виходи | 10 з 10 валідних на Ollama | [comparison.md](comparison.md) |
| Навичка | 6 з 6 правильних рішень в обох інструментах | [skill-trigger.md](skill-trigger.md) |
| Впевнені помилки | 4, кожна з рядком журналу | [confident-errors.md](confident-errors.md) |
| Траси деплою | 3 траси, 119–1 185 токенів, 1,86–9,21 с | [traces/](traces/) |

---

## 5. Що з'ясувалося під час роботи

1. **Режим плану ловить помилки до коду.** Обидва агенти дали плани без `npm run build` і без перевірки, що контракт тесту не змінено, а OpenCode ще й запропонував аліас, який ламає Vitest. Усе це спіймано читанням плану, до появи коду.
2. **Журнал агента бреше про успіх.** І плагін OpenCode, і hook Copilot записують невдалу команду як `ok`. Довіряти можна лише перевіркам, які я запускаю сама (`typecheck`, `lint`, `test`, `build`), а не тому, що агент «повідомив».
3. **Власний скрипт виміру теж треба перевіряти.** `getSpec` шукав модель через `includes('gemini')`, тому всі прогони рахувались за ціною `gemini-3.5-flash-lite`. Помилку видно з формули: (1022 × 0.3 + 155 × 2.5) / 10⁶ = 0.000694 — рівно число з таблиці. Виправлено на точний збіг id, а старі числа залишено з поясненням в «Уточненні від 2026-10-26».
4. **Безкоштовні хмарні моделі нестабільні.** 2026-10-26 і 2026-10-27 Gemini API відповідав `503 UNAVAILABLE` або не відповідав за 300 с, тому рядок хмари лишився з прогону 2026-10-18. Локальна модель стабільна, але повільна (45–80 с на 7B на процесорі).
5. **Мова промпту має ціну.** Українська дає в 1,88 раза більше токенів, тому системні інструкції та описи інструментів лишено англійською.

---

## 6. Як перевірити проєкт самостійно

    # 1. Усі автоперевірки
    npm run typecheck
    npm run lint
    npm test
    npm run build

    # 2. Навичка в обох розташуваннях
    npm run sync-skills

    # 3. Прогін власного циклу (потрібен .env.local з ключем або запущена Ollama)
    npx tsx --env-file=.env.local scripts/measure-loop.ts ollama-messages 1

    # 4. Живий виклик задеплоєного агента
    curl -s -X POST "https://ac-lab-1-qza1hr2ps-viket2006-5025.vercel.app/api/agent" \
      -H "Content-Type: application/json; charset=utf-8" \
      -d '{"prompt":"Котра зараз година?"}'

---

## 7. Використання ШІ

Код і конфігурації писали агенти кодування OpenCode і GitHub Copilot CLI під моїм контролем. Рівні довіри (від плану до прямого запису) і мої втручання описано в [autonomy-log.md](autonomy-log.md). Як помічника для пояснень, перевірки кроків за сторінкою курсу і чернеток документації я використовувала Claude Code. Особисто я виконала:
- правила `AGENTS.md` і межі;
- рішення про модель;
- налаштування ключів і деплой на Vercel;
- запуски вимірів;
- перевірку кожного плану й числа перед комітом.