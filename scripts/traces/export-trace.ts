/**
 * Знімок і текстова витяжка траси з Langfuse (Лабораторна 3, крок 06).
 * Для кожного trace_id пише в docs/lab3/traces/:
 *   <дата>-<trace_id>.json — знімок траси з публічного API Langfuse (без полів input/output);
 *   <дата>-<trace_id>.md   — дерево спанів: назва, тривалість, ключові атрибути gen_ai.* / harness.* / error.type.
 *
 *   npx tsx --env-file=.env.local scripts/traces/export-trace.ts <trace_id> [<trace_id> …]
 *   npx tsx --env-file=.env.local scripts/traces/export-trace.ts --failed docs/lab3/runs   — усі невдалі прогони з trace_id
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

const OUT = 'docs/lab3/traces';
const base = (process.env.LANGFUSE_BASE_URL ?? process.env.LANGFUSE_BASEURL ?? 'https://cloud.langfuse.com').replace(/\/$/, '');

/** Ключі читаються лише під час запуску, а не під час імпорту — тести модуля обходяться без них. */
function authHeader(): string {
  const pk = process.env.LANGFUSE_PUBLIC_KEY;
  const sk = process.env.LANGFUSE_SECRET_KEY;
  if (!pk || !sk) throw new Error('немає LANGFUSE_PUBLIC_KEY / LANGFUSE_SECRET_KEY — запускайте з --env-file=.env.local');
  return `Basic ${Buffer.from(`${pk}:${sk}`).toString('base64')}`;
}

const observation = z.object({
  id: z.string(),
  name: z.string().nullable().optional(),
  type: z.string().optional(),
  startTime: z.string(),
  endTime: z.string().nullable().optional(),
  parentObservationId: z.string().nullable().optional(),
  level: z.string().optional(),
  statusMessage: z.string().nullable().optional(),
  metadata: z.unknown().optional(),
});
const traceSchema = z.object({
  id: z.string(),
  name: z.string().nullable().optional(),
  timestamp: z.string(),
  observations: z.array(observation),
});
type Obs = z.infer<typeof observation>;

/** Пласкі пари ключ → значення з metadata: Langfuse кладе атрибути OTel усередину metadata. */
export function flatAttributes(meta: unknown, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  if (meta === null || typeof meta !== 'object') return out;
  for (const [k, v] of Object.entries(meta as Record<string, unknown>)) {
    const key = prefix === '' ? k : `${prefix}.${k}`;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) Object.assign(out, flatAttributes(v, key));
    else out[key] = Array.isArray(v) ? v.join(',') : String(v);
  }
  return out;
}

const KEEP = /(gen_ai\.(operation\.name|request\.model|response\.model|usage\.(input|output)_tokens|response\.finish_reasons|tool\.name|agent\.name)|harness\.|error\.type)/;

export function renderTree(observations: readonly Obs[]): string {
  const children = new Map<string | null, Obs[]>();
  for (const o of observations) {
    const p = o.parentObservationId ?? null;
    children.set(p, [...(children.get(p) ?? []), o]);
  }
  for (const list of children.values()) list.sort((a, b) => a.startTime.localeCompare(b.startTime));
  const ids = new Set(observations.map((o) => o.id));
  const roots = observations.filter((o) => o.parentObservationId == null || !ids.has(o.parentObservationId));
  const lines: string[] = [];
  const walk = (o: Obs, depth: number): void => {
    const ms = o.endTime ? Date.parse(o.endTime) - Date.parse(o.startTime) : NaN;
    const attrs = Object.entries(flatAttributes(o.metadata))
      .filter(([k]) => KEEP.test(k))
      .map(([k, v]) => `${k.replace(/^attributes\./, '')}=${v}`);
    lines.push(`${'  '.repeat(depth)}- **${o.name ?? o.type ?? o.id}** · ${Number.isNaN(ms) ? '?' : `${ms} мс`}${o.level && o.level !== 'DEFAULT' ? ` · level=${o.level}` : ''}${attrs.length ? ` · ${attrs.join(' · ')}` : ''}`);
    for (const c of children.get(o.id) ?? []) walk(c, depth + 1);
  };
  for (const r of roots.sort((a, b) => a.startTime.localeCompare(b.startTime))) walk(r, 0);
  return lines.join('\n');
}

async function exportOne(traceId: string, note: string): Promise<void> {
  const res = await fetch(`${base}/api/public/traces/${traceId}`, { headers: { Authorization: authHeader() }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) {
    console.error(`${traceId}: HTTP ${res.status} — траса ще не дійшла або id хибний`);
    return;
  }
  const raw: unknown = await res.json();
  const t = traceSchema.parse(raw);
  // Вміст у трасу не писався (recordInputs/recordOutputs = false); про всяк випадок прибираємо й тут.
  const strip = (x: unknown): unknown => {
    if (x === null || typeof x !== 'object') return x;
    if (Array.isArray(x)) return x.map(strip);
    return Object.fromEntries(Object.entries(x as Record<string, unknown>).filter(([k]) => k !== 'input' && k !== 'output').map(([k, v]) => [k, strip(v)]));
  };
  const date = t.timestamp.slice(0, 10);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `${date}-${traceId}.json`), `${JSON.stringify(strip(raw), null, 2)}\n`, 'utf8');
  const md = [
    `# Траса ${traceId}`,
    '',
    `- Дата: ${t.timestamp} · назва: ${t.name ?? '—'} · спанів: ${t.observations.length}`,
    `- Langfuse: ${base}/trace/${traceId}`,
    note ? `- Прогін: ${note}` : '',
    '',
    '## Дерево спанів',
    '',
    renderTree(t.observations),
    '',
  ].filter((l) => l !== '').join('\n');
  writeFileSync(join(OUT, `${date}-${traceId}.md`), `${md}\n`, 'utf8');
  console.log(`${traceId}: ${t.observations.length} спанів → ${OUT}/${date}-${traceId}.{json,md}`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const jobs: { id: string; note: string }[] = [];
  const failedAt = args.indexOf('--failed');
  if (failedAt >= 0) {
    const dir = args[failedAt + 1] ?? 'docs/lab3/runs';
    for (const d of readdirSync(dir)) {
      const file = join(dir, d, 'run.json');
      if (!existsSync(file)) continue;
      const r = JSON.parse(readFileSync(file, 'utf8')) as { trace_id: string | null; exit_status: string; acceptance_passed: boolean; task_id: string };
      const failed = !(r.acceptance_passed && (r.exit_status === 'ok' || r.exit_status === 'turn_limit'));
      if (r.trace_id && failed) jobs.push({ id: r.trace_id, note: `${join(dir, d).replaceAll('\\', '/')} (${r.task_id}, ${r.exit_status})` });
    }
  } else {
    for (const a of args) jobs.push({ id: a, note: '' });
  }
  if (jobs.length === 0) throw new Error('немає trace_id: передайте їх аргументами або --failed <тека прогонів>');
  for (const j of jobs) await exportOne(j.id, j.note);
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/traces/export-trace.ts')) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  });
}