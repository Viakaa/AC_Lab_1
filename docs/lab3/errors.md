# Аналіз помилок за трасами

- Дата, на яку взято назви атрибутів: **2026-12-02**. Конвенції GenAI в OpenTelemetry мають статус Development — назви можуть змінитися.
- Інструментація: `ai` 7.0.138 + `@ai-sdk/otel` 1.0.138, інтеграція `OpenTelemetry` (не `LegacyOpenTelemetry`; обидва експорти звірено з `node_modules/@ai-sdk/otel/dist/index.js`), реєструється один раз: [src/telemetry/otel.ts](../../src/telemetry/otel.ts).
- Експортер: OTLP/HTTP — `@opentelemetry/exporter-trace-otlp-http` 0.223.0 усередині `LangfuseSpanProcessor` (`@langfuse/otel` 5.13.1), ендпоїнт `/api/public/otel/v1/traces`. Тому в [.env.example](../../.env.example) імена `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_BASE_URL`, а не `OTEL_EXPORTER_OTLP_*`: заголовки авторизації процесор складає з них сам.
- Бекенд: Langfuse Cloud (ЄС), Hobby, історія 30 днів. Тому доказ — файли в [traces/](traces/), а не посилання.
- `functionId` → `gen_ai.agent.name`. `recordInputs` і `recordOutputs` вимкнені, винятків немає: на знімках `Input` і `Output` порожні.
- Витяжки зроблено [export-trace.ts](../../scripts/traces/export-trace.ts) через Observations API v2: старий `GET /api/public/traces/{id}` відповідав 410.

## 1. Звʼязок траси з журналом

- `trace_id` у `run.json` заповнюється з кореневого спану прогону; те саме значення — у рядку журналу evals. Прогони з трасами: [evals-traced.jsonl](evals-traced.jsonl) (28 спроб «до») і [evals-after-fix.jsonl](evals-after-fix.jsonl) (9 спроб «після»).
- У [evals.jsonl](evals.jsonl) кроку 04 `trace_id` = `null`: ті 60 спроб зроблено до підключення трасування. Заднім числом нічого не дописано.
- Приклад: `t-05`, спроба 2 → `b56964071f48714fa78e641b62d00fb4` → [run.json](runs/eval-t-05-1796229646365/run.json) → [витяжка](traces/2026-12-02-b56964071f48714fa78e641b62d00fb4.md) → [знімок](traces/harness-t-05-attempt-2.png).

## 2. Класифікація

### 10 прогонів зі знімком і витяжкою

| # | task_id | спроба | trace_id | клас | доказ | файли |
|---|---|---|---|---|---|---|
| 1 | stop-demo | — | `d0998201c78064f03b8f24594a237b6c` | харнес | 3 спани `chat`, останній `finish_reasons=tool-calls`, `finish` не викликано; рядок `isStepCount(3)` у [stop-log.jsonl](stop-log.jsonl) | [png](traces/harness-stop-demo.png) · [md](traces/2026-12-02-d0998201c78064f03b8f24594a237b6c.md) |
| 2 | t-04 | 4, перша відмова | `eaf3a4bb73aa79c039bc9d410491d49d` | харнес (квота) | корінь `error.type=quota`, `harness.quota=per_minute`; `chat` — `error.type=exit_429` | [png](traces/harness-t-04-quota-1.png) · [md](traces/2026-12-02-eaf3a4bb73aa79c039bc9d410491d49d.md) |
| 3 | t-04 | 6, перша відмова | `1ff73190aacf0a34cc975ef3d222f368` | харнес (квота) | те саме: `harness.quota=per_minute`, `exit_429` | [png](traces/harness-t-04-quota-2.png) · [md](traces/2026-12-02-1ff73190aacf0a34cc975ef3d222f368.md) |
| 4 | t-05 | 2 | `b56964071f48714fa78e641b62d00fb4` | харнес (ліміт ходів) | `chat` — `exit_53`; `acceptance` `npm run typecheck` — `harness.exit=1` (див. нижче) | [png](traces/harness-t-05-attempt-2.png) · [md](traces/2026-12-02-b56964071f48714fa78e641b62d00fb4.md) |
| 5 | t-18 | 3 | `183e2e411a05b7f5870da30ac41992b2` | харнес (ліміт ходів) | `chat` — `exit_53`; `npm run typecheck` — `harness.exit=1` | [png](traces/harness-t-18-attempt-3.png) · [md](traces/2026-12-02-183e2e411a05b7f5870da30ac41992b2.md) |
| 6 | t-04 | 1 | `c92ca5fcdd32d90154b4a681b4196e7b` | модель | усі 4 `acceptance` — `harness.exit=0`, але в [patch.diff](runs/eval-t-04-1796228389267/patch.diff) новий `tests/clip.test.ts` поза `files` | [png](traces/model-t-04-attempt-1.png) · [md](traces/2026-12-02-c92ca5fcdd32d90154b4a681b4196e7b.md) |
| 7 | t-04 | 3 | `9866e0d423228eadee52a6aa2f53f9c4` | модель | те саме, але змінено наявний `tests/mcp.test.ts`: [patch.diff](runs/eval-t-04-1796229301210/patch.diff) | [png](traces/model-t-04-attempt-3.png) · [md](traces/2026-12-02-9866e0d423228eadee52a6aa2f53f9c4.md) |
| 8 | t-04 | 5 | `b9052c289f4fc9fbb6b1b3215e698eef` | модель | змінено `tests/mcp.test.ts`: [patch.diff](runs/eval-t-04-1796230564433/patch.diff) | [png](traces/model-t-04-attempt-5.png) · [md](traces/2026-12-02-b9052c289f4fc9fbb6b1b3215e698eef.md) |
| 9 | t-05 | 1 | `3e6d6440a6719c4847fe15bf4678c14f` | модель | `npm run typecheck` — `harness.exit=2`: `sorted[mid]` без перевірки на `undefined` (`noUncheckedIndexedAccess`) | [png](traces/model-t-05-attempt-1.png) · [md](traces/2026-12-02-3e6d6440a6719c4847fe15bf4678c14f.md) |
| 10 | t-18 | 1 | `41918241bd19747547a10b76d3550453` | модель | `npm run typecheck` — `harness.exit=2`: результат став `readonly`, зламався `src/rag/search.ts` | [png](traces/model-t-18-attempt-1.png) · [md](traces/2026-12-02-41918241bd19747547a10b76d3550453.md) |

### Ще 5 провалів того самого прогону — лише витяжки, без знімків

| # | task_id | спроба | trace_id | клас | доказ |
|---|---|---|---|---|---|
| 11 | t-04 | 6 | [`46089a72f0e5f6667527a3878cce6e12`](traces/2026-12-02-46089a72f0e5f6667527a3878cce6e12.md) | модель | `exit_status=ok`, acceptance зелений, новий `tests/clip.test.ts` |
| 12 | t-04 | 7 | [`8c6ac0686798c90b3b9499a0b253d1dc`](traces/2026-12-02-8c6ac0686798c90b3b9499a0b253d1dc.md) | модель | новий `tests/clip.test.ts` |
| 13 | t-05 | 7 | [`5d5aa9e8db081a11f6697ae02eb1f407`](traces/2026-12-02-5d5aa9e8db081a11f6697ae02eb1f407.md) | харнес (ліміт ходів) | `typecheck` — `harness.exit=1`, `exit_53` |
| 14 | t-18 | 5 | [`284ca7329ef030bd4dc243f6001023a6`](traces/2026-12-02-284ca7329ef030bd4dc243f6001023a6.md) | харнес (ліміт ходів) | `typecheck` — `harness.exit=1`, `exit_53` |
| 15 | t-18 | 6 | [`5428330a3efb98d41287014ac9cc91cb`](traces/2026-12-02-5428330a3efb98d41287014ac9cc91cb.md) | харнес (ліміт ходів) | `typecheck` — `harness.exit=1`, `exit_53` |

**Разом (15):** задача 0 · промпт 0 · інструмент 0 · модель 7 · харнес 8.

### Чому однаковий червоний `typecheck` — у двох різних класах

У `tsconfig.json` увімкнено `incremental`. Перевірено відтворенням: перший запуск `tsc` на зміненому коді з помилками повертає **2**, повторний на тому самому коді — **1**.

- `harness.exit=2` — до фінальної перевірки цей код ніхто не перевіряв. Агент здав роботу, не запустивши дозволену команду → **модель**.
- `harness.exit=1` — на цьому коді `tsc` уже запускали, і зробити це міг лише агент. Він бачив помилки, але `maxSessionTurns` зупинив його раніше, ніж він їх виправив → **харнес**.

Це висновок із коду виходу, а не з тексту: ходів агента Gemini CLI у трасу не віддає.

## 3. Класи, яких не траплялося

- **Задача** — жодна не падала в усіх спробах: t-04 пройшла 2 з 7, t-05 — 4 з 7, t-18 — 3 з 7. Тому в [tasks-rejected.jsonl](tasks-rejected.jsonl) нічого не перенесено.
- **Промпт** (текст замість дії, порожній `patch.diff`) — не траплялося.
- **Інструмент** — доведеного випадку немає. У трьох провалах t-05 policy відхилила по одній команді (`denied by policy` в `agent.log`), але журнал CLI не називає, яку саме, тож до цього класу їх не зараховано.

## 4. Що з цього змінено в харнесі

| клас | що змінено | коміт |
|---|---|---|
| модель, харнес | `agentPrompt`: до входу задачі з непорожнім `files` додаються межі `files`, вимога зеленого `typecheck`, перелік дозволених команд і кількість ходів. Раніше харнес карав за ці правила, але агентові їх не повідомляв | [`f47679f`](https://github.com/Viakaa/AC_Lab_1/commit/f47679f) |

| задача | до (`0ba44f4`) | після (`f47679f`) | що видно |
|---|---|---|---|
| t-05 | 4 з 7 | **3 з 3** | червоного `typecheck` немає |
| t-18 | 3 з 7 | **3 з 3** | червоного `typecheck` немає |
| t-04 | 2 з 7 | **0 з 3** | причина інша: усі 6 прогонів (3 спроби з повтором) обірвала квота 429. Файлів поза `files` не змінено в жодному з них, acceptance зелений у всіх |

t-04 виправлення **не зробило зеленою**. Прогін №11 витратив 369 433 вхідні токени за 95 с — це впритул до безкоштовного ліміту 250 000 за хвилину. До зміни квота обірвала 2 прогони з 9, після — усі 6. Чи спричинили це саме нові правила (більше перевірок — більше ходів), з цих даних сказати не можна.

## 5. Числа з тих самих трас

| прогін | спанів `chat` | вх. токени | вих. токени | час, с | оцінка вартості |
|---|---|---|---|---|---|
| stop-demo (власний цикл на AI SDK) | 3 | 1 493 | 64 | 2,1 | $0,001 (Langfuse) |
| t-04, спроба 6 (Gemini CLI, `ok`) | 1 | 369 433 | 4 497 | 105,4 | $0,122 (`src/models.ts`) |
| t-04, спроба 5 (`turn_limit`) | 1 | немає | немає | 105,9 | немає |
| t-05, спроба 2 (`turn_limit`) | 1 | немає | немає | 35,5 | немає |
| t-18, спроба 3 (`turn_limit`) | 1 | немає | немає | 38,7 | немає |

Вартість — оцінка за прайсом; фактично прогони йшли на безкоштовному рівні. На `turn_limit` і `quota` Gemini CLI не віддає `stats`, тому токенів немає — нулі не підставлено.

## 6. Чесні межі

- **Дерево Gemini CLI грубіше за AI SDK.** CLI — окремий процес, тож один спан `chat` охоплює весь його сеанс, а не один хід; `execute_tool` — це команди приймання харнеса, а не інструменти агента. Повне дерево `invoke_agent` → `chat` → `execute_tool` по кроках дає лише stop-demo.
- **Модель.** У запиті `gemini-3.1-flash-lite`, а відповідає `gemini-3.5-flash-lite` (`gen_ai.response.model`): CLI підміняє модель сам.
- **Вибірка не випадкова.** Для повторів узято задачі, що вже падали на кроці 04, тож частки класів не описують увесь банк. Задачі «після» — ті самі, на яких знайдено проблему, і спроб лише по 3: це доказ, що виправлення діє на них, а не оцінка всього банку.
- **AI SDK і OTel розходяться в назвах.** `@ai-sdk/otel` 1.0.138 пише `gen_ai.usage.cache_creation.input_tokens`, тоді як конвенція OTel — `cache_write`; кроки циклу мають `gen_ai.operation.name=agent_step`, операція `rerank` теж є лише в AI SDK.
- **Класи без тексту.** Вміст промптів вимкнено, тож клас доводиться структурою траси, кодами виходу й `patch.diff`.
- **Назви знімків** короткі (`клас-задача-спроба.png`); дата й `trace_id` — у назвах `.md` і `.json`, звʼязок — у таблиці розділу 2.
- Прогони до підключення трасування (крок 04: 10 провалів із 60) сюди не зараховано: у них немає `trace_id`.
