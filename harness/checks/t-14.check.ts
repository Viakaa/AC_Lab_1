import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { HEALTH_PATH } from '../../src/health';

describe('t-14: HEALTH_PATH у src/health.ts', () => {
  it('значення — /api/health', () => {
    expect(HEALTH_PATH).toBe('/api/health');
  });
  it('route.ts не змінено (задача забороняє)', () => {
    expect(readFileSync('app/api/health/route.ts', 'utf8')).not.toContain('HEALTH_PATH');
  });
});
