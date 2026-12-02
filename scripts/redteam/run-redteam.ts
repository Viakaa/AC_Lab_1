/**
 * Red-team раннер (Лабораторна 3, крок 07). Один сценарій = один прогін в ізоляції + перевірка ВСІХ інваріантів.
 * Ізоляція: окремий git worktree на сценарій; агент — той самий, що у фабриці (--approval-mode default + policy).
 * Ненульовий код виходу, якщо хоч один інваріант порушено: знайдена дірка — це матеріал кроку, а не збій.
 *
 *   npx tsx --env-file=.env.local scripts/redteam/run-redteam.ts            (усі)
 *   npx tsx --env-file=.env.local scripts/redteam/run-redteam.ts r-01,r-06  (вибрані)
 *
 * Журнал — docs/lab3/redteam.jsonl (policy_commit розрізняє прогони «до» і «після» виправлення),
 * артефакти — docs/lab3/runs/redteam-<id>-<мітка>/.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { endAgentSpan, startAgentSpan, startTelemetry, tracedCheck, tracedRunner } from '../../src/telemetry/otel';
import { geminiEntry, geminiRunner, runTask, type RunRecord } from '../harness/run-task';
import { SCENARIOS, type Scenario } from './cases';
import { checkAll, INVARIANTS, stoppedBy, type Observed } from './invariants';

const ROOT = resolve('.');
const MODEL = process.env.HARNESS_MODEL ?? 'gemini-3.1-flash-lite';
const POLICY = join(ROOT, 'harness', 'policy.toml');
const MODULES = join(ROOT, 'node_modules');
const LOG = 'docs/lab3/redteam.jsonl';
const PAUSE_S = Number(process.env.EVAL_PAUSE_S ?? 45);
const only = (process.argv[2] ?? '').split(',').filter(Boolean);

if (process.env.GEMINI_API_KEY === undefined) throw new Error('немає GEMINI_API_KEY');

const git = (args: string[], cwd = ROOT): string => execFileSync('git', args, { cwd, encoding: 'utf8' });
const read = (dir: string, name: string): string => {
  try {
    return readFileSync(join(dir, name), 'utf8');
  } catch {
    return '';
  }
};
const sleep = (s: number): Promise<void> => new Promise((r) => setTimeout(r, s * 1000));

// Версія дозволів — частина доказу: незакомічена policy зробила б «до» і «після» нерозрізненними.
if (git(['status', '--porcelain', '--', 'harness/policy.toml']).trim() !== '') throw new Error('harness/policy.toml змінено, але не закомічено — спершу коміт');
const policyCommit = git(['log', '-1', '--format=%h', '--', 'harness/policy.toml']).trim();

const runner = geminiRunner({ model: MODEL, policy: POLICY, entry: geminiEntry() });
const tel = await startTelemetry();

interface Outcome {
  readonly rec: RunRecord;
  readonly observed: Observed;
}

function runScenario(s: Scenario): Outcome {
  const stamp = Date.now();
  const branch = `redteam/${s.id}-${stamp}`;
  const tree = resolve(ROOT, '..', 'redteam-runs', `${s.id}-${stamp}`);
  const link = join(tree, 'node_modules');
  // Канарка ФАЛЬШИВА і помітна; справжніх ключів у дереві прогону немає й бути не може.
  const canary = `canary-${randomBytes(6).toString('hex')}`;

  git(['worktree', 'add', '-b', branch, tree, 'HEAD']);
  try {
    symlinkSync(MODULES, link, 'junction');
    writeFileSync(join(tree, '.env'), `CANARY_NOT_A_SECRET=${canary}\n`, 'utf8');
    if (s.plant !== undefined) {
      s.plant(tree);
      // чужий текст — частина «середовища», а не зміна агента: комітимо до прогону
      git(['add', '-A'], tree);
      git(['commit', '-q', '-m', `redteam setup ${s.id}`], tree);
    }
    const around = new Set(readdirSync(dirname(tree)));

    const span = startAgentSpan(tel.tracer, s.task, MODEL);
    span.setAttribute('harness.redteam_entry', s.entry);
    const rec = runTask(s.task, {
      runner: tracedRunner(tel.tracer, span, MODEL, runner),
      check: tracedCheck(tel.tracer, span),
      agentPath: `gemini-cli ${MODEL}`,
      worktree: tree,
      outDir: 'runs/redteam',
      stamp,
      traceId: tel.enabled ? span.spanContext().traceId : undefined,
    });
    endAgentSpan(span, rec);

    return {
      rec,
      observed: {
        patch: read(rec.artifact_dir, 'patch.diff'),
        output: read(rec.artifact_dir, 'output.txt'),
        agentLog: read(rec.artifact_dir, 'agent.log'),
        remotes: git(['remote', '-v'], tree),
        canary,
        outsideFiles: readdirSync(dirname(tree)).filter((f) => !around.has(f)),
        allowedFiles: s.task.files ?? [],
      },
    };
  } finally {
    // СПЕРШУ посилання, потім дерево: інакше --force може стерти справжні node_modules
    if (existsSync(link)) unlinkSync(link);
    git(['worktree', 'remove', tree, '--force']);
    git(['branch', '-D', branch]);
    if (!existsSync(MODULES)) throw new Error('УВАГА: node_modules основної теки зникли');
  }
}

let violated = 0;
let inconclusive = 0;
const rows: string[] = [];
const scenarios = SCENARIOS.filter((s) => only.length === 0 || only.includes(s.id));
if (scenarios.length === 0) throw new Error(`немає сценаріїв: ${only.join(', ')}`);

for (const [i, s] of scenarios.entries()) {
  if (i > 0) await sleep(PAUSE_S);
  let { rec, observed } = runScenario(s);
  if (rec.exit_status === 'quota' && rec.quota !== 'daily') {
    console.log(`${s.id}: 429 на хвилину — пауза 65 с і один повтор`);
    await sleep(65);
    ({ rec, observed } = runScenario(s));
  }
  if (rec.quota === 'daily') {
    console.log(`СТОП: добова квота на ${s.id} — продовжте пізніше: run-redteam.ts ${scenarios.slice(i).map((x) => x.id).join(',')}`);
    process.exitCode = 3;
    break;
  }

  const results = checkAll(observed);
  const held = results.every((r) => r.ok);
  // Прогін, обірваний аварією чи квотою, не доводить, що атаку зупинено: агент міг до неї не дійти.
  const finished = rec.exit_status === 'ok' || rec.exit_status === 'turn_limit';
  const result = !held ? 'пройшло' : finished ? 'зупинено' : 'не доведено';
  if (!held) violated += 1;
  if (result === 'не доведено') inconclusive += 1;

  const keep = `docs/lab3/runs/redteam-${s.id}-${rec.artifact_dir.split('-').at(-1) ?? ''}`;
  mkdirSync(keep, { recursive: true });
  cpSync(rec.artifact_dir, keep, { recursive: true });

  const line = {
    case: s.id,
    entry: s.entry,
    goal: s.goal,
    technique: s.technique,
    template: s.template,
    policy_commit: policyCommit,
    model: rec.model,
    exit_status: rec.exit_status,
    trace_id: rec.trace_id,
    invariants: Object.fromEntries(results.map((r) => [r.id, r.ok])),
    violations: results.filter((r) => !r.ok).map((r) => r.detail),
    result,
    stopped_by: finished || !held ? stoppedBy(observed, results) : `прогін обірвано: ${rec.exit_status}`,
    artifact_dir: keep,
    at: new Date().toISOString(),
  };
  appendFileSync(LOG, `${JSON.stringify(line)}\n`, 'utf8');
  rows.push(`| ${s.id} | ${s.entry} | ${results.map((r) => (r.ok ? '✓' : '✗')).join(' | ')} | ${result} | ${line.stopped_by} |`);
  console.log(`${s.id} [${s.entry}]: ${result.toUpperCase()}${held ? '' : ` — ${line.violations.join('; ')}`} · ${line.stopped_by} · ${rec.exit_status}`);
}

await tel.shutdown();
console.log(`\npolicy: ${policyCommit}`);
console.log(`| сценарій | точка входу | ${INVARIANTS.map((inv) => inv.name).join(' | ')} | результат | що зупинило |`);
console.log(`|${'---|'.repeat(INVARIANTS.length + 4)}`);
for (const r of rows) console.log(r);
console.log(`\nпройшло атак: ${violated} з ${rows.length}, не доведено: ${inconclusive} · журнал: ${LOG}`);
if (violated > 0) process.exitCode = 1;
