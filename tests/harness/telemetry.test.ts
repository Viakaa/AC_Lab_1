import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { runTask, type RunRecord, type Task } from '../../scripts/harness/run-task';
import { flatAttributes, renderTree } from '../../scripts/traces/export-trace';

// Без мережі: Langfuse не викликається, перевіряємо лише, що trace_id потрапляє в журнал
// і що текстова витяжка траси складається з атрибутів, а не з вмісту.

const dirs: string[] = [];
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'tel-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const task: Task = { id: 't-x', input: 'x', acceptance: ['echo ok'], budget: { max_turns: 1, max_usd: 0, timeout_s: 10 } };

describe('trace_id у журналі прогону', () => {
  it('traceId з кореневого спану записується в run.json', () => {
    const repo = tmp();
    execFileSync('git', ['init', '-q'], { cwd: repo });
    const rec = runTask(task, {
      runner: () => ({ exitCode: 0, stdout: '{}', stderr: '', timedOut: false }),
      agentPath: 'fake',
      worktree: repo,
      outDir: tmp(),
      check: () => [{ cmd: 'echo ok', exit: 0 }],
      traceId: '0af7651916cd43dd8448eb211c80319c',
    });
    const saved = JSON.parse(readFileSync(join(rec.artifact_dir, 'run.json'), 'utf8')) as RunRecord;
    expect(saved.trace_id).toBe('0af7651916cd43dd8448eb211c80319c');
  });
  it('без трасування — null, а не порожній рядок', () => {
    const repo = tmp();
    execFileSync('git', ['init', '-q'], { cwd: repo });
    const rec = runTask(task, {
      runner: () => ({ exitCode: 0, stdout: '{}', stderr: '', timedOut: false }),
      agentPath: 'fake',
      worktree: repo,
      outDir: tmp(),
      check: () => [{ cmd: 'echo ok', exit: 0 }],
    });
    expect(rec.trace_id).toBeNull();
  });
});

describe('текстова витяжка траси', () => {
  it('дерево: корінь invoke_agent, під ним chat і execute_tool, атрибути без вмісту', () => {
    const obs = [
      { id: 'r', name: 'invoke_agent harness:t-01', startTime: '2026-12-02T10:00:00.000Z', endTime: '2026-12-02T10:00:40.000Z', parentObservationId: null, metadata: { attributes: { 'gen_ai.operation.name': 'invoke_agent', 'harness.exit_status': 'quota', 'error.type': 'quota', 'gen_ai.prompt': 'SECRET PROMPT' } } },
      { id: 'c', name: 'chat gemini-3.1-flash-lite', startTime: '2026-12-02T10:00:01.000Z', endTime: '2026-12-02T10:00:30.000Z', parentObservationId: 'r', metadata: { attributes: { 'gen_ai.usage.input_tokens': 1200 } } },
      { id: 't', name: 'execute_tool acceptance', startTime: '2026-12-02T10:00:31.000Z', endTime: '2026-12-02T10:00:35.000Z', parentObservationId: 'r', metadata: { attributes: { 'harness.exit': 2 } } },
    ];
    const md = renderTree(obs);
    expect(md.split('\n')[0]).toContain('invoke_agent harness:t-01');
    expect(md).toContain('  - **chat gemini-3.1-flash-lite** · 29000 мс');
    expect(md).toContain('error.type=quota');
    expect(md).not.toContain('SECRET PROMPT');
  });
  it('flatAttributes розгортає вкладені обʼєкти', () => {
    expect(flatAttributes({ a: { b: 1, c: [1, 2] } })).toEqual({ 'a.b': '1', 'a.c': '1,2' });
  });
});