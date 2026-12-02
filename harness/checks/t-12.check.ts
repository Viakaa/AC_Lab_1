import { describe, expect, it } from 'vitest';

import { formatUsd } from '../../src/cost';

describe('t-12: formatUsd у src/cost.ts', () => {
  it('знак долара і рівно 6 знаків після коми', () => {
    expect(formatUsd(0.000694)).toBe('$0.000694');
    expect(formatUsd(0)).toBe('$0.000000');
    expect(formatUsd(1.5)).toBe('$1.500000');
  });
});
