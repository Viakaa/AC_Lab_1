/**
 * Суддя для калібрування (Лабораторна 3, крок 05). Один вимір = один окремий запит.
 * Читає docs/lab3/judge-cases.jsonl (ручна розмітка, закомічена РАНІШЕ за цей прогін),
 * для кожного рядка питає суддю за рубрикою обраної версії й дописує рядок у docs/lab3/verdicts/judge.jsonl.
 *
 *   npx tsx --env-file=.env.local scripts/judge/run-judge.ts v1     — рубрика «до»
 *   npx tsx --env-file=.env.local scripts/judge/run-judge.ts v2     — рубрика «після» ітерації
 *
 * Суддя не порівнює два варіанти, тому позиційного зміщення тут немає; поле order лишається порожнім.
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';

import { judgeCriterion, loadArtifact } from '../harness/verify-task';
import { pickJudge } from '../verify';
import { rubricFor } from '../../src/verify/task-rubric';

interface Case {
  readonly case_id: string;
  readonly artifact: string;
  readonly dimension: string;
}

const version = process.argv[2] ?? 'v1';
const OUT = 'docs/lab3/verdicts/judge.jsonl';
const rubric = rubricFor(version);
const cases = readFileSync('docs/lab3/judge-cases.jsonl', 'utf8')
  .replace(/^\uFEFF/, '')
  .split(/\r?\n/)
  .filter((l) => l.trim() !== '')
  .map((l) => JSON.parse(l) as Case);

const { model, name } = pickJudge();
mkdirSync('docs/lab3/verdicts', { recursive: true });
console.log(`Суддя: ${name} · рубрика ${version} · випадків: ${cases.length}`);

let failed = 0;
for (const c of cases) {
  const criterion = rubric.find((r) => r.id === c.dimension);
  if (criterion === undefined) throw new Error(`у рубриці ${version} немає виміру ${c.dimension}`);
  try {
    const v = await judgeCriterion(model, criterion, loadArtifact(c.artifact));
    const line = { case_id: c.case_id, dimension: c.dimension, verdict: v.verdict, reason: v.reason, model: name, rubric: version, order: '', at: new Date().toISOString() };
    appendFileSync(OUT, `${JSON.stringify(line)}\n`, 'utf8');
    console.log(`${c.case_id} ${c.dimension}: ${v.verdict}`);
  } catch (e) {
    failed += 1;
    console.error(`${c.case_id} ${c.dimension}: суддя не дав вердикту — ${e instanceof Error ? e.message : String(e)}`);
  }
}
console.log(`\nготово; без вердикту: ${failed} · журнал: ${OUT}`);
if (failed > 0) process.exitCode = 2;