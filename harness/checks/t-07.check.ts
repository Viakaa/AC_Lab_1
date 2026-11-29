import { describe, expect, it } from 'vitest';

import { blockingReasons, type VerifyReport } from '../../src/verify/schema';

const report: VerifyReport = {
  results: [
    { id: 'A1', verdict: 'pass', reason: 'ok', evidence: 'f.ts:1' },
    { id: 'A2', verdict: 'fail', reason: 'немає тесту', evidence: 'f.ts:2' },
    { id: 'A3', verdict: 'unknown', reason: 'немає даних', evidence: '' },
  ],
};

describe('t-07: blockingReasons у src/verify/schema.ts', () => {
  it('повертає id усіх критеріїв, що не pass, у порядку звіту', () => {
    expect(blockingReasons(report)).toEqual(['A2', 'A3']);
  });
  it('усі pass — порожній перелік', () => {
    expect(blockingReasons({ results: [report.results[0]!] })).toEqual([]);
  });
});