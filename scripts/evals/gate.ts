/**
 * Регресійна брама evals (Лабораторна 3, крок 04). Ненульовий код виходу — єдиний спосіб,
 * яким GitHub Actions дізнається, що щось зламалося.
 *
 *   npx tsx scripts/evals/gate.ts                    — порівняти docs/lab3/evals.jsonl з базовим рівнем
 *   npx tsx scripts/evals/gate.ts --write-baseline   — записати базовий рівень (РІВНО раз, окремим комітом)
 *   npx tsx scripts/evals/gate.ts --summary          — лише таблиця pass@k / pass^k
 */
import { readFileSync, writeFileSync } from 'node:fs';

import { compare, summarize, toBaseline, type Baseline, type EvalLine } from './stats';

const K = Number(process.env.EVAL_K ?? 3);
const LOG = process.env.EVAL_LOG ?? 'docs/lab3/evals.jsonl';
const BASE = 'docs/lab3/evals-baseline.json';

const lines: EvalLine[] = readFileSync(LOG, 'utf8')
  .split(/\r?\n/)
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as EvalLine);

if (process.argv.includes('--summary') || process.argv.includes('--write-baseline')) {
  console.log(`| кошик | задач | pass@${K} | pass^${K} | медіана, с | токени (вх/вих) | оцінка вартості |`);
  console.log('|---|---|---|---|---|---|---|');
  for (const r of summarize(lines, K)) {
    console.log(
      `| ${r.bucket} | ${r.tasks} | ${(r.pass_at_k * 100).toFixed(0)}% | ${(r.pass_pow_k * 100).toFixed(0)}% | ${r.median_s.toFixed(1)} | ${r.input_tokens} / ${r.output_tokens} | $${r.cost_usd_estimate.toFixed(4)} |`,
    );
  }
}

if (process.argv.includes('--write-baseline')) {
  const base = toBaseline(lines, K);
  writeFileSync(BASE, `${JSON.stringify(base, null, 2)}\n`, 'utf8');
  console.log(`\nбазовий рівень записано на ${Object.keys(base).length} задач — закомітьте його НАВМИСНО окремим комітом`);
} else if (!process.argv.includes('--summary')) {
  const base = JSON.parse(readFileSync(BASE, 'utf8')) as Baseline;
  const r = compare(lines, base);
  for (const p of r.problems) console.error(p);
  if (r.broke.length > 0) console.error(`РЕГРЕСІЯ на ${r.broke.length} задачах:\n${r.broke.join('\n')}`);
  if (!r.ok) process.exit(1);
  console.log(`регресії немає: перевірено задач regression — ${r.checked}`);
}
