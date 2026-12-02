/**
 * Калібрування судді (Лабораторна 3, крок 05). Сира згода + каппа Коена + матриця невідповідностей,
 * окремо на кожен вимір і окремо на робочих та ВІДКЛАДЕНИХ випадках. agreement() — з scripts/kappa.ts (крок 02).
 *
 *   npx tsx scripts/judge/calibrate.ts v1
 *   npx tsx scripts/judge/calibrate.ts v2
 */
import { readFileSync } from 'node:fs';

import { agreement, confusion, LABELS, type Label } from '../kappa';

interface Case { case_id: string; artifact: string; dimension: string; mine: Label; holdout: boolean }
interface Verdict { case_id: string; dimension: string; verdict: Label; model: string; rubric: string; order: string }

export interface Report {
  readonly label: string;
  readonly n: number;
  readonly raw: number;
  readonly expected: number;
  readonly kappa: number;
  readonly matrix: Record<Label, Record<Label, number>>;
}

const key = (c: { case_id: string; dimension: string }): string => `${c.case_id}|${c.dimension}`;

export function report(label: string, subset: readonly Case[], byKey: ReadonlyMap<string, Verdict>): Report | null {
  const paired = subset.filter((c) => byKey.has(key(c)));
  if (paired.length === 0) return null;
  const mine = paired.map((c) => c.mine);
  const judge = paired.map((c) => byKey.get(key(c))?.verdict ?? 'unknown');
  const a = agreement(mine, judge);
  return { label, n: a.n, raw: a.raw, expected: a.expected, kappa: a.kappa, matrix: confusion(mine, judge) };
}

const jsonl = <T,>(p: string): T[] =>
  readFileSync(p, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim() !== '').map((l) => JSON.parse(l) as T);

function main(): void {
  const version = process.argv[2] ?? 'v1';
  const cases = jsonl<Case>('docs/lab3/judge-cases.jsonl');
  const verdicts = jsonl<Verdict>('docs/lab3/verdicts/judge.jsonl').filter((v) => v.rubric === version);
  // останній вердикт на пару (case, вимір) — якщо прогін повторювали
  const byKey = new Map(verdicts.map((v) => [key(v), v]));
  const fmt = (x: number): string => (Number.isNaN(x) ? 'не визначена (усі мітки однакові)' : x.toFixed(3));

  console.log(`Рубрика ${version} · модель: ${[...new Set(verdicts.map((v) => v.model))].join(', ') || '—'} · вердиктів: ${byKey.size} з ${cases.length}\n`);
  console.log('| вимір | набір | n | сира згода | очікувана випадкова | каппа Коена |');
  console.log('|---|---|---|---|---|---|');
  const dims = [...new Set(cases.map((c) => c.dimension))];
  for (const d of ['усі', ...dims]) {
    const ofDim = d === 'усі' ? cases : cases.filter((c) => c.dimension === d);
    for (const [set, sub] of [['усі', ofDim], ['робочі', ofDim.filter((c) => !c.holdout)], ['ВІДКЛАДЕНІ', ofDim.filter((c) => c.holdout)]] as const) {
      const r = report(`${d} · ${set}`, sub, byKey);
      if (r === null) continue;
      console.log(`| ${d} | ${set} | ${r.n} | ${r.raw.toFixed(3)} | ${r.expected.toFixed(3)} | ${fmt(r.kappa)} |`);
    }
  }

  const total = report('усі', cases, byKey);
  if (total !== null) {
    console.log('\nМатриця, усі виміри (рядок — моя розмітка, стовпець — суддя):\n');
    console.log(`|  | ${LABELS.join(' | ')} |`);
    console.log('|---|---|---|---|');
    for (const r of LABELS) console.log(`| ${r} | ${LABELS.map((c) => total.matrix[r][c]).join(' | ')} |`);
    console.log(`\n- пропускає погане (мій fail → суддя pass): ${total.matrix.fail.pass}`);
    console.log(`- марна робота (мій pass → суддя fail): ${total.matrix.pass.fail}`);
  }
  console.log(`\nрозбіжності:`);
  for (const c of cases) {
    const v = byKey.get(key(c));
    if (v !== undefined && v.verdict !== c.mine) console.log(`- ${c.case_id} ${c.dimension}${c.holdout ? ' (відкладений)' : ''}: моя ${c.mine}, суддя ${v.verdict}`);
  }
  console.log(`порядків подання в журналі: ${new Set(verdicts.map((v) => v.order).filter(Boolean)).size} (суддя не порівнює варіанти)`);
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/judge/calibrate.ts')) main();