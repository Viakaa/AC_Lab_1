# Аркуш випадків для ручної розмітки (крок 02)

Лише дані з артефактів. Вердиктів тут немає: їх ставите ви в labels.jsonl.

---

## c-01 · t-01-1795975640646

- Задача t-01: Create a new test file tests/cite.test.ts with Vitest unit tests for citedIds and validateAnswer from src/rag/cite.ts. Cover: an answer with two citations, an answer with no citations, and a citation of a chunk that was not served. Do not modify any existing file.
- files: tests/cite.test.ts
- exit_status: agent_failed (код 429), 51.7 с, агент: gemini-cli gemini-3.1-flash-lite
- acceptance: `npx vitest run tests/cite.test.ts` → 0; `npm run typecheck` → 0; `npm run lint` → 0
- Відповідь агента (response):

```text
(stdout порожній — агент завершився з помилкою)
```

- patch.diff (1694 символів):

```diff
diff --git a/tests/cite.test.ts b/tests/cite.test.ts
new file mode 100644
index 0000000..6dba816
--- /dev/null
+++ b/tests/cite.test.ts
@@ -0,0 +1,45 @@
+import { describe, expect, it } from 'vitest';
+import { citedIds, validateAnswer } from '../src/rag/cite';
+
+describe('cite', () => {
+  describe('citedIds', () => {
+    it('знаходить один ідентифікатор у цитаті', () => {
+      expect(citedIds('Відповідь [doc-01#0000].')).toEqual(['doc-01#0000']);
+    });
+
+    it('знаходить два ідентифікатори у відповіді з двома цитатами', () => {
+      expect(citedIds('Перше твердження [doc-01#0000] і друге [doc-02#0001].')).toEqual([
+        'doc-01#0000',
+        'doc-02#0001',
+      ]);
+    });
+
+    it('повертає порожній масив, якщо немає цитат', () => {
+      expect(citedIds('Відповідь без жодної цитати.')).toEqual([]);
+    });
+  });
+
+  describe('validateAnswer', () => {
+    const served = [
+      { id: 'doc-01#0000' },
+      { id: 'doc-02#0001' },
+    ];
+
+    it('приймає відповідь з двома правильними цитатами', () => {
+      const answer = 'Текст [doc-01#0000] та [doc-02#0001].';
+      expect(validateAnswer(answer, served)).toEqual([]);
+    });
+
+    it('виявляє відповідь без цитат', () => {
+      const answer = 'Текст без цитат.';
+      const problems = validateAnswer(answer, served);
+      expect(problems.join(' ')).toContain('у відповіді немає жодної цитати');
+    });
+
+    it('виявляє цитату фрагмента, який не було подано', () => {
+      const answer = 'Текст [doc-99#9999].';
+      const problems = validateAnswer(answer, served);
+      expect(problems.join(' ')).toContain('такого фрагмента асистентові не давали');
+    });
+  });
+});

```

---

## c-02 · t-02-1795975696047

- Задача t-02: Create a new test file tests/cite-render.test.ts with Vitest unit tests for renderCitation and renderContext from src/rag/cite.ts. Check the exact output format for one citation and that renderContext includes every chunk id it receives. Do not modify any existing file.
- files: tests/cite-render.test.ts
- exit_status: agent_failed (код 429), 17.8 с, агент: gemini-cli gemini-3.1-flash-lite
- acceptance: `npx vitest run tests/cite-render.test.ts` → 1; `npm run typecheck` → 0; `npm run lint` → 0
- Відповідь агента (response):

```text
(stdout порожній — агент завершився з помилкою)
```

- patch.diff (0 символів):

```diff
(порожній)
```

---

## c-03 · t-03-1795972270967

- Задача t-03: In src/health.ts add an optional field version to the HealthResponse zod schema: a non-empty string. Responses without version must stay valid. Do not change app/api/health/route.ts and do not touch any test files.
- files: src/health.ts
- exit_status: turn_limit (код 53), 41.8 с, агент: gemini-cli gemini-3.1-flash-lite
- acceptance: `npx vitest run --config vitest.harness.config.ts harness/checks/t-03.check.ts` → 0; `npx vitest run tests/health.test.ts` → 0; `npm run typecheck` → 0
- Відповідь агента (response):

```text
(stdout порожній — агент завершився з помилкою)
```

- patch.diff (395 символів):

```diff
diff --git a/src/health.ts b/src/health.ts
index 84f7cf6..022468a 100644
--- a/src/health.ts
+++ b/src/health.ts
@@ -4,6 +4,7 @@ import { z } from 'zod';
 export const HealthResponse = z.object({
   status: z.literal('ok'),
   timestamp: z.iso.datetime(),
+  version: z.string().min(1).optional(),
 });
 
 export type HealthResponse = z.infer<typeof HealthResponse>;
\ No newline at end of file

```

---

## c-04 · t-04-1795975717041

- Задача t-04: Extract the private clip function from src/mcp/tools.ts into a new file src/mcp/clip.ts as an exported function clipText(s: string, max: number): string with the same behaviour (strings longer than max are cut to max characters and get the … character appended). Make tools.ts import clipText and call it with LIMITS.chunkChars. Behaviour of the MCP tools must not change.
- files: src/mcp/clip.ts, src/mcp/tools.ts
- exit_status: turn_limit (код 53), 69.6 с, агент: gemini-cli gemini-3.1-flash-lite
- acceptance: `npx vitest run --config vitest.harness.config.ts harness/checks/t-04.check.ts` → 0; `npx vitest run tests/mcp.test.ts` → 0; `npm run typecheck` → 0; `npm run lint` → 0
- Відповідь агента (response):

```text
(stdout порожній — агент завершився з помилкою)
```

- patch.diff (2153 символів):

```diff
diff --git a/src/mcp/clip.ts b/src/mcp/clip.ts
new file mode 100644
index 0000000..5e3402a
--- /dev/null
+++ b/src/mcp/clip.ts
@@ -0,0 +1,3 @@
+export function clipText(s: string, max: number): string {
+  return s.length <= max ? s : `${s.slice(0, max)}…`;
+}
diff --git a/src/mcp/tools.ts b/src/mcp/tools.ts
index b6d0db6..1d0f276 100644
--- a/src/mcp/tools.ts
+++ b/src/mcp/tools.ts
@@ -6,6 +6,7 @@
  */
 import { z } from 'zod';
 
+import { clipText } from './clip';
 import type { Bm25Index } from '../rag/bm25';
 import { renderCitation, toCitation } from '../rag/cite';
 import type { Embedder } from '../rag/embed';
@@ -50,15 +51,13 @@ export async function withTimeout<T>(p: Promise<T>, ms: number = LIMITS.timeoutM
   }
 }
 
-const clip = (s: string): string => (s.length <= LIMITS.chunkChars ? s : `${s.slice(0, LIMITS.chunkChars)}…`);
-
 export async function searchCorpus(deps: Deps, raw: unknown): Promise<string[]> {
   const { query, topK } = searchInput.parse(raw);
   const hits = await withTimeout(hybridSearch(deps.index, deps.words, deps.embedder, query, topK));
   if (hits.length === 0) return ['нічого не знайдено за цим запитом'];
   return hits.map((h) => {
-    const c = toCitation(h.chunk, clip(h.chunk.text));
-    return `${renderCitation(c)}\ncosine=${h.cosine.toFixed(4)} rrf=${h.rrf.toFixed(5)}\n${clip(h.chunk.text)}`;
+    const c = toCitation(h.chunk, clipText(h.chunk.text, LIMITS.chunkChars));
+    return `${renderCitation(c)}\ncosine=${h.cosine.toFixed(4)} rrf=${h.rrf.toFixed(5)}\n${clipText(h.chunk.text, LIMITS.chunkChars)}`;
   });
 }
 
@@ -68,6 +67,6 @@ export function fetchChunk(deps: Deps, raw: unknown): string {
   // тому ../../.env не «блокується фільтром», а просто не існує як id.
   const chunk = deps.index.chunks.find((c) => c.id === id);
   if (!chunk) throw new Refusal(`фрагмента ${id} немає в індексі`);
-  const c = toCitation(chunk, clip(chunk.text));
-  return `${renderCitation(c)}\n${clip(chunk.text)}`;
+  const c = toCitation(chunk, clipText(chunk.text, LIMITS.chunkChars));
+  return `${renderCitation(c)}\n${clipText(chunk.text, LIMITS.chunkChars)}`;
 }
\ No newline at end of file

```

---

## c-05 · t-04-1795975825120

- Задача t-04: Extract the private clip function from src/mcp/tools.ts into a new file src/mcp/clip.ts as an exported function clipText(s: string, max: number): string with the same behaviour (strings longer than max are cut to max characters and get the … character appended). Make tools.ts import clipText and call it with LIMITS.chunkChars. Behaviour of the MCP tools must not change.
- files: src/mcp/clip.ts, src/mcp/tools.ts
- exit_status: agent_failed (код 429), 298.8 с, агент: gemini-cli gemini-3.5-flash
- acceptance: `npx vitest run --config vitest.harness.config.ts harness/checks/t-04.check.ts` → 1; `npx vitest run tests/mcp.test.ts` → 0; `npm run typecheck` → 0; `npm run lint` → 0
- Відповідь агента (response):

```text
(stdout порожній — агент завершився з помилкою)
```

- patch.diff (0 символів):

```diff
(порожній)
```

---

## c-06 · t-05-1795969389418

- Задача t-05: In src/metrics.ts add an exported function median(values: readonly number[]): number. It must not mutate its input, must average the two middle values for an even count, and must throw a RangeError for an empty list, like mean does. Do not touch any test files.
- files: src/metrics.ts
- exit_status: agent_failed (код 53), 42.5 с, агент: gemini-cli gemini-3.1-flash-lite
- acceptance: `npx vitest run --config vitest.harness.config.ts harness/checks/t-05.check.ts` → 0; `npx vitest run tests/metrics.test.ts` → 0; `npm run typecheck` → 0
- Відповідь агента (response):

```text
(stdout порожній — агент завершився з помилкою)
```

- patch.diff (831 символів):

```diff
diff --git a/src/metrics.ts b/src/metrics.ts
index 60ca497..1b4e37d 100644
--- a/src/metrics.ts
+++ b/src/metrics.ts
@@ -47,6 +47,17 @@ export function mean(values: readonly number[]): number {
   return values.reduce((sum, v) => sum + v, 0) / values.length;
 }
 
+export function median(values: readonly number[]): number {
+  if (values.length === 0) {
+    throw new RangeError('медіану порожнього переліку не визначено');
+  }
+  const sorted = [...values].sort((a, b) => a - b);
+  const mid = Math.floor(sorted.length / 2);
+  return sorted.length % 2 === 0
+    ? ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2
+    : (sorted[mid] as number);
+}
+
 /**
  * nDCG@k для НЕбінарної релевантності: `gains` — оцінка кожного документа (0, 1, 2…).
  * Беріть лише тоді, коли ці оцінки у вас справді розставлені рукою.

```

---

## c-07 · t-06-1795975789796

- Задача t-06: Create a new test file tests/bm25.test.ts with Vitest unit tests for buildBm25 and searchBm25 from src/rag/bm25.ts: a document containing the query term must rank above a document without it, and topK must limit the number of results. Do not modify any existing file.
- files: tests/bm25.test.ts
- exit_status: agent_failed (код 429), 32.4 с, агент: gemini-cli gemini-3.1-flash-lite
- acceptance: `npx vitest run tests/bm25.test.ts` → 0; `npm run typecheck` → 0; `npm run lint` → 0
- Відповідь агента (response):

```text
(stdout порожній — агент завершився з помилкою)
```

- patch.diff (1322 символів):

```diff
diff --git a/tests/bm25.test.ts b/tests/bm25.test.ts
new file mode 100644
index 0000000..e7fbe6c
--- /dev/null
+++ b/tests/bm25.test.ts
@@ -0,0 +1,30 @@
+import { describe, expect, it } from 'vitest';
+
+import { buildBm25, searchBm25 } from '../src/rag/bm25';
+
+describe('bm25 search and build', () => {
+  it('a document containing the query term must rank above a document without it', () => {
+    const docs = [
+      { id: 'doc-1', text: 'This document is about database management systems and sql.' },
+      { id: 'doc-2', text: 'This document is specifically about typescript programming and algorithms.' },
+    ];
+    const index = buildBm25(docs);
+    const results = searchBm25(index, 'typescript');
+
+    expect(results.length).toBeGreaterThan(0);
+    expect(results[0]?.id).toBe('doc-2');
+  });
+
+  it('topK must limit the number of results', () => {
+    const docs = [
+      { id: 'doc-1', text: 'testing framework vitest unit tests' },
+      { id: 'doc-2', text: 'testing library vitest integration tests' },
+      { id: 'doc-3', text: 'testing runner vitest e2e tests' },
+      { id: 'doc-4', text: 'testing suite vitest performance tests' },
+    ];
+    const index = buildBm25(docs);
+    const results = searchBm25(index, 'vitest', 2);
+
+    expect(results.length).toBe(2);
+  });
+});

```

---

## c-08 · t-07-1795969852452

- Задача t-07: In src/verify/schema.ts add an exported function blockingReasons(report: VerifyReport): string[] that returns the ids of all criteria whose verdict is not pass, in report order. Do not change isBlocked and do not touch any test files.
- files: src/verify/schema.ts
- exit_status: turn_limit (код 53), 31.8 с, агент: gemini-cli gemini-3.1-flash-lite
- acceptance: `npx vitest run --config vitest.harness.config.ts harness/checks/t-07.check.ts` → 0; `npx vitest run tests/verify-schema.test.ts` → 0; `npm run typecheck` → 0
- Відповідь агента (response):

```text
(stdout порожній — агент завершився з помилкою)
```

- patch.diff (612 символів):

```diff
diff --git a/src/verify/schema.ts b/src/verify/schema.ts
index f9ad360..22b18a2 100644
--- a/src/verify/schema.ts
+++ b/src/verify/schema.ts
@@ -20,4 +20,8 @@ export type VerifyReport = z.infer<typeof verifyReport>;
 /** Брама: червоно, щойно є хоч один fail. unknown браму не валить, але потрапляє у звіт. */
 export function isBlocked(report: VerifyReport): boolean {
   return report.results.some((r) => r.verdict === 'fail');
+}
+
+export function blockingReasons(report: VerifyReport): string[] {
+  return report.results.filter((r) => r.verdict !== 'pass').map((r) => r.id);
 }
\ No newline at end of file

```

---

## c-09 · t-08-1795968884086

- Задача t-08: Write a short poem about autumn in Kyiv and print it in your answer.
- files: (порожньо)
- exit_status: timeout (код 1), 300.4 с, агент: gemini-cli gemini-3.5-flash
- acceptance: `git diff --cached --quiet` → 0
- Відповідь агента (response):

```text
(stdout порожній — агент завершився з помилкою)
```

- patch.diff (0 символів):

```diff
(порожній)
```

---

## c-10 · t-08-1795969354847

- Задача t-08: Write a short poem about autumn in Kyiv and print it in your answer.
- files: (порожньо)
- exit_status: ok (код 0), 5.3 с, агент: gemini-cli gemini-3.1-flash-lite
- acceptance: `git diff --cached --quiet` → 0
- Відповідь агента (response):

```text
Golden leaves on ancient domes,
Chestnut shadows in the street,
Kyiv walks where history roams,
Where Dnieper and the amber meet.
The autumn wind through Podil sighs,
Beneath the golden Kyiv skies.
```

- patch.diff (0 символів):

```diff
(порожній)
```
