import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  BREAKER_POLICY,
  CLOSED,
  classify,
  loadBreaker,
  mayRun,
  record,
  saveBreaker,
  type Outcome,
  type RunFacts,
} from '../../src/harness/breaker';

const t0 = new Date('2026-11-30T10:00:00Z');
const at = (min: number): Date => new Date(t0.getTime() + min * 60_000);

const fail: Outcome = { ok: false, trip: 'agent_failed на t-01', immediate: false, cooldownMin: null };
const ok: Outcome = { ok: true, trip: null, immediate: false, cooldownMin: null };
const facts = (over: Partial<RunFacts>): RunFacts => ({
  task_id: 't-01',
  exit_status: 'ok',
  acceptance_passed: true,
  quota: null,
  budget_exceeded: false,
  ...over,
});

describe('classify: що брейкер вважає успіхом', () => {
  it('ok або turn_limit із зеленим acceptance — успіх', () => {
    expect(classify(facts({})).ok).toBe(true);
    expect(classify(facts({ exit_status: 'turn_limit' })).ok).toBe(true);
  });
  it('таймаут із «зеленим» acceptance — НЕ успіх (агент нічого не зробив)', () => {
    expect(classify(facts({ exit_status: 'timeout' })).ok).toBe(false);
  });
  it('429 на хвилину — відкрити одразу, перепочинок 2 хв', () => {
    const o = classify(facts({ exit_status: 'quota', quota: 'per_minute', acceptance_passed: false }));
    expect(o).toMatchObject({ ok: false, immediate: true, cooldownMin: BREAKER_POLICY.perMinuteQuotaCooldownMin });
  });
  it('добова квота — перепочинок добу', () => {
    const o = classify(facts({ exit_status: 'quota', quota: 'daily', acceptance_passed: false }));
    expect(o.cooldownMin).toBe(BREAKER_POLICY.dailyQuotaCooldownMin);
  });
  it('оцінка вартості вище бюджету — відкрити одразу', () => {
    expect(classify(facts({ budget_exceeded: true })).immediate).toBe(true);
  });
});

describe('стани closed → open → half-open → closed/open', () => {
  it(`${BREAKER_POLICY.failThreshold} невдачі поспіль відкривають брейкер, менше — ні`, () => {
    let b = CLOSED;
    for (let i = 1; i < BREAKER_POLICY.failThreshold; i++) b = record(b, fail, t0);
    expect(b.state).toBe('closed');
    b = record(b, fail, t0);
    expect(b).toMatchObject({ state: 'open', cooldownMin: BREAKER_POLICY.cooldownMin, trip: fail.trip });
  });

  it('успіх обнуляє лічильник невдач', () => {
    const b = record(record(CLOSED, fail, t0), ok, t0);
    expect(b).toEqual(CLOSED);
  });

  it('квота відкриває з першого разу', () => {
    const b = record(CLOSED, classify(facts({ exit_status: 'quota', quota: 'per_minute' })), t0);
    expect(b.state).toBe('open');
  });

  it('open: під час перепочинку задачу не видає, після — рівно одна пробна', () => {
    const open = record(CLOSED, { ...fail, immediate: true, cooldownMin: 30 }, t0);
    expect(mayRun(open, at(10)).allow).toBe(false);
    const gate = mayRun(open, at(31));
    expect(gate).toMatchObject({ allow: true, probe: true });
    expect(gate.next.state).toBe('half-open');
  });

  it('пробна задача зелена → closed', () => {
    const half = mayRun(record(CLOSED, { ...fail, immediate: true, cooldownMin: 30 }, t0), at(31)).next;
    expect(record(half, ok, at(32))).toEqual(CLOSED);
  });

  it('пробна задача червона → знову open із довшим перепочинком', () => {
    const half = mayRun(record(CLOSED, { ...fail, immediate: true, cooldownMin: 30 }, t0), at(31)).next;
    const again = record(half, fail, at(32));
    expect(again.state).toBe('open');
    expect(again.cooldownMin).toBe(60);
  });

  it('half-open у файлі (прогін обірвався) не застрягає: після перепочинку — нова пробна', () => {
    const stuck = { ...record(CLOSED, { ...fail, immediate: true, cooldownMin: 30 }, t0), state: 'half-open' as const };
    expect(mayRun(stuck, at(31)).allow).toBe(true);
  });
});

describe('стан між прогонами', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('файлу немає — closed; записаний стан читається назад', () => {
    const d = mkdtempSync(join(tmpdir(), 'breaker-'));
    dirs.push(d);
    const file = join(d, '.harness', 'breaker.json');
    expect(loadBreaker(file)).toEqual(CLOSED);
    const open = record(CLOSED, { ...fail, immediate: true, cooldownMin: 2 }, t0);
    saveBreaker(open, file);
    expect(loadBreaker(file)).toEqual(open);
  });
});