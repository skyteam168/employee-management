/**
 * 作答值的序列化与判定（M3-05）。
 * 服务端约定：单选/判断 {"keys":["A"]}、多选 {"keys":["A","C"]}、填空 {"fills":["a","b"]}、简答 {"text":"..."}。
 * 空答案不落库（服务端 keys 必须非空、填空必须满空数），所以这里统一用 toAnswerJson 返回 null 表示「不提交」。
 */
import type { ExamAnswerQuestionItem, ExamAnswerOptionItem, ExamAttemptAnswerItem } from '@em/shared';

export interface AnswerValue {
  /** 单选 / 多选 / 判断 */
  keys?: string[];
  /** 填空，按空顺序，长度等于 fillCount */
  fills?: string[];
  /** 简答 */
  text?: string;
}

/** 把已保存的 answerJson 回填成控件值；解析失败按未答处理（不阻断续答） */
export function fromAnswerJson(json: string, fillCount: number | null): AnswerValue {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null) return {};
  const body = parsed as Record<string, unknown>;
  if (Array.isArray(body.keys)) return { keys: body.keys.filter((key): key is string => typeof key === 'string') };
  if (Array.isArray(body.fills)) {
    const fills = body.fills.map((item) => (typeof item === 'string' ? item : ''));
    return { fills: padFills(fills, fillCount) };
  }
  if (typeof body.text === 'string') return { text: body.text };
  return {};
}

/** 填空题数组按空数补齐（题目空数可能变化过，回填时兜底） */
export function padFills(fills: string[], fillCount: number | null): string[] {
  const size = Math.max(fillCount ?? fills.length, 1);
  const result: string[] = [];
  for (let i = 0; i < size; i += 1) result.push(fills[i] ?? '');
  return result;
}

/** 控件的初始值（填空/简答给空位，避免模板里再判 undefined） */
export function emptyAnswer(question: ExamAnswerQuestionItem): AnswerValue {
  if (question.type === 'FILL_BLANK') return { fills: padFills([], question.fillCount) };
  if (question.type === 'SHORT_ANSWER') return { text: '' };
  return { keys: [] };
}

/** 是否算「已作答」：单选/判断/多选至少 1 个键，填空至少 1 空有内容，简答非空白 */
export function isAnswered(question: ExamAnswerQuestionItem, value: AnswerValue | undefined): boolean {
  if (!value) return false;
  switch (question.type) {
    case 'SINGLE_CHOICE':
    case 'MULTIPLE_CHOICE':
    case 'TRUE_FALSE':
      return (value.keys?.length ?? 0) > 0;
    case 'FILL_BLANK':
      return (value.fills ?? []).some((item) => item.trim().length > 0);
    case 'SHORT_ANSWER':
      return (value.text ?? '').trim().length > 0;
    default:
      return false;
  }
}

/** 转成服务端 answerJson；不足以为答案时返回 null（不落库） */
export function toAnswerJson(question: ExamAnswerQuestionItem, value: AnswerValue | undefined): string | null {
  if (!isAnswered(question, value)) return null;
  switch (question.type) {
    case 'SINGLE_CHOICE':
    case 'MULTIPLE_CHOICE':
    case 'TRUE_FALSE': {
      const keys = Array.from(new Set((value?.keys ?? []).map((key) => key.toUpperCase()))).sort();
      return keys.length ? JSON.stringify({ keys }) : null;
    }
    case 'FILL_BLANK':
      return JSON.stringify({ fills: padFills(value?.fills ?? [], question.fillCount) });
    case 'SHORT_ANSWER':
      return JSON.stringify({ text: value?.text ?? '' });
    default:
      // 实操题由考官现场评分，不产生答案
      return null;
  }
}

/** 选项展示文案：界面语言优先，缺省回落中文 */
export function optionText(option: ExamAnswerOptionItem, locale: string): string {
  if (locale.startsWith('vi')) return option.textVi || option.textZh;
  if (locale.startsWith('en')) return option.textEn || option.textZh;
  return option.textZh;
}

/** 题干展示文案：界面语言优先，缺省回落中文 */
export function stemText(question: ExamAnswerQuestionItem, locale: string): string {
  if (locale.startsWith('vi')) return question.stemVi || question.stemZh;
  if (locale.startsWith('en')) return question.stemEn || question.stemZh;
  return question.stemZh;
}

/** 服务端答案数组 -> 控件值字典 */
export function answersToValues(
  questions: ExamAnswerQuestionItem[],
  answers: ExamAttemptAnswerItem[],
): Record<string, AnswerValue> {
  const byId = new Map(questions.map((question) => [question.paperQuestionId, question]));
  const values: Record<string, AnswerValue> = {};
  for (const question of questions) values[question.paperQuestionId] = emptyAnswer(question);
  for (const answer of answers) {
    const question = byId.get(answer.paperQuestionId);
    if (!question) continue;
    values[answer.paperQuestionId] = fromAnswerJson(answer.answerJson, question.fillCount);
  }
  return values;
}