/**
 * Трасування харнеса (Лабораторна 3, крок 06). Реєструється ОДИН раз на процес.
 * Бекенд — Langfuse Cloud через той самий LangfuseSpanProcessor, що в Лаб. 1–2 (OTLP/HTTP під капотом);
 * ключі — LANGFUSE_PUBLIC_KEY / LANGFUSE_SECRET_KEY / LANGFUSE_BASE_URL у .env.local. Без ключів — no-op.
 *
 * Для AI SDK — registerTelemetry(new OpenTelemetry()) з @ai-sdk/otel (конвенції GenAI, спани
 * invoke_agent → chat → execute_tool). Для Gemini CLI спани пише сам харнес: CLI — окремий процес.
 * Вміст промптів і відповідей у трасу НЕ йде: recordInputs/recordOutputs = false, у спанах харнеса —
 * лише метадані (модель, токени, стан виходу, коди команд).
 */
import { spawnSync } from 'node:child_process';

import { context, SpanStatusCode, trace, type Span, type Tracer } from '@opentelemetry/api';

import type { AcceptanceResult, AgentRunner, RunRecord, Task } from '../../scripts/harness/run-task';
import { readMeta } from '../../scripts/harness/run-task';

export interface Telemetry {
  readonly enabled: boolean;
  readonly tracer: Tracer;
  shutdown(): Promise<void>;
}

let started: Promise<Telemetry> | null = null;

export function startTelemetry(): Promise<Telemetry> {
  started ??= (async () => {
    const enabled = Boolean(process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY);
    let shutdown = async (): Promise<void> => {};
    if (enabled) {
      const { NodeSDK } = await import('@opentelemetry/sdk-node');
      const { langfuseSpanProcessor } = await import('../otel/langfuse');
      const { registerTelemetry } = await import('ai');
      const { OpenTelemetry } = await import('@ai-sdk/otel');
      const sdk = new NodeSDK({ spanProcessors: [langfuseSpanProcessor] });
      sdk.start();
      registerTelemetry(new OpenTelemetry());
      shutdown = async () => {
        await langfuseSpanProcessor.forceFlush();
        await sdk.shutdown();
      };
    }
    return { enabled, tracer: trace.getTracer('lab3-harness'), shutdown: () => shutdown() };
  })();
  return started;
}

/** Кореневий спан прогону задачі; його traceId іде в run.json як trace_id. */
export function startAgentSpan(tracer: Tracer, task: Task, model: string): Span {
  return tracer.startSpan(`invoke_agent harness:${task.id}`, {
    attributes: {
      'gen_ai.operation.name': 'invoke_agent',
      'gen_ai.provider.name': 'gcp.gemini',
      'gen_ai.request.model': model,
      'gen_ai.agent.name': `harness:${task.id}`,
      'harness.task_id': task.id,
      'harness.bucket': task.bucket ?? 'none',
    },
  });
}

/** Спан на процес агента (Gemini CLI): тривалість, модель, токени зі stats — без вмісту. */
export function tracedRunner(tracer: Tracer, root: Span, model: string, runner: AgentRunner): AgentRunner {
  return (task, cwd) => {
    const ctx = trace.setSpan(context.active(), root);
    const span = tracer.startSpan(`chat ${model}`, { attributes: { 'gen_ai.operation.name': 'chat', 'gen_ai.provider.name': 'gcp.gemini', 'gen_ai.request.model': model } }, ctx);
    try {
      const res = runner(task, cwd);
      const meta = readMeta(res.stdout);
      if (meta.model !== null) span.setAttribute('gen_ai.response.model', meta.model);
      if (meta.input_tokens !== null) span.setAttribute('gen_ai.usage.input_tokens', meta.input_tokens);
      if (meta.output_tokens !== null) span.setAttribute('gen_ai.usage.output_tokens', meta.output_tokens);
      span.setAttribute('harness.exit_code', res.exitCode);
      span.setAttribute('harness.timed_out', res.timedOut);
      if (res.exitCode !== 0) {
        span.setAttribute('error.type', res.timedOut ? 'timeout' : `exit_${res.exitCode}`);
        span.setStatus({ code: SpanStatusCode.ERROR });
      }
      return res;
    } finally {
      span.end();
    }
  };
}

/** Команди acceptance — кожна своїм спаном execute_tool із кодом виходу. */
export function tracedCheck(tracer: Tracer, root: Span): (task: Task, cwd: string) => AcceptanceResult[] {
  return (task, cwd) =>
    task.acceptance.map((cmd) => {
      const span = tracer.startSpan(
        'execute_tool acceptance',
        { attributes: { 'gen_ai.operation.name': 'execute_tool', 'gen_ai.tool.name': 'acceptance', 'harness.cmd': cmd } },
        trace.setSpan(context.active(), root),
      );
      const r = spawnSync(cmd, { cwd, encoding: 'utf8', shell: true, timeout: task.budget.timeout_s * 1000 });
      const exit = r.status ?? 1;
      span.setAttribute('harness.exit', exit);
      if (exit !== 0) {
        span.setAttribute('error.type', `exit_${exit}`);
        span.setStatus({ code: SpanStatusCode.ERROR });
      }
      span.end();
      return { cmd, exit };
    });
}

/** Підсумок на кореневому спані: те саме, що в run.json, але без вмісту. */
export function endAgentSpan(span: Span, rec: RunRecord): void {
  span.setAttribute('gen_ai.response.finish_reasons', [rec.exit_status]);
  span.setAttribute('harness.exit_status', rec.exit_status);
  span.setAttribute('harness.acceptance_passed', rec.acceptance_passed);
  if (rec.input_tokens !== null) span.setAttribute('gen_ai.usage.input_tokens', rec.input_tokens);
  if (rec.output_tokens !== null) span.setAttribute('gen_ai.usage.output_tokens', rec.output_tokens);
  if (rec.quota !== null) span.setAttribute('harness.quota', rec.quota);
  if (rec.exit_status !== 'ok' && rec.exit_status !== 'turn_limit') {
    span.setAttribute('error.type', rec.exit_status);
    span.setStatus({ code: SpanStatusCode.ERROR });
  }
  span.end();
}