/**
 * Черга фабрики (Лабораторна 3, крок 00): одна задача або всі.
 * Готує git worktree на кожну задачу, запускає виконавця й прибирає дерево після себе.
 *
 *   npx tsx --env-file=.env.local scripts/harness/run-queue.ts docs/lab3/tasks.jsonl --id t-01
 *   npx tsx --env-file=.env.local scripts/harness/run-queue.ts docs/lab3/tasks.jsonl            (усі)
 *   ... --push   — відправити гілку harness/<id>-<мітка> в origin (лише за вашим рішенням)
 *
 * Модель — змінна HARNESS_MODEL (id з `gemini --list-models`), типово gemini-3.5-flash.
 *
 * Крок 03: перед кожною задачею — circuit breaker (src/harness/breaker.ts, стан у .harness/breaker.json);
 * кожне автоматичне зупинення — рядок у docs/lab3/stop-log.jsonl (src/harness/stop.ts).
 * Крок 06: кожен прогін трасується в Langfuse; trace_id — у run.json.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { classify, loadBreaker, mayRun, record, saveBreaker } from '../../src/harness/breaker';
import { logStop } from '../../src/harness/stop';
import { endAgentSpan, startAgentSpan, startTelemetry, tracedCheck, tracedRunner } from '../../src/telemetry/otel';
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
  .replace(/^\uFEFF/, '')
  .split(/\r?\n/)
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Task)
  .filter((t) => onlyId === null || t.id === onlyId);

if (tasks.length === 0) throw new Error(`у ${file} немає задач${onlyId === null ? '' : ` з id ${onlyId}`}`);

const git = (gitArgs: string[], cwd = ROOT): string => execFileSync('git', gitArgs, { cwd, encoding: 'utf8' });
const runner = geminiRunner({ model: MODEL, policy: POLICY, entry: geminiEntry() });

/** Що означає кожен стан виходу як зупинення шару задачі (крок 03). */
const TASK_LIMIT: Record<string, string> = {
  timeout: 'timeout_s (таймаут процесу)',
  turn_limit: 'max_turns → model.maxSessionTurns',
  quota: 'квота провайдера (429)',
};

let breaker = loadBreaker();
const tel = await startTelemetry();

for (const task of tasks) {
  // Шар харнеса: circuit breaker вирішує, чи брати наступну задачу взагалі.
  const gate = mayRun(breaker, new Date());
  if (!gate.allow) {
    logStop({ layer: 'harness', limit: 'circuit breaker', task_id: task.id, detail: gate.why, next: 'задачу не запущено, черга зупинена' });
    console.log(`СТОП: circuit breaker — ${gate.why}`);
    break;
  }
  if (gate.probe) console.log(`circuit breaker half-open: ${task.id} — пробна задача`);

  const stamp = Date.now();
  const branch = `harness/${task.id}-${stamp}`;
  const tree = resolve(ROOT, '..', 'harness-runs', `${task.id}-${stamp}`);
  const link = join(tree, 'node_modules');

  git(['worktree', 'add', '-b', branch, tree, 'main']);
  try {
    // node_modules в робоче дерево не потрапляє (воно в .gitignore), а без нього
    // не запуститься жодна команда приймання. Посилання (junction) — не копія.
    symlinkSync(MODULES, link, 'junction');

    const span = startAgentSpan(tel.tracer, task, MODEL);
    const rec = runTask(task, {
      runner: tracedRunner(tel.tracer, span, MODEL, runner),
      check: tracedCheck(tel.tracer, span),
      agentPath: `gemini-cli ${MODEL}`,
      worktree: tree,
      outDir: 'runs',
      stamp,
      traceId: tel.enabled ? span.spanContext().traceId : undefined,
    });
    endAgentSpan(span, rec);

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

    // Шар задачі: ліміт, що зупинив цю задачу, — у журнал зупинень.
    const limit = TASK_LIMIT[rec.exit_status];
    if (limit !== undefined || rec.budget_exceeded === true) {
      logStop({
        layer: 'task',
        limit: limit ?? 'budget.max_usd (оцінка вартості)',
        task_id: task.id,
        detail: `exit_status=${rec.exit_status}, код ${rec.exit_code}, ${rec.duration_s} с${rec.quota ? `, квота: ${rec.quota}` : ''}${rec.budget_exceeded ? `, оцінка $${rec.cost_usd_estimate} > $${task.budget.max_usd}` : ''} → ${keep.replaceAll('\\', '/')}`,
        next: 'журнал прогону записано; результат передано circuit breaker',
      });
    }

    // Шар харнеса: результат — у брейкер; стан — у файл, щоб наступний прогін його бачив.
    const was = gate.probe ? 'half-open' : 'closed';
    breaker = record(gate.next, classify(rec), new Date());
    saveBreaker(breaker);
    if (breaker.state === 'open') {
      logStop({
        layer: 'harness',
        limit: 'circuit breaker',
        task_id: task.id,
        detail: `${was === 'closed' ? 'closed' : 'half-open'} → open: ${breaker.trip ?? ''}; перепочинок ${breaker.cooldownMin} хв`,
        next: 'решту черги не запущено',
      });
      console.log(`СТОП: circuit breaker відкрито — ${breaker.trip ?? ''}; перепочинок ${breaker.cooldownMin} хв`);
      break;
    }
    if (was !== 'closed' && breaker.state === 'closed') console.log('circuit breaker: пробна задача зелена → closed');
  } finally {
    // СПЕРШУ знімаємо посилання, і лише потім дерево: інакше --force
    // може пройти крізь junction і стерти справжні node_modules.
    if (existsSync(link)) unlinkSync(link);
    git(['worktree', 'remove', tree, '--force']);
    if (!existsSync(MODULES)) throw new Error('УВАГА: node_modules основної теки зникли — зупиняю чергу');
  }
}

await tel.shutdown();