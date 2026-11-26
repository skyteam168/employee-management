import {
  ELECTION_APPRAISAL_DEFAULT_COUNT,
  ELECTION_APPRAISAL_DEFAULT_GRADES,
  ELECTION_APPRAISAL_MAX_COUNT,
  ELECTION_APPRAISAL_MAX_GRADES,
  ELECTION_APPRAISAL_MIN_COUNT,
  ELECTION_EXAM_DEFAULT_MIN_SAMPLE,
  ELECTION_EXAM_DEFAULT_PASS_RATE,
  ELECTION_EXAM_DEFAULT_SCORE_RATE,
  ELECTION_EXAM_DEFAULT_WINDOW_DAYS,
  ELECTION_EXAM_MAX_MIN_SAMPLE,
  ELECTION_EXAM_MAX_WINDOW_DAYS,
  ELECTION_EXAM_MIN_MIN_SAMPLE,
  ELECTION_EXAM_MIN_WINDOW_DAYS,
  ELECTION_SENIORITY_DEFAULT_MONTHS,
  ELECTION_SENIORITY_MAX_MONTHS,
  ELECTION_SENIORITY_MIN_MONTHS,
  ELECTION_SKILL_MAX_LEVEL,
  ELECTION_SKILL_MIN_LEVEL,
  ERRORS,
  type ElectionAppraisalParams,
  type ElectionExamParams,
  type ElectionFailReason,
  type ElectionRule,
  type ElectionRuleType,
  type ElectionSeniorityParams,
  type ElectionSkillParams,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';

/**
 * 评选资格门槛判定（M4-04）。全部为纯函数：输入指标 + 阈值，输出通过与否 + 淘汰原因码，
 * 便于用冒烟脚本对边界逐条核对（工龄 11/12 个月、考核 1 次 vs 2 次、考试样本不足、技能缺失）。
 */

export const ELECTION_RULE_TYPES: ElectionRuleType[] = ['SENIORITY', 'APPRAISAL', 'EXAM', 'SKILL'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function badRule(detail: string): never {
  throw new BizException(ERRORS.ELECT_RULE_INVALID, detail);
}

function isInt(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isRate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100;
}

/** 四类门槛的默认配置（新建批次时写入 4 行） */
export function defaultRules(): ElectionRule[] {
  return [
    {
      type: 'SENIORITY',
      enabled: true,
      params: { minMonths: ELECTION_SENIORITY_DEFAULT_MONTHS },
    },
    {
      type: 'APPRAISAL',
      enabled: true,
      params: {
        periodCount: ELECTION_APPRAISAL_DEFAULT_COUNT,
        acceptedGrades: [...ELECTION_APPRAISAL_DEFAULT_GRADES],
      },
    },
    {
      type: 'EXAM',
      enabled: true,
      params: {
        windowDays: ELECTION_EXAM_DEFAULT_WINDOW_DAYS,
        minSample: ELECTION_EXAM_DEFAULT_MIN_SAMPLE,
        minScoreRate: ELECTION_EXAM_DEFAULT_SCORE_RATE,
        minPassRate: ELECTION_EXAM_DEFAULT_PASS_RATE,
      },
    },
    {
      type: 'SKILL',
      enabled: true,
      params: { mode: 'POSITION', skillId: null, minLevel: null },
    },
  ];
}

/**
 * 校验并归一化前端提交的 4 条规则：
 * - 必须恰好覆盖四类各一次（缺/重/未知类型 → 5005）；
 * - 各类型阈值必须落在允许区间（越界 → 5005）；
 * - 返回的 params 只保留已知字段，避免脏字段写库。
 */
export function normalizeRules(input: unknown): ElectionRule[] {
  if (!Array.isArray(input) || input.length !== ELECTION_RULE_TYPES.length) {
    badRule('rules 必须包含 4 条门槛（工龄 / 考核 / 考试 / 技能）');
  }
  const seen = new Set<ElectionRuleType>();
  const out: ElectionRule[] = [];
  for (const raw of input as Array<Record<string, unknown>>) {
    const type = raw?.type as ElectionRuleType;
    if (!ELECTION_RULE_TYPES.includes(type)) badRule(`未知门槛类型：${String(raw?.type)}`);
    if (seen.has(type)) badRule(`门槛类型重复：${type}`);
    seen.add(type);
    if (typeof raw.enabled !== 'boolean') badRule(`${type} 的 enabled 必须为布尔值`);
    out.push({ type, enabled: raw.enabled, params: normalizeParams(type, raw.params) } as ElectionRule);
  }
  for (const type of ELECTION_RULE_TYPES) {
    if (!seen.has(type)) badRule(`缺少门槛类型：${type}`);
  }
  return sortRules(out);
}

function normalizeParams(type: ElectionRuleType, params: unknown): ElectionRule['params'] {
  const p = (params ?? {}) as Record<string, unknown>;
  switch (type) {
    case 'SENIORITY': {
      const minMonths = p.minMonths;
      if (!isInt(minMonths, ELECTION_SENIORITY_MIN_MONTHS, ELECTION_SENIORITY_MAX_MONTHS)) {
        badRule(
          `工龄门槛须为 ${ELECTION_SENIORITY_MIN_MONTHS}–${ELECTION_SENIORITY_MAX_MONTHS} 的整数月`,
        );
      }
      return { minMonths } satisfies ElectionSeniorityParams;
    }
    case 'APPRAISAL': {
      const periodCount = p.periodCount;
      const gradesRaw = p.acceptedGrades;
      if (!isInt(periodCount, ELECTION_APPRAISAL_MIN_COUNT, ELECTION_APPRAISAL_MAX_COUNT)) {
        badRule(`考核次数须为 ${ELECTION_APPRAISAL_MIN_COUNT}–${ELECTION_APPRAISAL_MAX_COUNT} 的整数`);
      }
      if (!Array.isArray(gradesRaw) || gradesRaw.length === 0 || gradesRaw.length > ELECTION_APPRAISAL_MAX_GRADES) {
        badRule(`允许等级须为 1–${ELECTION_APPRAISAL_MAX_GRADES} 个非空等级`);
      }
      const acceptedGrades = Array.from(
        new Set(
          (gradesRaw as unknown[]).map((g) => {
            if (typeof g !== 'string' || g.trim().length === 0 || g.trim().length > 16) {
              badRule('允许等级必须是 1–16 个字符的字符串');
            }
            return g.trim();
          }),
        ),
      );
      if (acceptedGrades.length === 0) badRule('允许等级不能为空');
      return { periodCount, acceptedGrades } satisfies ElectionAppraisalParams;
    }
    case 'EXAM': {
      const windowDays = p.windowDays;
      const minSample = p.minSample;
      const minScoreRate = p.minScoreRate;
      const minPassRate = p.minPassRate;
      if (!isInt(windowDays, ELECTION_EXAM_MIN_WINDOW_DAYS, ELECTION_EXAM_MAX_WINDOW_DAYS)) {
        badRule(`考试回溯天数须为 ${ELECTION_EXAM_MIN_WINDOW_DAYS}–${ELECTION_EXAM_MAX_WINDOW_DAYS} 的整数`);
      }
      if (!isInt(minSample, ELECTION_EXAM_MIN_MIN_SAMPLE, ELECTION_EXAM_MAX_MIN_SAMPLE)) {
        badRule(`考试最少场次须为 ${ELECTION_EXAM_MIN_MIN_SAMPLE}–${ELECTION_EXAM_MAX_MIN_SAMPLE} 的整数`);
      }
      if (!isRate(minScoreRate)) badRule('考试得分率门槛须为 0–100 的数值');
      if (!isRate(minPassRate)) badRule('考试通过率门槛须为 0–100 的数值');
      return { windowDays, minSample, minScoreRate, minPassRate } satisfies ElectionExamParams;
    }
    case 'SKILL': {
      const mode = p.mode;
      if (mode !== 'POSITION' && mode !== 'SKILL') badRule('技能取数方式须为 POSITION 或 SKILL');
      if (mode === 'POSITION') {
        return { mode, skillId: null, minLevel: null } satisfies ElectionSkillParams;
      }
      const skillId = p.skillId;
      const minLevel = p.minLevel;
      if (typeof skillId !== 'string' || !UUID.test(skillId)) badRule('指定技能时 skillId 必填且为合法 id');
      if (!isInt(minLevel, ELECTION_SKILL_MIN_LEVEL, ELECTION_SKILL_MAX_LEVEL)) {
        badRule(`技能最低等级须为 ${ELECTION_SKILL_MIN_LEVEL}–${ELECTION_SKILL_MAX_LEVEL} 的整数`);
      }
      return { mode, skillId, minLevel } satisfies ElectionSkillParams;
    }
    default:
      return badRule(`未知门槛类型：${String(type)}`);
  }
}

/** 固定顺序：工龄 → 考核 → 考试 → 技能（前端按此顺序展示） */
export function sortRules(rules: ElectionRule[]): ElectionRule[] {
  return [...rules].sort(
    (a, b) => ELECTION_RULE_TYPES.indexOf(a.type) - ELECTION_RULE_TYPES.indexOf(b.type),
  );
}

/** 门槛规则 → 判定用阈值（未启用的返回 null） */
export function pickRule<T extends ElectionRuleType>(
  rules: ElectionRule[],
  type: T,
): Extract<ElectionRule, { type: T }> | null {
  const found = rules.find((r) => r.type === type) as Extract<ElectionRule, { type: T }> | undefined;
  return found && found.enabled ? found : null;
}

/** 工龄：baseDate − hireDate，按月计、不足一月舍去 */
export function monthsBetween(from: Date, to: Date): number {
  let months = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
  if (to.getDate() < from.getDate()) months -= 1;
  return Math.max(0, months);
}

export interface SeniorityOutcome {
  months: number | null;
  passed: boolean;
  reason?: ElectionFailReason;
}

/** 门槛一：工龄 */
export function evaluateSeniority(
  hireDate: Date | null,
  baseDate: Date,
  rule: ElectionSeniorityParams | null,
): SeniorityOutcome {
  const months = hireDate ? monthsBetween(hireDate, baseDate) : null;
  if (!rule) return { months, passed: true };
  if (months === null) return { months, passed: false, reason: 'SENIORITY_MISSING' };
  return months >= rule.minMonths ? { months, passed: true } : { months, passed: false, reason: 'SENIORITY_NOT_ENOUGH' };
}

export interface AppraisalSample {
  gradeLevel: string | null;
  scoreRate: number;
}

export interface AppraisalOutcome {
  grades: string[];
  scoreRate: number | null;
  passed: boolean;
  reason?: ElectionFailReason;
}

/** 门槛二：考核等级（最近 N 次均为允许等级） */
export function evaluateAppraisal(
  samples: AppraisalSample[],
  rule: ElectionAppraisalParams | null,
): AppraisalOutcome {
  const sorted = [...samples];
  const grades = sorted.map((s) => s.gradeLevel ?? '').filter((g) => g.length > 0);
  const scoreRate =
    sorted.length > 0
      ? round2(sorted.reduce((sum, s) => sum + s.scoreRate, 0) / sorted.length)
      : null;
  if (!rule) return { grades, scoreRate, passed: true };
  if (sorted.length < rule.periodCount) {
    return { grades, scoreRate, passed: false, reason: 'APPRAISAL_INSUFFICIENT' };
  }
  const accepted = new Set(rule.acceptedGrades);
  const low = sorted.slice(0, rule.periodCount).some((s) => !s.gradeLevel || !accepted.has(s.gradeLevel));
  return low
    ? { grades, scoreRate, passed: false, reason: 'APPRAISAL_GRADE_LOW' }
    : { grades, scoreRate, passed: true };
}

export interface ExamStat {
  sampleCount: number;
  scoreRate: number | null;
  passRate: number | null;
}

export interface ExamOutcome extends ExamStat {
  passed: boolean;
  reason?: ElectionFailReason;
}

/** 门槛三：考试成绩（均值 + 通过率 + 样本量） */
export function evaluateExam(stat: ExamStat, rule: ElectionExamParams | null): ExamOutcome {
  if (!rule) return { ...stat, passed: true };
  if (stat.sampleCount < rule.minSample) {
    return { ...stat, passed: false, reason: 'EXAM_SAMPLE_INSUFFICIENT' };
  }
  const scoreRate = stat.scoreRate ?? 0;
  const passRate = stat.passRate ?? 0;
  if (scoreRate < rule.minScoreRate) {
    return { ...stat, passed: false, reason: 'EXAM_SCORE_LOW' };
  }
  if (passRate < rule.minPassRate) {
    return { ...stat, passed: false, reason: 'EXAM_PASS_RATE_LOW' };
  }
  return { ...stat, passed: true };
}

export interface SkillOutcome {
  skillLevel: number | null;
  requiredSkillLevel: number | null;
  passed: boolean;
  reason?: ElectionFailReason;
}

/**
 * 门槛四：技能等级
 * - POSITION：岗位技能要求逐项 `level >= requiredLevel`，全部满足才通过；岗位无要求视为通过；
 *   快照（skillLevel / requiredSkillLevel）取「余量最小的那一项」，保证数值可直接比较。
 * - SKILL：指定技能 `level >= minLevel`，无该技能记录判「无技能记录」。
 */
export function evaluateSkill(
  levels: Map<string, number>,
  requirements: Array<{ skillId: string; requiredLevel: number }>,
  rule: ElectionSkillParams | null,
): SkillOutcome {
  if (!rule) {
    return { skillLevel: null, requiredSkillLevel: null, passed: true };
  }
  if (rule.mode === 'SKILL') {
    const skillId = rule.skillId as string;
    const minLevel = rule.minLevel as number;
    const level = levels.get(skillId) ?? null;
    if (level === null) {
      return { skillLevel: null, requiredSkillLevel: minLevel, passed: false, reason: 'SKILL_MISSING' };
    }
    return level >= minLevel
      ? { skillLevel: level, requiredSkillLevel: minLevel, passed: true }
      : { skillLevel: level, requiredSkillLevel: minLevel, passed: false, reason: 'SKILL_NOT_ENOUGH' };
  }

  if (requirements.length === 0) {
    // 岗位未配置技能要求：门槛对该员工不成立（统计里单独展示，便于先补数据）
    return { skillLevel: null, requiredSkillLevel: null, passed: true };
  }
  const missing = requirements.filter((r) => levels.get(r.skillId) === undefined);
  if (missing.length > 0) {
    // 有岗位要求技能但无该员工记录：等级留空，要求取缺项中的最高要求
    const requiredSkillLevel = Math.max(...missing.map((r) => r.requiredLevel));
    return { skillLevel: null, requiredSkillLevel, passed: false, reason: 'SKILL_MISSING' };
  }
  // 逐项比较后，快照取「余量最小（最弱）」的一项：own - required 最小，余量相同取自身等级更低者。
  // 这样 skillLevel >= requiredSkillLevel 与「全部满足」等价，前端/CSV 的「等级 / 要求」始终可比，
  // 不会出现已判定达标却显示 2 / 3 的歧义。
  const weakest = requirements.reduce((acc, r) => {
    const ownAcc = levels.get(acc.skillId) as number;
    const own = levels.get(r.skillId) as number;
    const marginAcc = ownAcc - acc.requiredLevel;
    const margin = own - r.requiredLevel;
    if (margin < marginAcc) return r;
    if (margin === marginAcc && own < ownAcc) return r;
    return acc;
  });
  const skillLevel = levels.get(weakest.skillId) as number;
  const requiredSkillLevel = weakest.requiredLevel;
  return skillLevel >= requiredSkillLevel
    ? { skillLevel, requiredSkillLevel, passed: true }
    : { skillLevel, requiredSkillLevel, passed: false, reason: 'SKILL_NOT_ENOUGH' };
}

/** 汇总四人判定：任一不通过即淘汰，原因按固定顺序合并 */
export function combineReasons(outcomes: Array<{ passed: boolean; reason?: ElectionFailReason }>): {
  eligible: boolean;
  failReasons: ElectionFailReason[];
} {
  const failReasons = outcomes
    .filter((o) => !o.passed && o.reason)
    .map((o) => o.reason as ElectionFailReason);
  return { eligible: failReasons.length === 0, failReasons };
}