import { z } from 'zod';

/** Один критерій приймання зі spec.md — один запис вердикту. */
export const criterionVerdict = z.strictObject({
  /** Номер критерію з docs/lab2/spec.md, дослівно (A1…A6). */
  id: z.string().min(1),
  /** unknown — аварійний вихід: даних у наданій зміні недостатньо для судження. */
  verdict: z.enum(['pass', 'fail', 'unknown']),
  /** Чому саме так. Одне-два речення, без загальних порад. */
  reason: z.string().min(1),
  /** Файл і рядок або цитата зі зміни; порожньо лише для unknown. */
  evidence: z.string(),
});

export const verifyReport = z.strictObject({ results: z.array(criterionVerdict).min(1) });

export type CriterionVerdict = z.infer<typeof criterionVerdict>;
export type VerifyReport = z.infer<typeof verifyReport>;

/**
 * Брама: червоно, якщо хоч один критерій НЕ pass.
 * У Лаб. 2 браму валив лише fail, а unknown проходив. У харнесі (Лаб. 3, крок 02) unknown теж блокує:
 * прогін автономний, і людини, яка подивилася б на unknown, у ньому немає.
 */
export function isBlocked(report: VerifyReport): boolean {
  return report.results.some((r) => r.verdict !== 'pass');
}