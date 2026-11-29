/**
 * Журнал зупинень і StopCondition шару прогону (Лабораторна 3, крок 03).
 * Кожне автоматичне зупинення — задачі, прогону чи харнеса — лишає рядок у docs/lab3/stop-log.jsonl:
 * який ліміт спрацював, на чому саме і що харнес зробив далі.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

import { isStepCount } from 'ai';

export const STOP_LOG = 'docs/lab3/stop-log.jsonl';

export type StopLayer = 'task' | 'run' | 'harness';

export interface StopEvent {
  readonly at: string;
  /** task — ліміт однієї задачі; run — stopWhen циклу AI SDK; harness — circuit breaker */
  readonly layer: StopLayer;
  /** який саме ліміт: maxSessionTurns, timeout, quota, isStepCount(N), circuit breaker */
  readonly limit: string;
  readonly task_id: string;
  /** на чому саме: крок, задача, сума, причина */
  readonly detail: string;
  /** що харнес зробив далі */
  readonly next: string;
}

export function logStop(e: Omit<StopEvent, 'at'>, file: string = STOP_LOG, now: Date = new Date()): StopEvent {
  const event: StopEvent = { at: now.toISOString(), ...e };
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8');
  return event;
}

/**
 * Те саме, що isStepCount(n), але при спрацюванні лишає ОДИН рядок у журналі.
 * Тип беремо з самого помічника (typeof inner) — власного підпису не вигадуємо.
 */
export function stepLimit(n: number, taskId: string, file: string = STOP_LOG) {
  const inner = isStepCount(n);
  let logged = false;
  const onHit = (steps: number): void => {
    if (logged) return;
    logged = true;
    logStop(
      {
        layer: 'run',
        limit: `isStepCount(${n})`,
        task_id: taskId,
        detail: `цикл AI SDK зупинено після кроку ${steps}: модель ще не завершила задачу`,
        next: 'результат повернуто без фінальної відповіді; задачу позначено незавершеною',
      },
      file,
    );
  };
  const wrapped: typeof inner = (options) => {
    const r = inner(options);
    if (typeof r === 'boolean') {
      if (r) onHit(options.steps.length);
      return r;
    }
    return Promise.resolve(r).then((hit) => {
      if (hit) onHit(options.steps.length);
      return hit;
    });
  };
  return wrapped;
}