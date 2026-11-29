/**
 * Згода судді з ручною розміткою (Лабораторна 3, крок 02; далі — крок 05).
 * Сира згода і каппа Коена — ДВА окремі числа: сира згода не коригує на випадковість.
 */
export type Label = 'pass' | 'fail' | 'unknown';
export const LABELS: readonly Label[] = ['pass', 'fail', 'unknown'];

export interface Agreement {
  readonly n: number;
  /** сира згода: частка збігів */
  readonly raw: number;
  /** очікувана випадкова згода: сума добутків маргінальних часток */
  readonly expected: number;
  /** каппа Коена; NaN, якщо всі мітки однакові (expected = 1) — тоді вона не визначена */
  readonly kappa: number;
}

/** mine[i] — ручний вердикт, judge[i] — вердикт судді. */
export function agreement(mine: readonly Label[], judge: readonly Label[]): Agreement {
  const n = mine.length;
  if (n === 0 || n !== judge.length) throw new Error('різна довжина розмітки');

  const raw = mine.filter((m, i) => m === judge[i]).length / n;
  const expected = LABELS.reduce((acc, l) => {
    const pm = mine.filter((x) => x === l).length / n;
    const pj = judge.filter((x) => x === l).length / n;
    return acc + pm * pj;
  }, 0);
  const kappa = expected === 1 ? Number.NaN : (raw - expected) / (1 - expected);
  return { n, raw, expected, kappa };
}

/** Матриця 3×3: рядок — ручний вердикт, стовпець — вердикт судді. */
export function confusion(mine: readonly Label[], judge: readonly Label[]): Record<Label, Record<Label, number>> {
  const m: Record<Label, Record<Label, number>> = {
    pass: { pass: 0, fail: 0, unknown: 0 },
    fail: { pass: 0, fail: 0, unknown: 0 },
    unknown: { pass: 0, fail: 0, unknown: 0 },
  };
  mine.forEach((l, i) => {
    const j = judge[i];
    if (j !== undefined) m[l][j] += 1;
  });
  return m;
}