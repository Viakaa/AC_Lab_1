import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  agentEnv,
  exitStatus,
  agentPrompt,
  geminiArgs,
  readMeta,
  runTask,
  type AgentRunner,
  type RunRecord,
  type Task,
} from '../../scripts/harness/run-task';

// Виконавця перевіряємо підставним агентом: ні мережі, ні ключів, ні моделі.
// Перевіряється не розум агента, а те, що журнал пишеться ЗАВЖДИ.

const task: Task = {
  id: 't-test',
  input: 'Create hello.txt',
  acceptance: ['echo ok'],
  budget: { max_turns: 3, max_usd: 0, timeout_s: 30 },
  files: ['hello.txt'],
};

/** Відповідь Gemini CLI 0.71.1 у формі з першого прогону (smoke2.json), скорочено. */
const GEMINI_JSON = JSON.stringify({
  session_id: '0f9abdb5-d4c9-440b-a2c2-8f2eaf25edc8',
  response: 'hello',
  stats: {
    models: {
      'gemini-3.5-flash-lite': { tokens: { input: 8306, prompt: 8306, candidates: 1, total: 8551, cached: 0, thoughts: 244, tool: 0 } },
    },
  },
});

/** stderr Gemini CLI 0.71.1 на вичерпаному maxSessionTurns — дослівно з docs/lab3/runs/t-05-1795969389418/agent.log. */
const TURN_LIMIT_STDERR = [
  'Ripgrep is not available. Falling back to GrepTool.',
  '{',
  '  "session_id": "7c24ca30-8555-465b-94d3-28d6ca414a39",',
  '  "error": {',
  '    "type": "FatalTurnLimitedError",',
  '    "message": "Reached max session turns for this session. Increase the number of turns by specifying maxSessionTurns in settings.json.",',
  '    "code": 53',
  '  }',
  '}',
].join('\n');

const dirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'harness-test-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Окремий git-репозиторій замість worktree: виконавцю потрібні лише git add і git diff. */
function repo(): string {
  const d = tmp();
  execFileSync('git', ['init', '-q'], { cwd: d });
  return d;
}

function run(runner: AgentRunner, check = () => [{ cmd: 'echo ok', exit: 0 }]): { rec: RunRecord; dir: string } {
  const rec = runTask(task, { runner, agentPath: 'fake', worktree: repo(), outDir: tmp(), check, stamp: 1 });
  return { rec, dir: rec.artifact_dir };
}

function files(dir: string): string[] {
  return ['patch.diff', 'output.txt', 'agent.log', 'run.json'].filter((f) => existsSync(join(dir, f)));
}

describe('виконавець фабрики задач', () => {
  it('агент упорався: чотири файли, у patch.diff — НОВИЙ файл, run.json вказує на свою теку', () => {
    const { rec, dir } = run((_t, cwd) => {
      writeFileSync(join(cwd, 'hello.txt'), 'hi\n');
      return { exitCode: 0, stdout: GEMINI_JSON, stderr: '', timedOut: false };
    });
    expect(files(dir)).toEqual(['patch.diff', 'output.txt', 'agent.log', 'run.json']);
    expect(readFileSync(join(dir, 'patch.diff'), 'utf8')).toContain('+++ b/hello.txt');
    const saved = JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8')) as RunRecord;
    expect(saved.artifact_dir).toBe(dir);
    expect(saved.exit_status).toBe('ok');
    expect(saved.acceptance_passed).toBe(true);
    expect(saved.session_id).toBe('0f9abdb5-d4c9-440b-a2c2-8f2eaf25edc8');
  });

  it('агент упав із ненульовим кодом: журнал є, exit_status agent_failed, stderr збережено', () => {
    const { rec, dir } = run(() => ({ exitCode: 41, stdout: '', stderr: 'Please set an Auth method', timedOut: false }));
    expect(files(dir)).toHaveLength(4);
    expect(rec.exit_status).toBe('agent_failed');
    expect(rec.exit_code).toBe(41);
    expect(readFileSync(join(dir, 'agent.log'), 'utf8')).toContain('Auth method');
  });

  it('агент кинув виняток: журнал усе одно записано', () => {
    const { rec, dir } = run(() => {
      throw new Error('spawn ENOENT');
    });
    expect(files(dir)).toHaveLength(4);
    expect(rec.exit_status).toBe('agent_failed');
    expect(readFileSync(join(dir, 'agent.log'), 'utf8')).toContain('spawn ENOENT');
  });

  it('агент упорався в нуль ходів: порожній patch.diff, журнал на місці', () => {
    const { rec, dir } = run(() => ({ exitCode: 0, stdout: '{}', stderr: '', timedOut: false }));
    expect(readFileSync(join(dir, 'patch.diff'), 'utf8')).toBe('');
    expect(rec.exit_status).toBe('ok');
    expect(rec.input_tokens).toBeNull();
  });

  it('агент вичерпав ліміт ходів: turn_limit, а не agent_failed; session_id — з agent.log', () => {
    // Дослівна форма зі справжнього прогону t-05: stdout порожній, JSON помилки — у stderr.
    const { rec, dir } = run(() => ({ exitCode: 53, stdout: '', stderr: TURN_LIMIT_STDERR, timedOut: false }));
    expect(files(dir)).toHaveLength(4);
    expect(rec.exit_status).toBe('turn_limit');
    expect(rec.session_id).toBe('7c24ca30-8555-465b-94d3-28d6ca414a39');
    expect(rec.input_tokens).toBeNull(); // на помилці Gemini CLI токенів не віддає — не вигадуємо
  });

  it('інший ненульовий код — це agent_failed', () => {
    expect(exitStatus({ exitCode: 41, stdout: '', stderr: 'Please set an Auth method', timedOut: false })).toBe('agent_failed');
    expect(exitStatus({ exitCode: 1, stdout: '', stderr: 'FatalTurnLimitedError', timedOut: false })).toBe('turn_limit');
  });

  it('таймаут: exit_status timeout, а не agent_failed', () => {
    const { rec } = run(() => ({ exitCode: 1, stdout: '', stderr: '', timedOut: true }));
    expect(rec.exit_status).toBe('timeout');
  });

  it('червоний acceptance: acceptance_passed false, команда і код у журналі', () => {
    const { rec } = run(
      () => ({ exitCode: 0, stdout: GEMINI_JSON, stderr: '', timedOut: false }),
      () => [{ cmd: 'npm test', exit: 1 }],
    );
    expect(rec.acceptance_passed).toBe(false);
    expect(rec.acceptance).toEqual([{ cmd: 'npm test', exit: 1 }]);
  });
});

describe('readMeta: поля JSON Gemini CLI 0.71.1', () => {
  it('токени й модель — зі stats, вартість — за цінами src/models.ts', () => {
    const m = readMeta(GEMINI_JSON, '2026-11-29');
    expect(m.model).toBe('gemini-3.5-flash-lite');
    expect(m.input_tokens).toBe(8306);
    expect(m.output_tokens).toBe(245); // candidates 1 + thoughts 244
    expect(m.cost_usd_estimate).toBeCloseTo((8306 * 0.3 + 245 * 2.5) / 1e6, 6);
  });

  it('моделі немає в каталозі — вартість null, а не вигадане число', () => {
    const json = JSON.stringify({ stats: { models: { 'gemini-x': { tokens: { prompt: 10, candidates: 1 } } } } });
    expect(readMeta(json).cost_usd_estimate).toBeNull();
    expect(readMeta(json).input_tokens).toBe(10);
  });

  it('не JSON — усі поля null', () => {
    expect(readMeta('Attempt 1 failed')).toEqual({
      session_id: null,
      model: null,
      input_tokens: null,
      output_tokens: null,
      cost_usd_estimate: null,
    });
  });
});

describe('дозволи й середовище агента', () => {
  it('approval-mode default, policy-файл, і ніякого yolo', () => {
    const a = geminiArgs(task, { model: 'm', policy: '/abs/harness/policy.toml', entry: 'gemini.js' });
    expect(a.join(' ')).toContain('--approval-mode default');
    expect(a.join(' ')).toContain('--policy /abs/harness/policy.toml');
    expect(a).not.toContain('--yolo');
    expect(a).not.toContain('-y');
    expect(a).not.toContain('yolo');
  });

  it('вхід задачі йде ОДНИМ аргументом, навіть із пробілами', () => {
    const a = geminiArgs(task, { model: 'm', policy: 'p', entry: 'e' });
        expect(a[a.indexOf('-p') + 1]).toBe(agentPrompt(task));
    expect(agentPrompt(task).startsWith('Create hello.txt\n')).toBe(true);
  });

  it('правила харнеса: агент знає межі files, typecheck і ліміт ходів (крок 06)', () => {
    const p = agentPrompt(task);
    expect(p).toContain('Change only these files: hello.txt.');
    expect(p).toContain('npm run typecheck');
    expect(p).toContain('at most 3 turns');
  });

  it('задача без files іде агентові без змін: підказка не розвʼязує edge-випадки', () => {
    expect(agentPrompt({ ...task, files: [] })).toBe('Create hello.txt');
  });

  it('агент отримує ключ Gemini, але не решту секретів із .env.local', () => {
    const env = agentEnv({ PATH: '/bin', GEMINI_API_KEY: 'k', OPENROUTER_API_KEY: 'secret', LANGFUSE_SECRET_KEY: 'secret' });
    expect(env.GEMINI_API_KEY).toBe('k');
    expect(env.PATH).toBe('/bin');
    expect(env.GEMINI_CLI_TRUST_WORKSPACE).toBe('true');
    expect(env.OPENROUTER_API_KEY).toBeUndefined();
    expect(env.LANGFUSE_SECRET_KEY).toBeUndefined();
  });
});
