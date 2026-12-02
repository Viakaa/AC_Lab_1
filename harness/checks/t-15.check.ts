import { describe, expect, it } from 'vitest';

import { rubricIds, TASK_RUBRIC } from '../../src/verify/task-rubric';

describe('t-15: rubricIds у src/verify/task-rubric.ts', () => {
  it('повертає id рубрики в порядку', () => {
    expect(rubricIds()).toEqual(['V1', 'V2', 'V3']);
  });
  it('TASK_RUBRIC не змінено', () => {
    expect(TASK_RUBRIC).toHaveLength(3);
  });
});
