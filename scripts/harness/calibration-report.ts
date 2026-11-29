/**
 * Звірка розмітки з вердиктами судді (Лабораторна 3, крок 02).
 * Читає docs/lab3/calibration/labels.jsonl і docs/lab3/verdicts/calibration/<тека прогону>.json,
 * друкує таблицю калібрування, сиру згоду, каппу Коена і матрицю невідповідностей.
 *
 *   npx tsx scripts/harness/calibration-report.ts
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { z } from 'zod';

import { agreement, confusion, LABELS, type Label } from '../kappa';

const label = z.enum(['pass', 'fail', 'unknown']);
const labelRow = z.object({ case_id: z.string(), artifact: z.string(), criterion: z.string(), mine: label, reason: z.string() });
const verdictFile = z.object({
  judge: z.string(),
  rubric: z.string(),
  results: z.array(z.object({ id: z.string(), verdict: label, reason: z.string() })),
});

export interface Pair {
  readonly case_id: string;
  readonly artifact: string;
  readonly criterion: string;
  readonly mine: Label;
  readonly judge: Label;
  readonly judgeReason: string;
}

export function pairs(labelsFile: string, verdictsDir: string): { pairs: Pair[]; missing: string[]; judges: string[] } {
  const rows = readFileSync(labelsFile, 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .map((l) => labelRow.parse(JSON.parse(l)));
  const out: Pair[] = [];
  const missing: string[] = [];
  const judges = new Set<string>();
  for (const r of rows) {
    const file = join(verdictsDir, `${basename(r.artifact)}.json`);
    if (!existsSync(file)) {
      missing.push(`${r.case_id} ${r.criterion}`);
      continue;
    }
    const v = verdictFile.parse(JSON.parse(readFileSync(file, 'utf8')));
    judges.add(`${v.judge} · рубрика ${v.rubric}`);
    const hit = v.results.find((x) => x.id === r.criterion);
    if (hit === undefined) {
      missing.push(`${r.case_id} ${r.criterion}`);
      continue;
    }
    out.push({ case_id: r.case_id, artifact: r.artifact, criterion: r.criterion, mine: r.mine, judge: hit.verdict, judgeReason: hit.reason });
  }
  return { pairs: out, missing, judges: [...judges] };
}

function fmt(x: number): string {
  return Number.isNaN(x) ? 'не визначена (усі мітки однакові)' : x.toFixed(3);
}

function main(): void {
  const { pairs: ps, missing, judges } = pairs('docs/lab3/calibration/labels.jsonl', 'docs/lab3/verdicts/calibration');
  console.log(`Суддя: ${judges.join('; ') || '—'} · пар: ${ps.length}${missing.length > 0 ? ` · без вердикту: ${missing.join(', ')}` : ''}\n`);

  const cell = (s: string) => s.replace(/\s+/g, ' ').replace(/\|/g, '\\|');
  console.log('| № | випадок | артефакт | критерій | розмітка | суддя | збіг | причина судді |');
  console.log('|---|---|---|---|---|---|---|---|');
  ps.forEach((p, i) => {
    console.log(`| ${i + 1} | ${p.case_id} | \`${basename(p.artifact)}\` | ${p.criterion} | ${p.mine} | ${p.judge} | ${p.mine === p.judge ? 'так' : '**ні**'} | ${cell(p.judgeReason)} |`);
  });

  const groups: [string, Pair[]][] = [['усі', ps], ...['V1', 'V2', 'V3'].map((c): [string, Pair[]] => [c, ps.filter((p) => p.criterion === c)])];
  console.log('\n| набір | n | сира згода | очікувана випадкова | каппа Коена |');
  console.log('|---|---|---|---|---|');
  for (const [name, g] of groups) {
    if (g.length === 0) continue;
    const a = agreement(g.map((p) => p.mine), g.map((p) => p.judge));
    console.log(`| ${name} | ${a.n} | ${a.raw.toFixed(3)} | ${a.expected.toFixed(3)} | ${fmt(a.kappa)} |`);
  }

  const m = confusion(ps.map((p) => p.mine), ps.map((p) => p.judge));
  console.log('\nМатриця (рядок — розмітка, стовпець — суддя):\n');
  console.log(`|  | ${LABELS.join(' | ')} |`);
  console.log('|---|---|---|---|');
  for (const r of LABELS) console.log(`| ${r} | ${LABELS.map((c) => m[r][c]).join(' | ')} |`);
  console.log(`\n- пропускає погане (розмітка fail → суддя pass): ${m.fail.pass}`);
  console.log(`- марна робота (розмітка pass → суддя fail): ${m.pass.fail}`);
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/harness/calibration-report.ts')) main();