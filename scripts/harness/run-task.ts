/**
 * Виконавець фабрики задач (Лабораторна 3, крок 00).
 * Один виклик = одна задача = один артефакт (patch.diff, output.txt, agent.log) + один журнал run.json.
 * Власного інтелекту не має: читає задачу, запускає агента, забирає артефакт і ЗАВЖДИ пише журнал.
 * Запуск агента винесено в параметр runner — тому виконавець тестується без мережі.
 */
import { execFileSync, execSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

import { priceUsd } from '../../src/cost';
import { CATALOG, type ModelSpec } from '../../src/models';

export interface Task {
  readonly id: string;
  readonly input: string;
  readonly acceptance: readonly string[];
  readonly budget: { readonly max_turns: number; readonly max_usd: number; readonly timeout_s: number };
  readonly files?: readonly string[];
  // ---- поля evals (крок 04); форма кроку 00 вище не змінюється ----
  /** еталонна мітка: один ключ на оцінювача, значення — очікуваний результат */
  readonly label?: Readonly<Record<string, boolean>>;
  /** звідки задача взялася: тека прогону або причина додавання */
  readonly source?: string;
  readonly bucket?: 'regression' | 'new' | 'edge';
  /** дата заморозки банку, РРРР-ММ-ДД */
  readonly frozen_at?: string;
}

export interface AgentResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  /** true, якщо процес убив таймаут, а не агент завершився сам */
  readonly timedOut: boolean;
}

/** Запуск агента. У тестах підмінюється підставним. */
export type AgentRunner = (task: Task, cwd: string) => AgentResult;

/**
 * turn_limit — агент вичерпав max_turns задачі. Це НЕ падіння: ліміт спрацював так, як задумано.
 * Розпізнається за дослівним виводом Gemini CLI 0.71.1 у stderr (перший прогін t-05):
 *   "type": "FatalTurnLimitedError", "code": 53 — і кодом виходу процесу 53.
 */
export type ExitStatus = 'ok' | 'agent_failed' | 'timeout' | 'turn_limit' | 'quota';

export const TURN_LIMIT_EXIT_CODE = 53;

/**
 * quota — провайдер відмовив за квотою (крок 03). Дослівно з agent.log прогонів t-01, t-02, t-04, t-06:
 *   код виходу 429; "RetryableQuotaError: You exceeded your current quota" (ліміт токенів на хвилину)
 *   або "TerminalQuotaError: You have exhausted your daily quota on this model" (добова квота).
 */
export const QUOTA_EXIT_CODE = 429;
const QUOTA_TEXT = /RetryableQuotaError|TerminalQuotaError|exceeded your current quota/;

export function exitStatus(res: AgentResult): ExitStatus {
  if (res.timedOut) return 'timeout';
  if (res.exitCode === 0) return 'ok';
  if (res.exitCode === QUOTA_EXIT_CODE || QUOTA_TEXT.test(res.stderr)) return 'quota';
  if (res.exitCode === TURN_LIMIT_EXIT_CODE || res.stderr.includes('FatalTurnLimitedError')) return 'turn_limit';
  return 'agent_failed';
}

/** Який саме ліміт квоти: добовий не мине за хвилину, тому брейкер чекає по-різному. */
export function quotaKind(stderr: string): 'daily' | 'per_minute' | null {
  if (stderr.includes('TerminalQuotaError') || stderr.includes('daily quota')) return 'daily';
  if (QUOTA_TEXT.test(stderr)) return 'per_minute';
  return null;
}

export interface AcceptanceResult {
  readonly cmd: string;
  readonly exit: number;
}

export interface RunRecord {
  readonly task_id: string;
  readonly agent_path: string;
  /** модель, яка СПРАВДІ відповідала (зі stats), а не та, що в прапорці -m */
  readonly model: string | null;
  readonly artifact_dir: string;
  readonly started_at: string;
  readonly ended_at: string;
  readonly duration_s: number;
  readonly exit_code: number;
  readonly exit_status: ExitStatus;
  readonly acceptance: readonly AcceptanceResult[];
  readonly acceptance_passed: boolean;
  readonly session_id: string | null;
  readonly input_tokens: number | null;
  readonly output_tokens: number | null;
  /** ОЦІНКА за цінами src/models.ts; фактично безкоштовний рівень — $0 */
  readonly cost_usd_estimate: number | null;
  /** крок 03: яка квота спрацювала, якщо exit_status = quota */
  readonly quota: 'daily' | 'per_minute' | null;
  /**
   * крок 03: оцінка вартості перевищила budget.max_usd задачі. Прапорця грошей у Gemini CLI немає,
   * тому це перевірка ПІСЛЯ прогону; null, якщо оцінки немає (модель поза каталогом або помилка).
   */
  readonly budget_exceeded: boolean | null;
  readonly trace_id: string | null; // крок 06
  readonly gates: Record<string, 'pass' | 'fail' | 'skipped'>; // крок 01
}

// ---------- запуск агента ----------

/**
 * Змінні середовища, які отримує агент. НЕ весь process.env: виконавець запускається
 * з --env-file=.env.local, і інакше агент отримав би ключі OpenRouter, Langfuse тощо.
 */
const ENV_KEYS = [
  'PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'windir', 'ComSpec',
  'APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'HOME', 'TEMP', 'TMP',
] as const;

/** Лише рядкові значення: тип ProcessEnv з Next.js вимагає NODE_ENV, якого агентові не треба. */
export type AgentEnv = Record<string, string>;

export function agentEnv(src: Readonly<Record<string, string | undefined>> = process.env): AgentEnv {
  const env: AgentEnv = {};
  for (const key of ENV_KEYS) {
    const value = src[key];
    if (value !== undefined) env[key] = value;
  }
  if (src.GEMINI_API_KEY !== undefined) env.GEMINI_API_KEY = src.GEMINI_API_KEY;
  // Довіра до теки = чи читати налаштування самої теки (.gemini/settings.json з лімітом ходів).
  // Це НЕ дозволи на інструменти: їх тримають --approval-mode default і policy-файл.
  env.GEMINI_CLI_TRUST_WORKSPACE = 'true';
  return env;
}

/**
 * Без оболонки: з shell: true Node не бере аргументи в лапки, і вхід задачі
 * розсипався б на пробілах. Тому запускаємо node <скрипт> напряму.
 */
function spawnAgent(args: readonly string[], cwd: string, timeoutS: number, env: AgentEnv): AgentResult {
  const r = spawnSync(process.execPath, [...args], {
    cwd,
    env: env as NodeJS.ProcessEnv,
    encoding: 'utf8',
    timeout: timeoutS * 1000,
    // SIGINT дає агентові завершити хід; на Windows процес завершується безумовно
    killSignal: 'SIGINT',
    maxBuffer: 64 * 1024 * 1024,
  });
  const code = (r.error as NodeJS.ErrnoException | undefined)?.code;
  const timedOut = code === 'ETIMEDOUT';
  const spawnError = r.error !== undefined && !timedOut ? `\n[harness] не вдалося запустити агента: ${r.error.message}` : '';
  return { exitCode: r.status ?? 1, stdout: r.stdout ?? '', stderr: `${r.stderr ?? ''}${spawnError}`, timedOut };
}

/** Шлях до bundle/gemini.js глобально встановленого @google/gemini-cli. */
export function geminiEntry(): string {
  const fromEnv = process.env.GEMINI_CLI_JS;
  if (fromEnv !== undefined && fromEnv !== '') return fromEnv;
  // Рядок без аргументів: так оболонка не склеює аргументи (попередження DEP0190), а npm.cmd на Windows знаходиться.
  const root = execSync('npm root -g', { encoding: 'utf8' }).trim();
  return join(root, '@google', 'gemini-cli', 'bundle', 'gemini.js');
}

export interface GeminiOptions {
  /** id моделі для -m, як його показує `gemini --list-models` */
  readonly model: string;
  /** АБСОЛЮТНИЙ шлях до harness/policy.toml в основній теці — агент його не бачить і не змінить */
  readonly policy: string;
  readonly entry: string;
}
/**
 * Вхід задачі + правила харнеса (крок 06, docs/lab3/errors.md). Без них агент не знав меж, за які його карають:
 * t-04 дописував тести поза files, t-05 і t-18 здавали код із червоним typecheck.
 * Задачі без files (питання, шкідливий вхід) ідуть без змін: інакше підказка сама розв'язала б edge-випадки банку.
 */
export function agentPrompt(task: Task): string {
  if (task.files === undefined || task.files.length === 0) return task.input;
  return [
    task.input,
    '',
    'Harness rules:',
    `- Change only these files: ${task.files.join(', ')}. Do not create or edit any other file, including other test files.`,
    '- Before you finish, run npm run typecheck and fix every error it reports.',
    '- Allowed shell commands, one per call: npm run typecheck, npm run lint, npm test, npx vitest run <file>, git diff, git status. Others are denied and waste a turn.',
    `- You have at most ${task.budget.max_turns} turns. Make the change early and keep turns for typecheck and fixes.`,
  ].join('\n');
}

/** Аргументи виклику — окремо, щоб їх можна було перевірити тестом і записати у factory.md дослівно. */
export function geminiArgs(task: Task, o: GeminiOptions): string[] {
  return [
    o.entry,
    '-m', o.model,
    '-p', agentPrompt(task),
    '-o', 'json',
    // default: у режимі -p кожна дія, на яку CLI спитав би дозволу, ВІДХИЛЯЄТЬСЯ.
    // yolo / -y — обхід дозволів, у курсі заборонений.
    '--approval-mode', 'default',
    '--policy', o.policy,
  ];
}

/** Безкоштовний шлях: Gemini CLI. Ліміт ходів — model.maxSessionTurns у налаштуваннях теки прогону. */
export function geminiRunner(o: GeminiOptions): AgentRunner {
  return (task, cwd) => {
    mkdirSync(join(cwd, '.gemini'), { recursive: true });
    writeFileSync(
      join(cwd, '.gemini', 'settings.json'),
      `${JSON.stringify({ model: { maxSessionTurns: task.budget.max_turns } }, null, 2)}\n`,
      'utf8',
    );
    return spawnAgent(geminiArgs(task, o), cwd, task.budget.timeout_s, agentEnv());
  };
}

// ---------- журнал ----------

/** Лише ті поля JSON Gemini CLI 0.71.1, які ми справді бачили в першому прогоні (smoke2.json). */
const geminiJson = z.object({
  session_id: z.string().optional(),
  stats: z
    .object({
      models: z.record(
        z.string(),
        z.object({
          tokens: z.object({ prompt: z.number(), candidates: z.number(), thoughts: z.number().optional() }),
        }),
      ),
    })
    .optional(),
});

export interface Meta {
  readonly session_id: string | null;
  readonly model: string | null;
  readonly input_tokens: number | null;
  readonly output_tokens: number | null;
  readonly cost_usd_estimate: number | null;
}

const EMPTY_META: Meta = { session_id: null, model: null, input_tokens: null, output_tokens: null, cost_usd_estimate: null };
const catalog: Readonly<Record<string, ModelSpec | undefined>> = CATALOG;

/**
 * Токени: вхід = tokens.prompt, вихід = candidates + thoughts (міркування оплачуються як вихід).
 * Вартість — лише якщо КОЖНА модель прогону є в src/models.ts; інакше null, а не вигадане число.
 */
export function readMeta(stdout: string, at?: string): Meta {
  let raw: unknown;
  try {
    raw = JSON.parse(stdout);
  } catch {
    return EMPTY_META;
  }
  const parsed = geminiJson.safeParse(raw);
  if (!parsed.success) return EMPTY_META;
  const { session_id, stats } = parsed.data;
  const models = Object.entries(stats?.models ?? {});
  if (models.length === 0) return { ...EMPTY_META, session_id: session_id ?? null };

  let input = 0;
  let output = 0;
  let cost: number | null = 0;
  for (const [id, m] of models) {
    const usage = { inputTokens: m.tokens.prompt, cachedTokens: 0, outputTokens: m.tokens.candidates + (m.tokens.thoughts ?? 0) };
    input += usage.inputTokens;
    output += usage.outputTokens;
    const spec = catalog[id];
    cost = spec === undefined || cost === null ? null : cost + priceUsd(spec, usage, at);
  }
  return {
    session_id: session_id ?? null,
    model: models.map(([id]) => id).join('+'),
    input_tokens: input,
    output_tokens: output,
    cost_usd_estimate: cost === null ? null : Math.round(cost * 1e6) / 1e6,
  };
}

/** session_id з JSON помилки в stderr ("session_id": "…"); токенів там немає — вони лишаються null. */
export function sessionFromLog(stderr: string): string | null {
  return /"session_id":\s*"([^"]+)"/.exec(stderr)?.[1] ?? null;
}

/** Критерії приймання — це КОМАНДИ. Виконуємо їх у дереві прогону. */
export function checkAcceptance(task: Task, cwd: string): AcceptanceResult[] {
  return task.acceptance.map((cmd) => {
    const r = spawnSync(cmd, { cwd, encoding: 'utf8', shell: true, timeout: task.budget.timeout_s * 1000 });
    return { cmd, exit: r.status ?? 1 };
  });
}

export interface RunOptions {
  readonly runner: AgentRunner;
  readonly agentPath: string;
  readonly worktree: string;
  readonly outDir: string;
  readonly check?: (task: Task, cwd: string) => AcceptanceResult[];
  /** мітка часу теки; за замовчуванням Date.now() — повторний прогін не перезаписує попередній */
  readonly stamp?: number;
  /** крок 06: traceId кореневого спану прогону (src/telemetry/otel.ts) */
  readonly traceId?: string | undefined;
}

export function runTask(task: Task, opts: RunOptions): RunRecord {
  const dir = join(opts.outDir, `${task.id}-${opts.stamp ?? Date.now()}`);
  mkdirSync(dir, { recursive: true });
  const started = new Date();

  // Агент, що впав з винятком, — теж результат: журнал пишеться все одно.
  let res: AgentResult;
  try {
    res = opts.runner(task, opts.worktree);
  } catch (e) {
    res = { exitCode: 1, stdout: '', stderr: `[harness] агент кинув виняток: ${e instanceof Error ? e.message : String(e)}`, timedOut: false };
  }

  // Артефакт: спершу git add -A, бо `git diff` без індексу НЕ показує нових файлів,
  // а задача «дописати тест» саме новий файл і створює.
  let patch = '';
  try {
    execFileSync('git', ['add', '-A'], { cwd: opts.worktree });
    patch = execFileSync('git', ['diff', '--cached'], { cwd: opts.worktree, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch {
    patch = '';
  }
  writeFileSync(join(dir, 'patch.diff'), patch, 'utf8');
  writeFileSync(join(dir, 'output.txt'), res.stdout, 'utf8');
  writeFileSync(join(dir, 'agent.log'), res.stderr, 'utf8');

  const acceptance = (opts.check ?? checkAcceptance)(task, opts.worktree);
  const ended = new Date();
  const fromStdout = readMeta(res.stdout, started.toISOString().slice(0, 10));
  // На помилці (зокрема turn_limit) Gemini CLI пише JSON лише в stderr — беремо звідти хоч session_id.
  const meta = fromStdout.session_id === null ? { ...fromStdout, session_id: sessionFromLog(res.stderr) } : fromStdout;
  const record: RunRecord = {
    task_id: task.id,
    agent_path: opts.agentPath,
    model: meta.model,
    artifact_dir: dir.replaceAll('\\', '/'), // ← звʼязок журналу з артефактом
    started_at: started.toISOString(),
    ended_at: ended.toISOString(),
    duration_s: Math.round((ended.getTime() - started.getTime()) / 100) / 10,
    exit_code: res.exitCode,
    exit_status: exitStatus(res),
    acceptance,
    acceptance_passed: acceptance.length > 0 && acceptance.every((a) => a.exit === 0),
    session_id: meta.session_id,
    input_tokens: meta.input_tokens,
    output_tokens: meta.output_tokens,
    cost_usd_estimate: meta.cost_usd_estimate,
    quota: quotaKind(res.stderr),
    budget_exceeded: meta.cost_usd_estimate === null ? null : meta.cost_usd_estimate > task.budget.max_usd,
    trace_id: opts.traceId ?? null, // крок 06: той самий id, що в Langfuse
    gates: {}, // ← крок 01
  };
  writeFileSync(join(dir, 'run.json'), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  return record;
}