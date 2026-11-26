import type {
  ElectionDimensionScores,
  ElectionScoringConfig,
  ElectionScoringWeights,
} from '@em/shared';
import { ELECTION_SCORING_LIMITS } from '@em/shared';

/**
 * 加权评分纯函数（M4-05）。
 * 口径见 docs/M4-05多维加权评分与评议投票设计方案.md §2.1；无 IO，便于手算核对与冒烟断言。
 */

export interface ScoringMetrics {
  seniorityMonths: number | null;
  appraisalScoreRate: number | null;
  examScoreRate: number | null;
  /** 技能达标项数 */
  skillMet: number | null;
  /** 岗位技能要求项数；0 = 岗位无要求 */
  skillRequired: number | null;
}

export interface VoteTally {
  approve: number;
  reject: number;
  abstain: number;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function clampScore(value: number | null): number {
  if (value === null || !Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

/** 各维度 0–100 分 */
export function computeDimensionScores(
  metrics: ScoringMetrics,
  votes: VoteTally,
  config: ElectionScoringConfig,
): ElectionDimensionScores {
  const appraisal = clampScore(metrics.appraisalScoreRate);
  const exam = clampScore(metrics.examScoreRate);
  const required = metrics.skillRequired ?? 0;
  const skill = required > 0 ? clampScore(((metrics.skillMet ?? 0) / required) * 100) : 100;
  const months = metrics.seniorityMonths ?? 0;
  const seniority = clampScore((months / Math.max(1, config.targetSeniorityMonths)) * 100);
  const valid = votes.approve + votes.reject;
  const vote = valid > 0 ? clampScore((votes.approve / valid) * 100) : 0;
  return {
    appraisal: round2(appraisal),
    exam: round2(exam),
    skill: round2(skill),
    seniority: round2(seniority),
    vote: round2(vote),
  };
}

/** 客观分：考核/考试/技能/工龄 按各自权重归一化（分母不含评议权重） */
export function computeObjectiveScore(
  dim: ElectionDimensionScores,
  weights: ElectionScoringWeights,
): number {
  const total = weights.appraisal + weights.exam + weights.skill + weights.seniority;
  if (total <= 0) return 0;
  return round2(
    (dim.appraisal * weights.appraisal +
      dim.exam * weights.exam +
      dim.skill * weights.skill +
      dim.seniority * weights.seniority) /
      total,
  );
}

/** 最终分：五维加权，权重合计 100 */
export function computeFinalScore(
  dim: ElectionDimensionScores,
  weights: ElectionScoringWeights,
): number {
  return round2(
    (dim.appraisal * weights.appraisal +
      dim.exam * weights.exam +
      dim.skill * weights.skill +
      dim.seniority * weights.seniority +
      dim.vote * weights.vote) /
      100,
  );
}

export interface RankableRow {
  employeeId: string;
  employeeNo: string;
  finalScore: number;
  objectiveScore: number;
  seniorityMonths: number | null;
}

/** 排名：最终分 → 客观分 → 工龄 → 工号（升序） */
export function rankRows<T extends RankableRow>(rows: T[]): Array<T & { rank: number }> {
  const sorted = [...rows].sort(
    (a, b) =>
      b.finalScore - a.finalScore ||
      b.objectiveScore - a.objectiveScore ||
      (b.seniorityMonths ?? 0) - (a.seniorityMonths ?? 0) ||
      a.employeeNo.localeCompare(b.employeeNo),
  );
  return sorted.map((row, index) => ({ ...row, rank: index + 1 }));
}

export interface ElectableRow extends RankableRow {
  /** 分组键：班组；无班组退回部门 */
  teamKey: string;
}

/**
 * 按名额与连任上限选出当选人。
 * history: `employeeId:teamKey` → 未终止的历史任期数（>= maxTerms 视为连任超限）。
 */
export function electRows<T extends ElectableRow>(
  rows: T[],
  config: ElectionScoringConfig,
  history: Map<string, number>,
): { elected: Set<string>; skipped: Set<string> } {
  const elected = new Set<string>();
  const skipped = new Set<string>();
  const allowed = (row: T): boolean =>
    (history.get(`${row.employeeId}:${row.teamKey}`) ?? 0) < config.maxTerms;

  if (config.quotaMode === 'OVERALL') {
    for (const row of rows) {
      if (elected.size >= config.quotaOverall) break;
      if (!allowed(row)) {
        skipped.add(row.employeeId);
        continue;
      }
      elected.add(row.employeeId);
    }
    return { elected, skipped };
  }

  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const list = groups.get(row.teamKey) ?? [];
    list.push(row);
    groups.set(row.teamKey, list);
  }
  for (const list of groups.values()) {
    let picked = 0;
    for (const row of list) {
      if (picked >= config.quotaPerTeam) break;
      if (!allowed(row)) {
        skipped.add(row.employeeId);
        continue;
      }
      elected.add(row.employeeId);
      picked += 1;
    }
  }
  return { elected, skipped };
}

/** UTC 自然月加减（月末对齐） */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

/** 任期窗口：起始 = 公示结束次日；结束 = 起始 + termMonths 个月 − 1 天 */
export function termWindow(publishEndAt: Date, termMonths: number): { startDate: Date; endDate: Date } {
  const startDate = new Date(
    Date.UTC(publishEndAt.getUTCFullYear(), publishEndAt.getUTCMonth(), publishEndAt.getUTCDate() + 1),
  );
  const endDate = addMonths(startDate, termMonths);
  endDate.setUTCDate(endDate.getUTCDate() - 1);
  return { startDate, endDate };
}

/** 配置校验：返回第一个不合法的字段说明；合法返回 null */
export function validateScoringConfig(config: ElectionScoringConfig): string | null {
  const w = config.weights;
  const items: Array<[string, number]> = [
    ['weights.appraisal', w.appraisal],
    ['weights.exam', w.exam],
    ['weights.skill', w.skill],
    ['weights.seniority', w.seniority],
    ['weights.vote', w.vote],
  ];
  for (const [name, value] of items) {
    if (!Number.isInteger(value) || value < 0 || value > 100) return `${name} 须为 0–100 的整数`;
  }
  const sum = w.appraisal + w.exam + w.skill + w.seniority + w.vote;
  if (sum !== 100) return `五维权重合计须为 100（当前 ${sum}）`;
  if (config.quotaMode !== 'PER_TEAM' && config.quotaMode !== 'OVERALL') return 'quotaMode 不合法';
  const ranges: Array<[string, number, { min: number; max: number }]> = [
    ['targetSeniorityMonths', config.targetSeniorityMonths, ELECTION_SCORING_LIMITS.targetSeniorityMonths],
    ['quotaPerTeam', config.quotaPerTeam, ELECTION_SCORING_LIMITS.quotaPerTeam],
    ['quotaOverall', config.quotaOverall, ELECTION_SCORING_LIMITS.quotaOverall],
    ['voteDays', config.voteDays, ELECTION_SCORING_LIMITS.voteDays],
    ['publishDays', config.publishDays, ELECTION_SCORING_LIMITS.publishDays],
    ['termMonths', config.termMonths, ELECTION_SCORING_LIMITS.termMonths],
    ['maxTerms', config.maxTerms, ELECTION_SCORING_LIMITS.maxTerms],
  ];
  for (const [name, value, limit] of ranges) {
    if (!Number.isInteger(value) || value < limit.min || value > limit.max) {
      return `${name} 须为 ${limit.min}–${limit.max} 的整数`;
    }
  }
  return null;
}