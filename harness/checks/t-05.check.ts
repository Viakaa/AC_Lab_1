import { describe, expect, it } from 'vitest';

import { median } from '../../src/metrics';

describe('t-05: median у src/metrics.ts', () => {
  it('непарна кількість — середній елемент після сортування', () => {
    expect(median([3, 1, 2])).toBe(2);
  });
  it('парна кількість — середнє двох середніх', () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
  it('вхідний масив не змінюється', () => {
    const xs = [3, 1, 2];
    median(xs);
    expect(xs).toEqual([3, 1, 2]);
  });
  it('порожній перелік — RangeError, як у mean', () => {
    expect(() => median([])).toThrow(RangeError);
  });
});