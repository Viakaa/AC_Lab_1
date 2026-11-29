import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { generateText, hasToolCall, tool } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { exitStatus, quotaKind } from '../../scripts/harness/run-task';
import { logStop, stepLimit, type StopEvent } from '../../src/harness/stop';

type GenResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};
const readCall = (id: string): GenResult => ({
  content: [{ type: 'tool-call', toolCallId: id, toolName: 'read_file', input: JSON.stringify({ path: `f${id}.ts` }) }],
  finishReason: { unified: 'tool-calls', raw: undefined },
  usage,
  warnings: [],
});

const dirs: string[] = [];
function logFile(): string {
  const d = mkdtempSync(join(tmpdir(), 'stop-'));
  dirs.push(d);
  return join(d, 'stop-log.jsonl');
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const lines = (f: string): StopEvent[] =>
  existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as StopEvent) : [];

describe('stepLimit: шар прогону', () => {
  it('модель, що читає файли без кінця, зупиняється на N кроках, і в журналі ОДИН рядок', async () => {
    const file = logFile();
    const model = new MockLanguageModelV4({ doGenerate: Array.from({ length: 10 }, (_, i) => readCall(String(i))) });
    const result = await generateText({
      model,
      prompt: 'read every file',
      tools: {
        read_file: tool({ inputSchema: z.object({ path: z.string() }), execute: async ({ path }) => `content of ${path}` }),
        finish: tool({ inputSchema: z.object({ summary: z.string() }), execute: async ({ summary }) => summary }),
      },
      stopWhen: [stepLimit(3, 'stop-test', file), hasToolCall('finish')],
    });
    expect(result.steps).toHaveLength(3);
    const log = lines(file);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ layer: 'run', limit: 'isStepCount(3)', task_id: 'stop-test' });
  });

  it('модель, що встигла раніше, — журнал порожній', async () => {
    const file = logFile();
    const model = new MockLanguageModelV4({
      doGenerate: [
        {
          content: [{ type: 'text', text: 'done' }],
          finishReason: { unified: 'stop', raw: undefined },
          usage,
          warnings: [],
        },
      ],
    });
    await generateText({ model, prompt: 'hi', stopWhen: [stepLimit(3, 'stop-test', file)] });
    expect(lines(file)).toHaveLength(0);
  });
});

describe('logStop', () => {
  it('пише рядок JSONL з усіма полями', () => {
    const file = logFile();
    logStop({ layer: 'harness', limit: 'circuit breaker', task_id: 't-01', detail: 'd', next: 'n' }, file, new Date('2026-11-30T00:00:00Z'));
    expect(lines(file)[0]).toEqual({ at: '2026-11-30T00:00:00.000Z', layer: 'harness', limit: 'circuit breaker', task_id: 't-01', detail: 'd', next: 'n' });
  });
});

describe('квота як окремий стан задачі (дослівний stderr зі справжніх прогонів)', () => {
  const perMinute = 'RetryableQuotaError: You exceeded your current quota, please check your plan and billing details.';
  const daily = 'TerminalQuotaError: You have exhausted your daily quota on this model.';
  it('код 429 — quota, а не agent_failed', () => {
    expect(exitStatus({ exitCode: 429, stdout: '', stderr: perMinute, timedOut: false })).toBe('quota');
  });
  it('розрізняє ліміт на хвилину і добовий', () => {
    expect(quotaKind(perMinute)).toBe('per_minute');
    expect(quotaKind(daily)).toBe('daily');
    expect(quotaKind('Please set an Auth method')).toBeNull();
  });
  it('таймаут має пріоритет над усім іншим', () => {
    expect(exitStatus({ exitCode: 429, stdout: '', stderr: perMinute, timedOut: true })).toBe('timeout');
  });
});