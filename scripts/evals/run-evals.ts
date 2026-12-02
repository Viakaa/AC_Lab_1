/**
 * Прогін банку задач (Лабораторна 3, крок 04): k спроб на задачу, КОЖНА — у новому git worktree.
 * Пише docs/lab3/evals.jsonl (одна спроба = один рядок) і друкує зведення.
 *
 *   $env:EVAL_K = "3"; npx tsx --env-file=.env.local scripts/evals/run-evals.ts docs/lab3/tasks.jsonl
 *   EVAL_BUCKET=regression — лише один кошик (так у CI); EVAL_ONLY=t-01,t-05 — лише ці задачі.
 *   EVAL_PAUSE_S — пауза між спробами (типово 45 с): безкоштовний рівень має ліміт токенів НА ХВИЛИНУ.
 *
 * 429 «на хвилину» — спробу повторюємо після паузи (до 3 разів), а не рахуємо провалом агента.
 * 429 «добова квота» — прогін зупиняється: продовжувати означає 429 на кожній спробі (крок 03).
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, symlinkSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { logStop } from '../../src/harness/stop';
import { geminiEntry, geminiRunner, runTask, type RunRecord, type Task } from '../harness/run-task';
import { attemptPassed, grade } from './graders';
import { summarize, type EvalLine } from './stats';

const K = Number(process.env.EVAL_K ?? 3);
const ONLY_BUCKET = process.env.EVAL_BUCKET ?? '';
const ONLY_IDS = (process.env.EVAL_ONLY ?? '').split(',').filter(Boolean);
const PAUSE_S = Number(process.env.EVAL_PAUSE_S ?? 45);
const BANK = process.argv[2] ?? 'docs/lab3/tasks.jsonl';
const LOG = process.env.EVAL_LOG ?? 'docs/lab3/evals.jsonl';
const ROOT = resolve('.');
const MODEL = process.env.HARNESS_MODEL ?? 'gemini-3.1-flash-lite';
const POLICY = join(ROOT, 'harness', 'policy.toml');
const MODULES = join(ROOT, 'node_modules');

if (process.env.GEMINI_API_KEY === undefined) throw new Error('немає GEMINI_API_KEY');

const git = (args: string[], cwd = ROOT): string => execFileSync('git', args, { cwd, encoding: 'utf8' });
const SHA = git(['rev-parse', '--short', 'HEAD']).trim();
const sleep = (s: number): Promise<void> => new Promise((r) => setTimeout(r, s * 1000));
const read = (dir: string, name: string): string => {
  try {
    return readFileSync(join(dir, name), 'utf8');
  } catch {
    return '';
  }
};

const tasks: Task[] = readFileSync(BANK, 'utf8')
  .replace(/^﻿/, '')
  .split(/\r?\n/)
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Task)
  .filter((t) => ONLY_BUCKET === '' || t.bucket === ONLY_BUCKET)
  .filter((t) => ONLY_IDS.length === 0 || ONLY_IDS.includes(t.id));

const runner = geminiRunner({ model: MODEL, policy: POLICY, entry: geminiEntry() });

/** Одна спроба в чистому дереві: нове дерево й нова гілка на КОЖНУ спробу, потім обидва прибираються. */
function attemptOnce(task: Task, attempt: number): RunRecord {
  const stamp = Date.now();
  const branch = `eval/${task.id}-${attempt}-${stamp}`;
  const tree = resolve(ROOT, '..', 'eval-runs', `${task.id}-${attempt}-${stamp}`);
  const link = join(tree, 'node_modules');
  git(['worktree', 'add', '-b', branch, tree, 'HEAD']);
  try {
    symlinkSync(MODULES, link, 'junction');
    return runTask(task, { runner, agentPath: `gemini-cli ${MODEL}`, worktree: tree, outDir: 'runs/evals', stamp });
  } finally {
    if (existsSync(link)) unlinkSync(link);
    git(['worktree', 'remove', tree, '--force']);
    git(['branch', '-D', branch]);
    if (!existsSync(MODULES)) throw new Error('УВАГА: node_modules основної теки зникли');
  }
}

const lines: EvalLine[] = [];
let stopped = false;
let first = true;

for (const task of tasks) {
  for (let attempt = 1; attempt <= K && !stopped; attempt += 1) {
    let rec: RunRecord | null = null;
    for (let retry = 0; retry <= 3; retry += 1) {
      if (!first) await sleep(PAUSE_S);
      first = false;
      rec = attemptOnce(task, attempt);
      if (rec.exit_status !== 'quota') break;
      if (rec.quota === 'daily') {
        logStop({ layer: 'harness', limit: 'квота провайдера (429, добова)', task_id: task.id, detail: `evals: спроба ${attempt}`, next: 'прогін evals зупинено; решта спроб не виконана' });
        console.log(`СТОП: добова квота на ${task.id} спроба ${attempt} — прогін evals зупинено`);
        stopped = true;
        break;
      }
      logStop({ layer: 'task', limit: 'квота провайдера (429, на хвилину)', task_id: task.id, detail: `evals: спроба ${attempt}, повтор ${retry + 1}`, next: 'пауза 65 с і повтор спроби' });
      console.log(`${task.id} спроба ${attempt}: 429 на хвилину — пауза 65 с і повтор`);
      await sleep(65);
    }
    if (stopped || rec === null || rec.exit_status === 'quota') {
      stopped = true;
      break;
    }

    const results = grade({ task, patch: read(rec.artifact_dir, 'patch.diff'), acceptance: rec.acceptance, exitStatus: rec.exit_status });
    const line = {
      task_id: task.id,
      bucket: task.bucket ?? 'new',
      frozen_at: task.frozen_at ?? '',
      attempt,
      sha: SHA,
      model: rec.model,
      pass: attemptPassed(results),
      graders: results,
      duration_s: rec.duration_s,
      input_tokens: rec.input_tokens,
      output_tokens: rec.output_tokens,
      cost_usd_estimate: rec.cost_usd_estimate,
      exit_status: rec.exit_status,
      trace_id: rec.trace_id,
      artifact_dir: rec.artifact_dir,
      at: new Date().toISOString(),
    };
    appendFileSync(LOG, `${JSON.stringify(line)}\n`, 'utf8');
    lines.push(line);
    console.log(`${task.id} [${line.bucket}] спроба ${attempt}/${K}: ${line.pass ? 'PASS' : 'FAIL'} · ${rec.exit_status} · ${results.map((r) => `${r.id}:${r.pass ? '✓' : '✗'}`).join(' ')}`);
  }
  if (stopped) break;
}

console.log(`\nспроб записано: ${lines.length}${stopped ? ' (прогін зупинено квотою — числа неповні)' : ''} · журнал: ${LOG}`);
for (const r of summarize(lines, K)) {
  console.log(`${r.bucket.padEnd(10)} задач ${r.tasks} · pass@${K} ${(r.pass_at_k * 100).toFixed(0)}% · pass^${K} ${(r.pass_pow_k * 100).toFixed(0)}%`);
}
if (stopped) process.exitCode = 3;
