/**
 * Circuit breaker харнеса (Лабораторна 3, крок 03) — шар над окремою задачею.
 * Стани за Fowler «CircuitBreaker» (2014): closed — пропускаємо; open — нічого не запускаємо;
 * half-open — рівно одна пробна задача. Патерн про виклики віддалених служб; застосування до
 * агентного циклу — моє рішення за аналогією, первинного вендорського джерела немає.
 *
 * Стан живе у файлі .harness/breaker.json, а не в змінній процесу: інакше кожен прогін
 * починався б closed і брейкер не спрацював би ніколи. Функції тут чисті, час передається ззовні.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { z } from 'zod';

export const BREAKER_FILE = '.harness/breaker.json';

/** Умови спрацювання — мої, під мою фабрику (обґрунтування — docs/lab3/stop.md). */
export const BREAKER_POLICY = {
  /** стільки невдач поспіль — і брейкер відкривається (відсутність прогресу) */
  failThreshold: 3,
  /** перепочинок після звичайного відкриття, хв */
  cooldownMin: 30,
  /** 429 «на хвилину»: Gemini сам підказує «retry in ~55s» — чекаємо 2 хв */
  perMinuteQuotaCooldownMin: 2,
  /** 429 «добова квота»: раніше ніж за добу пробувати марно */
  dailyQuotaCooldownMin: 24 * 60,
  /** після невдалої пробної задачі перепочинок подвоюється, але не довше за цей */
  maxCooldownMin: 24 * 60,
} as const;

const breakerSchema = z.object({
  state: z.enum(['closed', 'open', 'half-open']),
  fails: z.number().int().min(0),
  openedAt: z.string().nullable(),
  cooldownMin: z.number().min(0),
  trip: z.string().nullable(),
});
export type Breaker = z.infer<typeof breakerSchema>;

export const CLOSED: Breaker = { state: 'closed', fails: 0, openedAt: null, cooldownMin: 0, trip: null };

/** Результат однієї задачі очима брейкера. */
export interface Outcome {
  readonly ok: boolean;
  /** чому невдача; null для ok */
  readonly trip: string | null;
  /** відкрити одразу, не чекаючи порогу (квота, перевищений бюджет) */
  readonly immediate: boolean;
  /** перепочинок для цієї причини, хв; null — типовий */
  readonly cooldownMin: number | null;
}

/** Мінімум полів run.json, потрібних брейкеру. */
export interface RunFacts {
  readonly task_id: string;
  readonly exit_status: string;
  readonly acceptance_passed: boolean;
  readonly quota: 'daily' | 'per_minute' | null;
  readonly budget_exceeded: boolean | null;
}

/**
 * Успіх = acceptance зелений І агент завершився сам або на ліміті ходів.
 * Таймаут із «зеленим» acceptance (t-08: нічого не змінено, бо агент не працював) — НЕ успіх.
 */
export function classify(r: RunFacts): Outcome {
  if (r.exit_status === 'quota') {
    const daily = r.quota === 'daily';
    return {
      ok: false,
      trip: `quota 429 (${daily ? 'добова' : 'на хвилину'}) на ${r.task_id}`,
      immediate: true,
      cooldownMin: daily ? BREAKER_POLICY.dailyQuotaCooldownMin : BREAKER_POLICY.perMinuteQuotaCooldownMin,
    };
  }
  if (r.budget_exceeded === true) {
    return { ok: false, trip: `оцінка вартості вище budget.max_usd на ${r.task_id}`, immediate: true, cooldownMin: null };
  }
  const ok = r.acceptance_passed && (r.exit_status === 'ok' || r.exit_status === 'turn_limit');
  if (ok) return { ok: true, trip: null, immediate: false, cooldownMin: null };
  return {
    ok: false,
    trip: `${r.exit_status}${r.acceptance_passed ? '' : ', acceptance fail'} на ${r.task_id}`,
    immediate: false,
    cooldownMin: null,
  };
}

export interface Gate {
  readonly allow: boolean;
  /** true — це пробна задача стану half-open */
  readonly probe: boolean;
  readonly why: string;
  readonly next: Breaker;
}

/** Чи можна взяти наступну задачу з черги. */
export function mayRun(b: Breaker, now: Date): Gate {
  if (b.state === 'closed') return { allow: true, probe: false, why: 'closed', next: b };
  // half-open у файлі означає: пробну задачу видали, а результат не записано (прогін обірвався).
  // Тоді діємо як для open — інакше брейкер застряг би в half-open назавжди.
  const waitedMin = (now.getTime() - Date.parse(b.openedAt ?? now.toISOString())) / 60_000;
  if (waitedMin < b.cooldownMin) {
    const left = Math.ceil(b.cooldownMin - waitedMin);
    return { allow: false, probe: false, why: `open: ${b.trip ?? ''}; до пробної задачі ще ${left} хв`, next: b };
  }
  return { allow: true, probe: true, why: 'half-open: рівно одна пробна задача', next: { ...b, state: 'half-open' } };
}

/** Записати результат задачі й повернути новий стан. */
export function record(b: Breaker, o: Outcome, now: Date): Breaker {
  if (o.ok) return CLOSED;
  const fails = b.fails + 1;
  const open = (state: Breaker['state'], cooldownMin: number): Breaker => ({
    state,
    fails,
    openedAt: now.toISOString(),
    cooldownMin,
    trip: o.trip,
  });
  if (b.state === 'half-open') {
    // пробна задача червона — знову open, з довшим перепочинком
    const base = o.cooldownMin ?? Math.max(b.cooldownMin, BREAKER_POLICY.cooldownMin);
    return open('open', Math.min(Math.max(base, b.cooldownMin * 2), BREAKER_POLICY.maxCooldownMin));
  }
  if (o.immediate) return open('open', o.cooldownMin ?? BREAKER_POLICY.cooldownMin);
  if (fails >= BREAKER_POLICY.failThreshold) return open('open', BREAKER_POLICY.cooldownMin);
  return { ...b, fails, trip: o.trip };
}

export function loadBreaker(file: string = BREAKER_FILE): Breaker {
  if (!existsSync(file)) return CLOSED;
  return breakerSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

export function saveBreaker(b: Breaker, file: string = BREAKER_FILE): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(b, null, 2)}\n`, 'utf8');
}