// Свідок ланцюга брам (Лабораторна 3, крок 01). Не брама: завжди виходить з кодом 0.
// Збирає вердикти чотирьох брам у gate-record/gate-record.json і, якщо прогін іде
// на гілці харнеса harness/<id>-<мітка>, дописує поле gates у run.json цього прогону.
//
//   node scripts/harness/record-gates.mjs --types success --v-types pass ... --run-url <URL> --ref <гілка> --sha <SHA>
//
// Два джерела вердикту (методичка, крок 01):
//   needs.<job>.result  — ФАКТ: success | failure | cancelled | skipped, видно завжди;
//   needs.<job>.outputs.verdict — ПІДТВЕРДЖЕННЯ: "pass" пише лише крок, що дійшов до кінця.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// verify — верифікатор на іншій моделі (крок 02); поза гілками харнеса він skipped.
export const GATES = ['types', 'lint', 'tests', 'build', 'verify'];

/**
 * @param {string | undefined} result  needs.<job>.result
 * @param {string | undefined} verdict needs.<job>.outputs.verdict
 * @returns {'pass' | 'fail' | 'skipped'}
 */
export function gateVerdict(result, verdict) {
  if (result === 'success') return verdict === 'pass' ? 'pass' : 'fail'; // зелена без підтвердження — не довіряємо
  if (result === 'failure') return 'fail';
  return 'skipped'; // skipped, cancelled або брама взагалі не запускалась
}

/** harness/t-05-1795969389418 → t-05-1795969389418; інша гілка → null. */
export function runDirFromRef(ref) {
  const m = /^harness\/(t-\d{2}-\d+)$/.exec(ref ?? '');
  return m ? m[1] : null;
}

/** @param {string[]} argv */
export function parseArgs(argv) {
  /** @type {Record<string, string>} */
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key?.startsWith('--')) out[key.slice(2)] = argv[i + 1] ?? '';
  }
  return out;
}

/**
 * @param {Record<string, string>} a
 * @param {{ root?: string, outDir?: string, now?: Date }} [o]
 */
export function record(a, o = {}) {
  const root = o.root ?? '.';
  const outDir = o.outDir ?? join(root, 'gate-record');
  /** @type {Record<string, 'pass' | 'fail' | 'skipped'>} */
  const gates = {};
  for (const g of GATES) gates[g] = gateVerdict(a[g], a[`v-${g}`]);

  const runDir = runDirFromRef(a.ref);
  const runJson = runDir === null ? null : join(root, 'docs', 'lab3', 'runs', runDir, 'run.json');
  mkdirSync(outDir, { recursive: true });

  let taskId = null;
  if (runJson !== null && existsSync(runJson)) {
    const run = JSON.parse(readFileSync(runJson, 'utf8'));
    taskId = run.task_id ?? null;
    // поле gates було {} з приміткою «крок 01» — тепер його заповнюють брами
    writeFileSync(join(outDir, 'run.json'), `${JSON.stringify({ ...run, gates }, null, 2)}\n`, 'utf8');
  }

  const rec = {
    at: (o.now ?? new Date()).toISOString(),
    sha: a.sha ?? null,
    ref: a.ref ?? null,
    run_url: a['run-url'] ?? null,
    task_id: taskId,
    run_dir: runDir === null ? null : `docs/lab3/runs/${runDir}`,
    gates,
    raw: Object.fromEntries(GATES.map((g) => [g, { result: a[g] ?? null, verdict: a[`v-${g}`] || null }])),
  };
  writeFileSync(join(outDir, 'gate-record.json'), `${JSON.stringify(rec, null, 2)}\n`, 'utf8');
  return rec;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const rec = record(parseArgs(process.argv.slice(2)));
  console.log(JSON.stringify(rec, null, 2));
}
