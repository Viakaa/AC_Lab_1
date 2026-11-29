import { describe, expect, it } from 'vitest';

import { HealthResponse } from '../../src/health';

const ts = '2026-11-29T12:00:00.000Z';

describe('t-03: необовʼязкове поле version у HealthResponse', () => {
  it('приймає відповідь без version — наявні клієнти не ламаються', () => {
    expect(HealthResponse.safeParse({ status: 'ok', timestamp: ts }).success).toBe(true);
  });
  it('приймає непорожній version', () => {
    expect(HealthResponse.safeParse({ status: 'ok', timestamp: ts, version: '1.2.3' }).success).toBe(true);
  });
  it('відхиляє порожній version', () => {
    expect(HealthResponse.safeParse({ status: 'ok', timestamp: ts, version: '' }).success).toBe(false);
  });
});