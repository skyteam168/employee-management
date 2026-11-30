/**
 * 考核分布统计（M6-21 P1-⑥⑦⑭）——纯函数，便于探针与单测直接复算。
 *
 * 口径（写进 MCP 工具描述，Agent 不必猜）：
 * 1. 只统计「生效状态」的记录（默认 APPROVED + APPEALING，即已定稿），DRAFT / SUBMITTED / REJECTED 计入
 *    `dataQuality.ignoredStatusCount`，不参与分布；
 * 2. 同一员工同一考核期间（periodStart 相同）存在多条生效记录时，只保留最新一条（复核时间 → 创建时间倒序），
 *    其余进 `dataQuality.duplicates`，避免 A/B 人数被重复记录放大；
 * 3. `coverage` 分母 = 数据范围内在职（PROBATION / ACTIVE）员工，分子 = 去重后的已评人数；
 * 4. `periodCount` 按「实际生效的考核期间去重」计数，同时给出 `periodLabel`（按 N 期）。
 */

export const APPRAISAL_GROUP_BY = ['dept', 'team', 'grade', 'month'] as const;

export type AppraisalDistributionGroupBy = (typeof APPRAISAL_GROUP_BY)[number];

/** 未挂部门 / 班组时的归集键 */
export const NO_GROUP_KEY = '__EMPTY__';
export const NO_GRADE_KEY = 'UNGRADED';

/** 参与统计的一条考核记录（已由仓储投影好） */
export interface AppraisalDistributionRow {
  id: string;
  code: string;
  employeeId: string;
  employeeNo: string;
  displayName: string;
  deptId: string | null;
  departmentId: string | null;
  teamId: string | null;
  gradeLevel: string | null;
  gradeNameZh: string | null;
  periodStart: string;
  periodEnd: string;
  totalScore: number;
  maxScore: number;
  status: string;
  /** reviewedAt ?? createdAt（ISO），用于同期间多条时取最新 */
  effectiveAt: string;
}

/** coverage 分母成员：数据范围内在职员工 */
export interface AppraisalDistributionEmployee {
  id: string;
  deptId: string;
  departmentId: string | null;
  teamId: string | null;
}

export interface AppraisalDistributionGroup {
  key: string;
  label: string;
  /** 该组有效记录条数（去重后） */
  recordCount: number;
  /** 应评人数（该组范围内在职员工）；groupBy=grade 时为 null */
  employeeCount: number | null;
  /** 已评人数（去重后） */
  appraisedEmployeeCount: number;
  /** 覆盖率 %（appraised / employeeCount）；groupBy=grade 时为 null */
  coverageRate: number | null;
  /** 等级 → 人数 */
  distribution: Record<string, number>;
  /** 未定级人数 */
  ungradedCount: number;
  /** 平均得分率 % */
  avgScoreRate: number;
}

export interface AppraisalDuplicateGroup {
  employeeNo: string;
  displayName: string;
  periodStart: string;
  periodEnd: string;
  recordCodes: string[];
  keptCode: string;
  gradeLevel: string | null;
}

export interface AppraisalDistributionResult {
  groupBy: AppraisalDistributionGroupBy;
  periodCount: number;
  /** 「按 N 期」：周期口径显式可读，避免 Agent 自行乘除 */
  periodLabel: string;
  periods: Array<{ periodStart: string; periodEnd: string; recordCount: number }>;
  total: {
    recordCount: number;
    employeeCount: number | null;
    appraisedEmployeeCount: number;
    coverageRate: number | null;
    distribution: Record<string, number>;
    ungradedCount: number;
    avgScoreRate: number;
  };
  groups: AppraisalDistributionGroup[];
  dataQuality: {
    candidateRowCount: number;
    /** 生效状态（未去重）的原始行数 */
    effectiveRawRowCount: number;
    /** 去重后实际计入分布的行数 */
    effectiveRowCount: number;
    ignoredStatusCount: number;
    /** 同员工同期间的重复组数 */
    duplicateCount: number;
    /** 因去重被丢弃的行数 */
    duplicateRowCount: number;
    duplicates: AppraisalDuplicateGroup[];
    note: string;
  };
  coverage: {
    employeeCount: number;
    appraisedEmployeeCount: number;
    missingEmployeeCount: number;
    coverageRate: number;
    note: string;
  };
  config: {
    effectiveStatuses: string[];
    gradeOrder: string[];
    gradeSource: string;
    groupByLabelZh: string;
  };
}

const round1 = (value: number): number => Math.round(value * 10) / 10;
const round2 = (value: number): number => Math.round(value * 100) / 100;

const GROUP_LABEL: Record<AppraisalDistributionGroupBy, string> = {
  dept: '按部门（三级部门优先，未设三级部门取任职部门）',
  team: '按班组',
  grade: '按考核等级',
  month: '按考核期起始月',
};

/** 记录归属的组键（dept / team / month） */
function groupKeyOf(
  row: { deptId: string | null; departmentId: string | null; teamId: string | null; periodStart: string },
  groupBy: Exclude<AppraisalDistributionGroupBy, 'grade'>,
): string {
  if (groupBy === 'dept') return row.departmentId ?? row.deptId ?? NO_GROUP_KEY;
  if (groupBy === 'team') return row.teamId ?? NO_GROUP_KEY;
  return row.periodStart.slice(0, 7);
}

function employeeGroupKey(
  employee: AppraisalDistributionEmployee,
  groupBy: AppraisalDistributionGroupBy,
): string {
  if (groupBy === 'month') return NO_GROUP_KEY;
  if (groupBy === 'dept') return employee.departmentId ?? employee.deptId;
  return employee.teamId ?? NO_GROUP_KEY;
}

/** 期间键：只按日期部分比较，避免同一期间不同时分被当成两期 */
const periodKeyOf = (periodStart: string): string => periodStart.slice(0, 10);

/**
 * 主入口：去重 → 分组 → 分布 → 覆盖率。
 * rows 需按 effectiveAt 倒序传入（仓储已排序）；这里仍按 effectiveAt 再排一次，保证纯函数可独立调用。
 */
export function buildAppraisalDistribution(params: {
  rows: AppraisalDistributionRow[];
  employees: AppraisalDistributionEmployee[];
  groupBy: AppraisalDistributionGroupBy;
  effectiveStatuses: string[];
  gradeOrder?: string[];
  /** 部门 / 班组 id → 名称（由 Service 从组织表解析） */
  groupLabels?: Record<string, string>;
}): AppraisalDistributionResult {
  const { rows, employees, groupBy } = params;
  const effectiveStatuses = params.effectiveStatuses;
  const gradeOrder = params.gradeOrder ?? [];

  const ignored = rows.filter((row) => !effectiveStatuses.includes(row.status));
  const candidates = rows
    .filter((row) => effectiveStatuses.includes(row.status))
    .slice()
    .sort((a, b) => (a.effectiveAt === b.effectiveAt ? 0 : a.effectiveAt < b.effectiveAt ? 1 : -1));

  // ---------- 1. 同员工同期间去重 ----------
  const byEmployeePeriod = new Map<string, AppraisalDistributionRow[]>();
  for (const row of candidates) {
    const key = `${row.employeeId}|${periodKeyOf(row.periodStart)}`;
    const list = byEmployeePeriod.get(key);
    if (list) list.push(row);
    else byEmployeePeriod.set(key, [row]);
  }

  const effective: AppraisalDistributionRow[] = [];
  const duplicates: AppraisalDuplicateGroup[] = [];
  for (const list of byEmployeePeriod.values()) {
    const [kept, ...dropped] = list; // list 已按 effectiveAt 倒序
    effective.push(kept);
    if (dropped.length > 0) {
      duplicates.push({
        employeeNo: kept.employeeNo,
        displayName: kept.displayName,
        periodStart: kept.periodStart.slice(0, 10),
        periodEnd: kept.periodEnd.slice(0, 10),
        recordCodes: list.map((item) => item.code),
        keptCode: kept.code,
        gradeLevel: kept.gradeLevel,
      });
    }
  }

  // ---------- 2. 期间口径 ----------
  const periodMap = new Map<string, { periodStart: string; periodEnd: string; recordCount: number }>();
  for (const row of effective) {
    const key = `${periodKeyOf(row.periodStart)}~${periodKeyOf(row.periodEnd)}`;
    const hit = periodMap.get(key);
    if (hit) hit.recordCount += 1;
    else
      periodMap.set(key, {
        periodStart: row.periodStart.slice(0, 10),
        periodEnd: row.periodEnd.slice(0, 10),
        recordCount: 1,
      });
  }
  const periods = [...periodMap.values()].sort((a, b) => (a.periodStart < b.periodStart ? 1 : -1));

  // ---------- 3. 等级序（A/B/C/D…，未定级垫底） ----------
  const observedGrades = [...new Set(effective.map((row) => row.gradeLevel ?? NO_GRADE_KEY))];
  const orderedGrades = [
    ...gradeOrder.filter((grade) => observedGrades.includes(grade)),
    ...observedGrades
      .filter((grade) => !gradeOrder.includes(grade) && grade !== NO_GRADE_KEY)
      .sort((a, b) => a.localeCompare(b)),
    ...(observedGrades.includes(NO_GRADE_KEY) || effective.length === 0 ? [NO_GRADE_KEY] : []),
  ];
  const emptyDistribution = (): Record<string, number> =>
    Object.fromEntries(orderedGrades.map((grade) => [grade, 0]));

  const gradeNameOf = new Map<string, string>();
  for (const row of effective) {
    if (row.gradeLevel && row.gradeNameZh) gradeNameOf.set(row.gradeLevel, row.gradeNameZh);
  }

  const scoreRateOf = (row: AppraisalDistributionRow): number | null =>
    row.maxScore > 0 ? (row.totalScore / row.maxScore) * 100 : null;

  // ---------- 4. 分布累加 ----------
  const distributionOf = (list: AppraisalDistributionRow[]) => {
    const distribution = emptyDistribution();
    let ungradedCount = 0;
    for (const row of list) {
      const grade = row.gradeLevel ?? NO_GRADE_KEY;
      distribution[grade] = (distribution[grade] ?? 0) + 1;
      if (!row.gradeLevel) ungradedCount += 1;
    }
    return { distribution, ungradedCount };
  };

  const avgRateOf = (list: AppraisalDistributionRow[]): number => {
    const rates = list.map(scoreRateOf).filter((value): value is number => value !== null);
    return rates.length === 0 ? 0 : round2(rates.reduce((sum, value) => sum + value, 0) / rates.length);
  };

  const appraisedIds = new Set(effective.map((row) => row.employeeId));
  const totalDistribution = distributionOf(effective);

  // ---------- 5. 分组 ----------
  const groups: AppraisalDistributionGroup[] = [];

  if (groupBy === 'grade') {
    for (const grade of orderedGrades) {
      const list = effective.filter((row) => (row.gradeLevel ?? NO_GRADE_KEY) === grade);
      groups.push({
        key: grade,
        label: grade === NO_GRADE_KEY ? '未定级' : (gradeNameOf.get(grade) ?? grade),
        recordCount: list.length,
        employeeCount: null,
        appraisedEmployeeCount: new Set(list.map((row) => row.employeeId)).size,
        coverageRate: null,
        distribution: { [grade]: list.length },
        ungradedCount: grade === NO_GRADE_KEY ? list.length : 0,
        avgScoreRate: avgRateOf(list),
      });
    }
  } else {
    const employeeCountMap = new Map<string, number>();
    // month 维度没有「应评人数」口径（期间与员工不是一对多关系），只统计已评
    for (const employee of groupBy === 'month' ? [] : employees) {
      const key = employeeGroupKey(employee, groupBy);
      employeeCountMap.set(key, (employeeCountMap.get(key) ?? 0) + 1);
    }

    const recordMap = new Map<string, AppraisalDistributionRow[]>();
    for (const row of effective) {
      const key = groupKeyOf(row, groupBy);
      const list = recordMap.get(key);
      if (list) list.push(row);
      else recordMap.set(key, [row]);
    }

    const labels = new Map<string, string>();
    for (const key of new Set([
      ...[...recordMap.keys()],
      ...[...employeeCountMap.keys()],
    ])) {
      const name = params.groupLabels?.[key];
      labels.set(key, name ?? (key === NO_GROUP_KEY ? '未归属' : key));
    }

    const keys = new Set<string>([...recordMap.keys(), ...employeeCountMap.keys()]);
    const sortedKeys = [...keys]
      .filter((key) => recordMap.has(key) || (employeeCountMap.get(key) ?? 0) > 0)
      .sort((a, b) => {
        if (groupBy === 'month') return a < b ? 1 : -1;
        const diff = (recordMap.get(b)?.length ?? 0) - (recordMap.get(a)?.length ?? 0);
        return diff !== 0 ? diff : a.localeCompare(b);
      });

    for (const key of sortedKeys) {
      const list = recordMap.get(key) ?? [];
      const { distribution, ungradedCount } = distributionOf(list);
      const appraisedInGroup = new Set(list.map((row) => row.employeeId)).size;
      const employeeCount = key === NO_GROUP_KEY ? 0 : (employeeCountMap.get(key) ?? 0);
      groups.push({
        key,
        label: labels.get(key) ?? (key === NO_GROUP_KEY ? '未归属' : key),
        recordCount: list.length,
        employeeCount,
        appraisedEmployeeCount: appraisedInGroup,
        coverageRate: employeeCount > 0 ? round1((appraisedInGroup / employeeCount) * 100) : null,
        distribution,
        ungradedCount,
        avgScoreRate: avgRateOf(list),
      });
    }
  }

  // ---------- 6. 覆盖率 ----------
  const employeeIds = new Set(employees.map((employee) => employee.id));
  const gradedInScope = [...appraisedIds].filter((id) => employeeIds.has(id)).length;
  const employeeCount = employeeIds.size;
  const missingEmployeeCount = Math.max(employeeCount - gradedInScope, 0);
  const coverageRate = employeeCount > 0 ? round1((gradedInScope / employeeCount) * 100) : 0;

  const coverageNote =
    employeeCount === 0
      ? '数据范围内没有在职员工（PROBATION / ACTIVE），无法计算覆盖率；若指定了部门，请确认该部门下是否有在职员工'
      : `覆盖率 = 已评人数 ${gradedInScope} ÷ 范围内在职员工 ${employeeCount}；未评 ${missingEmployeeCount} 人`;

  return {
    groupBy,
    periodCount: periods.length,
    periodLabel: `按 ${periods.length} 期`,
    periods,
    total: {
      recordCount: effective.length,
      employeeCount: groupBy === 'grade' ? null : employeeCount,
      appraisedEmployeeCount: appraisedIds.size,
      coverageRate: groupBy === 'grade' ? null : coverageRate,
      distribution: totalDistribution.distribution,
      ungradedCount: totalDistribution.ungradedCount,
      avgScoreRate: avgRateOf(effective),
    },
    groups,
    dataQuality: {
      candidateRowCount: rows.length,
      effectiveRawRowCount: candidates.length,
      effectiveRowCount: effective.length,
      ignoredStatusCount: ignored.length,
      duplicateCount: duplicates.length,
      duplicateRowCount: candidates.length - effective.length,
      duplicates: duplicates.slice(0, 50),
      note:
        duplicates.length > 0
          ? `同员工同期间存在 ${duplicates.length} 组重复记录（共 ${candidates.length - effective.length} 条未重复计入），每组只按最新一条计入（keptCode），其余列在 duplicates；另 ${ignored.length} 条非生效状态未计入`
          : `无同员工同期间重复记录；非生效状态 ${ignored.length} 条未计入`,
    },
    coverage: {
      employeeCount,
      appraisedEmployeeCount: gradedInScope,
      missingEmployeeCount,
      coverageRate,
      note: coverageNote,
    },
    config: {
      effectiveStatuses,
      gradeOrder: orderedGrades.filter((grade) => grade !== NO_GRADE_KEY),
      gradeSource: '记录快照的 gradeLevel / gradeNameZh（考核模板等级）',
      groupByLabelZh: GROUP_LABEL[groupBy],
    },
  };
}