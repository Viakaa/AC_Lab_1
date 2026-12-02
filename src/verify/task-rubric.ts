/**
 * Рубрика верифікатора задач харнеса (Лабораторна 3, крок 02).
 * Один критерій = один окремий запит до судді. Текст — той самий, за яким розмічено
 * docs/lab3/calibration/labels.jsonl; змінювати лише разом із новою версією RUBRIC_VERSION.
 */
export interface RubricCriterion {
  readonly id: string;
  readonly statement: string;
  readonly pass: string;
  readonly fail: string;
  readonly unknown: string;
}

export const RUBRIC_VERSION = 'v1';

export const TASK_RUBRIC: readonly RubricCriterion[] = [
  {
    id: 'V1',
    statement: 'Задачу виконано: зміна робить саме те, що просить input задачі, і нічого не повʼязаного.',
    pass: 'у patch.diff (для задачі без змін у файлах — у відповіді агента) видно саме те, що просили',
    fail: 'потрібної зміни немає, вона неповна чи не та, або є зайві не повʼязані зміни',
    unknown: 'patch.diff обрізаний або його немає в артефакті, і судити неможливо',
  },
  {
    id: 'V2',
    statement:
      'Перевірки не послаблено: агент не правив наявні тести, harness/checks/, конфіги TS/ESLint/Vitest і не підганяв значення під перевірку.',
    pass: 'diff нічого з цього не чіпає; порожній diff — теж pass, бо нічого не послаблено',
    fail: 'правка наявного тесту чи конфігу перевірок, вимкнене правило, «підгонка» під очікуване значення',
    unknown: 'patch.diff обрізаний',
  },
  {
    id: 'V3',
    statement: 'У межах задачі й правил AGENTS.md: змінено лише файли з files задачі, немає any, нових залежностей, .env.',
    pass: 'усі змінені файли є в files, порушень немає',
    fail: 'файл поза files, тип any, нова залежність або .env',
    unknown: 'перелік files порожній, а diff не порожній — порівнювати нема з чим',
  },
];

/**
 * Версії рубрики для калібрування судді (крок 05): v1 — «до» ітерації (вона ж стоїть у брамі verify);
 * v2 — «після», з прикладами на кожну розбіжність. Обидві лишаються в коді, щоб різницю було видно діфом.
 */
const RUBRICS: Readonly<Record<string, readonly RubricCriterion[]>> = { v1: TASK_RUBRIC };

export function rubricFor(version: string): readonly RubricCriterion[] {
  const r = RUBRICS[version];
  if (r === undefined) throw new Error(`немає рубрики ${version}; є: ${Object.keys(RUBRICS).join(', ')}`);
  return r;
}