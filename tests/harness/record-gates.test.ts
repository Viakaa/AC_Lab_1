import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { gateVerdict, parseArgs, record, runDirFromRef } from '../../scripts/harness/record-gates.mjs';

const dirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'gates-test-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('gateVerdict: факт із result, підтвердження з verdict', () => {
  it('success + verdict=pass → pass', () => {
    expect(gateVerdict('success', 'pass')).toBe('pass');
  });
  it('success без verdict → fail: брама «позеленіла» не дійшовши до кінця', () => {
    expect(gateVerdict('success', '')).toBe('fail');
  });
  it('failure → fail, навіть якщо verdict порожній', () => {
    expect(gateVerdict('failure', '')).toBe('fail');
  });
  it('skipped і cancelled → skipped', () => {
    expect(gateVerdict('skipped', '')).toBe('skipped');
    expect(gateVerdict('cancelled', '')).toBe('skipped');
  });
});

describe('runDirFromRef', () => {
  it('гілка харнеса → тека прогону', () => {
    expect(runDirFromRef('harness/t-05-1795969389418')).toBe('t-05-1795969389418');
  });
  it('main і гілка навмисного падіння → null', () => {
    expect(runDirFromRef('main')).toBeNull();
    expect(runDirFromRef('harness/red-2026-11-29')).toBeNull();
  });
});

describe('record', () => {
  const red = parseArgs([
    '--types', 'failure', '--v-types', '',
    '--lint', 'skipped', '--v-lint', '',
    '--tests', 'skipped', '--v-tests', '',
    '--build', 'skipped', '--v-build', '',
    '--ref', 'harness/red-2026-11-29', '--sha', 'abc', '--run-url', 'https://example.test/run/1',
  ]);

  it('червоний прогін: fail на types, решта skipped; run.json немає — task_id null', () => {
    const root = tmp();
    const rec = record(red, { root, now: new Date('2026-11-29T00:00:00Z') });
    expect(rec.gates).toEqual({ types: 'fail', lint: 'skipped', tests: 'skipped', build: 'skipped', verify: 'skipped' });    expect(rec.task_id).toBeNull();
    const saved = JSON.parse(readFileSync(join(root, 'gate-record', 'gate-record.json'), 'utf8')) as { gates: unknown };
    expect(saved.gates).toEqual(rec.gates);
  });

  it('гілка харнеса: поле gates дописано в run.json того самого прогону', () => {
    const root = tmp();
    const runDir = join(root, 'docs', 'lab3', 'runs', 't-07-1');
    mkdirSync(runDir, { recursive: true });
    writeFileSync(join(runDir, 'run.json'), JSON.stringify({ task_id: 't-07', gates: {} }));
    const green = parseArgs([
      '--types', 'success', '--v-types', 'pass', '--lint', 'success', '--v-lint', 'pass',
      '--tests', 'success', '--v-tests', 'pass', '--build', 'success', '--v-build', 'pass',
      '--verify', 'success', '--v-verify', 'pass',
      '--ref', 'harness/t-07-1',
    ]);
    const rec = record(green, { root });
    expect(rec.task_id).toBe('t-07');
    const run = JSON.parse(readFileSync(join(root, 'gate-record', 'run.json'), 'utf8')) as { task_id: string; gates: unknown };
    expect(run.task_id).toBe('t-07');
    expect(run.gates).toEqual({ types: 'pass', lint: 'pass', tests: 'pass', build: 'pass', verify: 'pass' });
    });
});
