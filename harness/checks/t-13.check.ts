import { describe, expect, it } from 'vitest';

import { roundTo } from '../../src/metrics';

describe('t-13: roundTo у src/metrics.ts', () => {
  it('округлює до заданої кількості знаків', () => {
    expect(roundTo(0.72222, 3)).toBe(0.722);
    expect(roundTo(0.0005, 3)).toBe(0.001);
    expect(roundTo(12.5, 0)).toBe(13);
  });
});
