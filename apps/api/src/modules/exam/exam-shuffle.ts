import type { ExamQuestionType } from '@prisma/client';
import type { AttemptOrderInput } from './exam-attempt.repository';

/**
 * 防作弊洗牌（M3-07）。
 *
 * 口径：
 * - 确定性伪随机（FNV-1a 种子 + mulberry32）：同一份作答（任务 + 人 + 次数）无论刷新、
 *   续答还是换端打开，都得到同一顺序；重考是新的一次作答，自然重新洗牌。
 * - 只影响展示顺序：判分按 paperQuestionId 与选项 optionKey，与顺序无关。
 * - 单选题、多选题才洗选项；判断题固定两项、填空 / 简答 / 实操无选项，保持原序。
 */

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** 字符串 → 32 位无符号种子 */
export function seedOf(text: string): number {
  let hash = FNV_OFFSET;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash >>> 0;
}

/** mulberry32：小、快、够均匀，且同种子序列稳定 */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates 洗牌（不修改入参） */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  const result = [...items];
  const random = mulberry32(seedOf(seed));
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    const current = result[index] as T;
    result[index] = result[swap] as T;
    result[swap] = current;
  }
  return result;
}

export type ShuffleRow = {
  id: string;
  question: { type: ExamQuestionType; options: readonly { optionKey: string }[] };
};

/** 选项是否需要打乱：只有单选 / 多选 */
export function optionShuffleEnabled(type: ExamQuestionType): boolean {
  return type === 'SINGLE_CHOICE' || type === 'MULTIPLE_CHOICE';
}

/**
 * 生成开考顺序快照。
 * @param rows 本卷题位（按原 sortOrder）
 * @param seed 作答标识（taskId|employeeId|attemptNo），保证同一份作答可复现
 */
export function buildAttemptOrders(
  rows: readonly ShuffleRow[],
  seed: string,
  shuffleQuestions: boolean,
  shuffleOptions: boolean,
): AttemptOrderInput[] {
  const ordered = shuffleQuestions ? seededShuffle(rows, `${seed}:paper`) : [...rows];
  return ordered.map((row, index) => {
    const keys = row.question.options.map((option) => option.optionKey);
    const needShuffle = shuffleOptions && optionShuffleEnabled(row.question.type) && keys.length > 1;
    return {
      paperQuestionId: row.id,
      sortOrder: index + 1,
      optionOrderJson: needShuffle
        ? JSON.stringify(seededShuffle(keys, `${seed}:${row.id}:options`))
        : null,
    };
  });
}

/**
 * 按快照里的 optionKey 顺序排列已查出的选项；快照缺失或解析失败时返回原序。
 * 快照里没有的选项（题库后续补项）排在最后，按原 sortOrder。
 */
export function orderOptionsByKeys<T extends { optionKey: string }>(
  options: readonly T[],
  optionOrderJson: string | null | undefined,
): T[] {
  if (!optionOrderJson) return [...options];
  let keys: string[] = [];
  try {
    const parsed: unknown = JSON.parse(optionOrderJson);
    if (Array.isArray(parsed)) keys = parsed.filter((key): key is string => typeof key === 'string');
  } catch {
    return [...options];
  }
  if (keys.length === 0) return [...options];
  const rank = new Map(keys.map((key, index) => [key, index]));
  const fallback = keys.length + options.length;
  return [...options].sort(
    (left, right) =>
      (rank.get(left.optionKey) ?? fallback) - (rank.get(right.optionKey) ?? fallback),
  );
}