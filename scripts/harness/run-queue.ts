/**
 * Черга фабрики (Лабораторна 3, крок 00): одна задача або всі.
 * Готує git worktree на кожну задачу, запускає виконавця й прибирає дерево після себе.
 *
 *   npx tsx --env-file=.env.local scripts/harness/run-queue.ts docs/lab3/tasks.jsonl --id t-01
 *   npx tsx --env-file=.env.local scripts/harness/run-queue.ts docs/lab3/tasks.jsonl            (усі)
 *   ... --push   — відправити гілку harness/<id>-<мітка> в origin (лише за вашим рішенням)
 *
 * Модель — змінна HARNESS_MODEL (id з `gemini --list-models`), типово gemini-3.5-flash.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { geminiEntry, geminiRunner, runTask, type RunRecord, type Task } from './run-task';

const args = process.argv.slice(2);
const idAt = args.indexOf('--id');
const onlyId = idAt >= 0 ? (args[idAt + 1] ?? null) : null;
const file = args.find((a, i) => !a.startsWith('--') && (idAt < 0 || i !== idAt + 1)) ?? 'docs/lab3/tasks.jsonl';
const push = args.includes('--push');

const ROOT = resolve('.');
const MODEL = process.env.HARNESS_MODEL ?? 'gemini-3.5-flash';
const POLICY = join(ROOT, 'harness', 'policy.toml');
const MODULES = join(ROOT, 'node_modules');

if (process.env.GEMINI_API_KEY === undefined) throw new Error('немає GEMINI_API_KEY: запускайте з --env-file=.env.local');
if (!existsSync(POLICY)) throw new Error(`немає policy-файлу ${POLICY}`);

const tasks: Task[] = readFileSync(file, 'utf8')
  .replace(/^﻿/, '')
  .split(/\r?\n/)
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Task)
  .filter((t) => onlyId === null || t.id === onlyId);

if (tasks.length === 0) throw new Error(`у ${file} немає задач${onlyId === null ? '' : ` з id ${onlyId}`}`);

const git = (gitArgs: string[], cwd = ROOT): string => execFileSync('git', gitArgs, { cwd, encoding: 'utf8' });
const runner = geminiRunner({ model: MODEL, policy: POLICY, entry: geminiEntry() });

for (const task of tasks) {
  const stamp = Date.now();
  const branch = `harness/${task.id}-${stamp}`;
  const tree = resolve(ROOT, '..', 'harness-runs', `${task.id}-${stamp}`);
  const link = join(tree, 'node_modules');

  git(['worktree', 'add', '-b', branch, tree, 'main']);
  try {
    // node_modules в робоче дерево не потрапляє (воно в .gitignore), а без нього
    // не запуститься жодна команда приймання. Посилання (junction) — не копія.
    symlinkSync(MODULES, link, 'junction');

    const rec = runTask(task, {
      runner,
      agentPath: `gemini-cli ${MODEL}`,
      worktree: tree,
      outDir: 'runs',
      stamp,
    });

    // артефакт — у репозиторій; сира runs/ лишається в .gitignore
    const keep = join('docs', 'lab3', 'runs', `${task.id}-${stamp}`);
    mkdirSync(keep, { recursive: true });
    cpSync(rec.artifact_dir, keep, { recursive: true });
    // Журнал у копії має вказувати на саму копію: саме вона йде в репозиторій як доказ.
    const kept: RunRecord = { ...rec, artifact_dir: keep.replaceAll('\\', '/') };
    writeFileSync(join(keep, 'run.json'), `${JSON.stringify(kept, null, 2)}\n`, 'utf8');

    // На гілку агента йдуть його зміни І той самий артефакт: брами кроку 01 у CI
    // знаходять run.json за назвою гілки й дописують у нього поле gates.
    cpSync(keep, join(tree, keep), { recursive: true });
    git(['add', '-A'], tree);
    git(['commit', '-m', `harness: ${task.id}`], tree);
    if (push) git(['push', '-u', 'origin', branch], tree);

    console.log(`${task.id}: ${rec.exit_status} (код ${rec.exit_code}), acceptance ${rec.acceptance_passed ? 'pass' : 'fail'}, ${rec.duration_s} с → ${keep}`);
  } finally {
    // СПЕРШУ знімаємо посилання, і лише потім дерево: інакше --force
    // може пройти крізь junction і стерти справжні node_modules.
    if (existsSync(link)) unlinkSync(link);
    git(['worktree', 'remove', tree, '--force']);
    if (!existsSync(MODULES)) throw new Error('УВАГА: node_modules основної теки зникли — зупиняю чергу');
  }
}
