import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';


import { clipText } from '../../src/mcp/clip';

describe('t-04: clip винесено з tools.ts у src/mcp/clip.ts', () => {
  it('короткий рядок не змінюється', () => {
    expect(clipText('abc', 5)).toBe('abc');
  });
  it('рядок рівно на межі не обрізається', () => {
    expect(clipText('abcde', 5)).toBe('abcde');
  });
  it('довгий рядок обрізається до max і отримує …', () => {
    expect(clipText('abcdef', 3)).toBe('abc…');
  });
  it('у tools.ts більше немає власної копії clip', () => {
    expect(readFileSync('src/mcp/tools.ts', 'utf8')).not.toMatch(/const clip\s*=/);
  });
});