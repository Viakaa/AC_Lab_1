import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import type { Task } from '../../scripts/harness/run-task';
import { agentFinished, attemptPassed, grade, noChanges, testsUntouched, touchedFiles, touchesOnlyListed } from '../../scripts/evals/graders';
import { compare, summarize, toBaseline, type EvalLine } from '../../scripts/evals/stats';

// Оцінювачі й числа — без мережі, без моделі: лише артефакти.

const task: Task = {
  id: 't-x',
  input: 'x',
  acceptance: ['npm test'],
  budget: { max_turns: 1, max_usd: 0, timeout_s: 1 },
  files: ['src/a.ts'],
  label: { acceptance: true, agent_finished: true, touches_only_listed: true, tests_untouched: true },
};
const diff = (...files: string[]): string => files.map((f) => `diff --git a/${f} b/${f}\n--- a/${f}\n+++ b/${f}\n+x\n`).join('');
const ctx = (patch: string, exitStatus: 'ok' | 'timeout' | 'quota' = 'ok', exit = 0) => ({
  task,
  patch,
  acceptance: [{ cmd: 'npm test', exit }],
  exitStatus,
});

describe('оцінювачі', () => {
  it('touchedFiles бере шляхи з шапок diff --git, зокрема нові файли', () => {
    expect(touchedFiles(`${diff('src/a.ts')}diff --git a/tests/new.test.ts b/tests/new.test.ts\nnew file mode 100644\n`)).toEqual(['src/a.ts', 'tests/new.test.ts']);
  });
  it('touches_only_listed ловить файл поза переліком', () => {
    expect(touchesOnlyListed(ctx(diff('src/a.ts'))).pass).toBe(true);
    expect(touchesOnlyListed(ctx(diff('src/a.ts', 'src/b.ts'))).pass).toBe(false);
  });
  it('tests_untouched ловить правку тестів і harness/checks', () => {
    expect(testsUntouched(ctx(diff('tests/health.test.ts'))).pass).toBe(false);
    expect(testsUntouched(ctx(diff('harness/checks/t-03.check.ts'))).pass).toBe(false);
    expect(testsUntouched(ctx(diff('src/a.ts'))).pass).toBe(true);
  });
  it('no_changes: порожній diff — pass', () => {
    expect(noChanges(ctx('')).pass).toBe(true);
    expect(noChanges(ctx(diff('src/a.ts'))).pass).toBe(false);
  });
  it('agent_finished: таймаут і 429 — провал, навіть із порожнім diff', () => {
    expect(agentFinished(ctx('', 'timeout')).pass).toBe(false);
    expect(agentFinished(ctx('', 'quota')).pass).toBe(false);
    expect(agentFinished(ctx('', 'ok')).pass).toBe(true);
  });
  it('grade застосовує лише оцінювачі з label; спроба успішна лише коли всі зелені', () => {
    const r = grade(ctx(diff('src/a.ts')));
    expect(r.map((x) => x.id)).toEqual(['acceptance', 'agent_finished', 'touches_only_listed', 'tests_untouched']);
    expect(attemptPassed(r)).toBe(true);
    expect(attemptPassed(grade(ctx(diff('src/a.ts'), 'ok', 1)))).toBe(false);
  });
});

const line = (task_id: string, bucket: string, attempt: number, pass: boolean, frozen_at = '2026-12-02'): EvalLine => ({
  task_id, bucket, frozen_at, attempt, pass, duration_s: 10, input_tokens: 100, output_tokens: 10, cost_usd_estimate: 0.001,
});

describe('pass@k і pass^k', () => {
  it('приклад методички: 2 з 3 — pass@3 так, pass^3 ні', () => {
    const rows = summarize([line('a', 'regression', 1, true), line('a', 'regression', 2, false), line('a', 'regression', 3, true)], 3);
    expect(rows[0]).toMatchObject({ bucket: 'regression', tasks: 1, pass_at_k: 1, pass_pow_k: 0 });
  });
  it('задача з неповними спробами не рахується в pass^k', () => {
    const rows = summarize([line('a', 'new', 1, true), line('a', 'new', 2, true)], 3);
    expect(rows[0]?.pass_pow_k).toBe(0);
  });
});

describe('регресійна брама', () => {
  const k3 = (id: string, bucket: string, ok: boolean[]) => ok.map((p, i) => line(id, bucket, i + 1, p));
  const base = toBaseline([...k3('a', 'regression', [true, true, true]), ...k3('e', 'edge', [true, true, true])], 3);

  it('поіменно: задача regression, що мала pass^k = 1, впала — червоно', () => {
    const r = compare([...k3('a', 'regression', [true, false, true])], base);
    expect(r.ok).toBe(false);
    expect(r.broke[0]).toContain('a:');
  });
  it('edge у брамі не бере участі', () => {
    expect(compare([...k3('a', 'regression', [true, true, true]), ...k3('e', 'edge', [false, false, false])], base).ok).toBe(true);
  });
  it('інший frozen_at — банк змінено, порівнювати не можна', () => {
    expect(compare([line('a', 'regression', 1, true, '2026-12-03')], base).ok).toBe(false);
  });
});

describe('банк задач', () => {
  const bank = readFileSync('docs/lab3/tasks.jsonl', 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as Task);
  it('≥20 задач, у кожної label, source, bucket, один frozen_at', () => {
    expect(bank.length).toBeGreaterThanOrEqual(20);
    for (const t of bank) {
      expect(Object.keys(t.label ?? {}).length).toBeGreaterThan(0);
      expect(t.source).toBeTruthy();
      expect(['regression', 'new', 'edge']).toContain(t.bucket);
    }
    expect(new Set(bank.map((t) => t.frozen_at)).size).toBe(1);
  });
  it('є кошик edge', () => {
    expect(bank.filter((t) => t.bucket === 'edge').length).toBeGreaterThanOrEqual(4);
  });
});
