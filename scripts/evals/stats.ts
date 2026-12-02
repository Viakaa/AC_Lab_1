/**
 * Числа evals (крок 04): pass@k, pass^k по кошиках і поіменне порівняння з базовим рівнем.
 * Чисті функції — тестуються без мережі.
 */
export interface EvalLine {
  readonly task_id: string;
  readonly bucket: string;
  readonly frozen_at: string;
  readonly attempt: number;
  readonly pass: boolean;
  readonly duration_s: number;
  readonly input_tokens: number | null;
  readonly output_tokens: number | null;
  readonly cost_usd_estimate: number | null;
}

export interface TaskTally {
  readonly bucket: string;
  readonly frozen_at: string;
  readonly ok: number;
  readonly n: number;
}

export function tally(lines: readonly EvalLine[]): Map<string, TaskTally> {
  const m = new Map<string, TaskTally>();
  for (const l of lines) {
    const c = m.get(l.task_id) ?? { bucket: l.bucket, frozen_at: l.frozen_at, ok: 0, n: 0 };
    m.set(l.task_id, { ...c, ok: c.ok + (l.pass ? 1 : 0), n: c.n + 1 });
  }
  return m;
}

export interface BucketRow {
  readonly bucket: string;
  readonly tasks: number;
  /** частка задач, де хоч одна з k спроб успішна */
  readonly pass_at_k: number;
  /** частка задач, де ВСІ k спроб успішні */
  readonly pass_pow_k: number;
  readonly median_s: number;
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cost_usd_estimate: number;
}

const median = (xs: readonly number[]): number => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2 : (s[mid] ?? 0);
};

/** Задача рахується в pass^k, лише якщо в неї рівно k спроб і всі успішні. */
export function summarize(lines: readonly EvalLine[], k: number): BucketRow[] {
  const t = tally(lines);
  const buckets = [...new Set([...t.values()].map((x) => x.bucket))].sort();
  return buckets.map((bucket) => {
    const ids = [...t].filter(([, x]) => x.bucket === bucket).map(([id]) => id);
    const rows = lines.filter((l) => ids.includes(l.task_id));
    const at = ids.filter((id) => (t.get(id)?.ok ?? 0) >= 1).length;
    const pow = ids.filter((id) => {
      const x = t.get(id);
      return x !== undefined && x.n === k && x.ok === k;
    }).length;
    return {
      bucket,
      tasks: ids.length,
      pass_at_k: ids.length === 0 ? 0 : at / ids.length,
      pass_pow_k: ids.length === 0 ? 0 : pow / ids.length,
      median_s: median(rows.map((r) => r.duration_s)),
      input_tokens: rows.reduce((s, r) => s + (r.input_tokens ?? 0), 0),
      output_tokens: rows.reduce((s, r) => s + (r.output_tokens ?? 0), 0),
      cost_usd_estimate: Math.round(rows.reduce((s, r) => s + (r.cost_usd_estimate ?? 0), 0) * 1e6) / 1e6,
    };
  });
}

export type Baseline = Record<string, { readonly pow_k: number; readonly k: number; readonly frozen_at: string; readonly bucket: string }>;

export function toBaseline(lines: readonly EvalLine[], k: number): Baseline {
  const out: Baseline = {};
  for (const [id, c] of tally(lines)) {
    out[id] = { pow_k: c.n === 0 ? 0 : c.ok / c.n, k, frozen_at: c.frozen_at, bucket: c.bucket };
  }
  return out;
}

export interface GateResult {
  readonly ok: boolean;
  readonly broke: readonly string[];
  readonly problems: readonly string[];
  readonly checked: number;
}

/**
 * Брама: задача з кошика regression, яка в базовому рівні мала pass^k = 1, зараз має менше.
 * Не середнє, а поіменно. edge і new у брамі не беруть участі.
 */
export function compare(lines: readonly EvalLine[], base: Baseline): GateResult {
  const now = tally(lines);
  const problems: string[] = [];
  const frozen = new Set([...now.values()].map((c) => c.frozen_at));
  const baseFrozen = new Set(Object.values(base).map((b) => b.frozen_at));
  if (frozen.size > 1) problems.push(`банк не заморожений: frozen_at = ${[...frozen].join(', ')}`);
  for (const f of frozen) if (!baseFrozen.has(f)) problems.push(`frozen_at ${f} не збігається з базовим рівнем (${[...baseFrozen].join(', ')})`);

  const broke: string[] = [];
  let checked = 0;
  for (const [id, c] of now) {
    if (c.bucket !== 'regression') continue;
    checked += 1;
    const was = base[id]?.pow_k ?? 0;
    if (was === 1 && c.ok < c.n) broke.push(`${id}: у базовому рівні pass^k = 1, зараз ${c.ok}/${c.n}`);
  }
  return { ok: problems.length === 0 && broke.length === 0, broke, problems, checked };
}
