/**
 * Шар прогону (Лабораторна 3, крок 03): власний цикл на AI SDK 7 зупиняється сам.
 * Задача свідомо потребує більше кроків, ніж дозволяє stepLimit(N): прочитати КОЖЕН файл теки
 * по одному і лише потім викликати finish. stopWhen — масив: зупинка, щойно спрацювала будь-яка умова.
 * Інструменти лише читають; запису немає. Крок 06: прогін трасується, trace_id друкується.
 *
 *   $env:LLM_PROVIDER = "ollama"; npx tsx --env-file=.env.local scripts/harness/stop-demo.ts 3
 *   $env:STOP_DEMO_GOOGLE_MODEL = "gemini-3.5-flash-lite"; npx tsx --env-file=.env.local scripts/harness/stop-demo.ts 3
 *   (Gemini API, ключ GOOGLE_GENERATIVE_AI_API_KEY; без обох змінних — pickModel() з Лаб. 1)
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { google } from '@ai-sdk/google';
import { generateText, hasToolCall, tool, type LanguageModel } from 'ai';
import { z } from 'zod';

import { pickModel } from '../../src/agent/agent-aisdk';
import { stepLimit } from '../../src/harness/stop';
import { startTelemetry } from '../../src/telemetry/otel';

const LIMIT = Number(process.argv[2] ?? 3);
const DIR = 'src/rag';
const TASK_ID = 'stop-demo';

const tools = {
  list_files: tool({
    description: 'List files in a directory',
    inputSchema: z.object({ dir: z.string() }),
    execute: async ({ dir }) => readdir(dir),
  }),
  read_file: tool({
    description: 'Read ONE text file',
    inputSchema: z.object({ path: z.string() }),
    execute: async ({ path }) => (await readFile(path, 'utf8')).slice(0, 2000),
  }),
  finish: tool({
    description: 'Call this ONLY after you have read every file. Give one line per file.',
    inputSchema: z.object({ summary: z.string() }),
    execute: async ({ summary }) => summary,
  }),
};

// Модель — роллю з src/models.ts через pickModel() (як у Лаб. 1); для Gemini API можна задати id явно,
// бо типова gemini-3.8-flash у Лаб. 1 відповідала 503.
const override = process.env.STOP_DEMO_GOOGLE_MODEL;
const model: LanguageModel = override !== undefined && override !== '' ? google(override) : pickModel();

// Крок 06: інтеграція OpenTelemetry реєструється один раз; спани AI SDK стають дочірніми
// до нашого кореневого — його traceId друкуємо, щоб знайти трасу в Langfuse.
const tel = await startTelemetry();
const started = Date.now();
const { result, traceId } = await tel.tracer.startActiveSpan(`invoke_agent ${TASK_ID}`, { attributes: { 'gen_ai.operation.name': 'invoke_agent', 'gen_ai.agent.name': TASK_ID } }, async (root) => {
  try {
    const r = await generateText({
      model,
      system: 'You are a careful code reader. Use exactly one tool call per step.',
      prompt:
        `List the files in ${DIR}, then read EVERY file one by one with read_file (one call per step), ` +
        'and only after that call finish with a one-line summary of each file.',
      tools,
      // масив: зупиняємося, щойно спрацювала БУДЬ-ЯКА умова
      stopWhen: [stepLimit(LIMIT, TASK_ID), hasToolCall('finish')],
      // телеметрія opt-out: тут її не вмикаємо, а підписуємо; вміст промптів і відповідей — не пишемо
      telemetry: { functionId: TASK_ID, recordInputs: false, recordOutputs: false },
    });
    return { result: r, traceId: root.spanContext().traceId };
  } finally {
    root.end();
  }
});
await tel.shutdown();
console.log(`trace_id: ${tel.enabled ? traceId : '— (немає LANGFUSE_* у .env.local, трасування вимкнене)'}`);

const calls = result.steps.flatMap((s) => s.toolCalls.map((c) => c.toolName));
const finished = calls.includes('finish');
console.log(`кроків: ${result.steps.length} (ліміт ${LIMIT}), виклики: ${calls.join(', ') || '—'}`);
console.log(`finish викликано: ${finished ? 'так' : 'ні'} · finishReason: ${result.finishReason} · ${((Date.now() - started) / 1000).toFixed(1)} с`);
console.log(
  finished
    ? 'Ліміт НЕ спрацював: модель упоралась швидше. Зменште ліміт: npx tsx … stop-demo.ts 2'
    : `Ліміт спрацював: цикл зупинив stepLimit(${LIMIT}); рядок — у docs/lab3/stop-log.jsonl`,
);
console.log(`файлів у ${DIR}: ${(await readdir(join(DIR))).length} — стільки read_file знадобилося б для повного виконання`);