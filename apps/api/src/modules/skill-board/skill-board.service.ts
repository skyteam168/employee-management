import { Injectable } from '@nestjs/common';
import {
  type SkillBoardCell,
  type SkillBoardSkillColumn,
  type SkillBoardSummary,
  type SkillBoardView,
  type SkillBoardWorkshopRow,
} from '@em/shared';
import type { RequestAuth } from '../../core/context/auth-context';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import { SkillBoardQueryDto } from './dto/skill-board.dto';
import { SkillBoardRepository } from './skill-board.repository';

/** 未挂车间的员工归集行的固定键（车间 id 为 null 时不能直接当 Map 键用） */
const NO_WORKSHOP_KEY = '__NO_WORKSHOP__';

interface WorkshopBucket {
  workshopId: string | null;
  employeeIds: Set<string>;
  assessedIds: Set<string>;
  gapIds: Set<string>;
  /** cells[skillIndex][level-1] = 人数 */
  cells: number[][];
}

const round1 = (value: number): number => Math.round(value * 10) / 10;
const round2 = (value: number): number => Math.round(value * 100) / 100;

/**
 * 技能矩阵看板用例（M1-07）。
 * 口径（写进前端说明，避免误读）：
 * - 分母 = 当前账号数据范围内的在职员工（试用 + 在职、未删除），按员工主档 `workshopId` 归到车间；
 * - 单元格人数 = 该车间内该技能达到对应等级的人数（1–5 级分别计数，持有 = 各级之和）；
 * - 缺口 = 已评定等级低于岗位应达等级（与 M1-06「技能证书」抽屉同一口径），只算已有评定记录的技能；
 * - 技能列受 keyword / category 筛选时，缺口与列合计随之只统计筛选后的技能。
 */
@Injectable()
export class SkillBoardService {
  constructor(
    private readonly repo: SkillBoardRepository,
    private readonly dataScope: DataScopeService,
  ) {}

  async overview(query: SkillBoardQueryDto, auth: RequestAuth): Promise<SkillBoardView> {
    const scopeWhere = this.dataScope.employeeWhere(auth.scope);
    const [employees, skills] = await Promise.all([
      this.repo.findActiveEmployees(scopeWhere, query.workshopId),
      this.repo.findSkills({ keyword: query.keyword, category: query.category }),
    ]);

    const employeeIds = employees.map((row) => row.id);
    const skillIds = skills.map((row) => row.id);
    const positionIds = [
      ...new Set(employees.map((row) => row.positionId).filter((id): id is string => !!id)),
    ];
    const workshopIds = [
      ...new Set(employees.map((row) => row.workshopId).filter((id): id is string => !!id)),
    ];

    const [assessments, requirements, workshops] = await Promise.all([
      this.repo.findAssessments(employeeIds, skillIds),
      this.repo.findRequirements(positionIds),
      this.repo.findWorkshops(workshopIds),
    ]);

    const skillIndex = new Map<string, number>();
    skills.forEach((skill, index) => skillIndex.set(skill.id, index));

    // 行桶：先按员工铺行，再累加评定
    const buckets = new Map<string, WorkshopBucket>();
    const globalAssessed = new Set<string>();
    const globalGap = new Set<string>();

    for (const employee of employees) {
      const key = employee.workshopId ?? NO_WORKSHOP_KEY;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          workshopId: employee.workshopId,
          employeeIds: new Set<string>(),
          assessedIds: new Set<string>(),
          gapIds: new Set<string>(),
          cells: skills.map(() => [0, 0, 0, 0, 0]),
        };
        buckets.set(key, bucket);
      }
      bucket.employeeIds.add(employee.id);
    }

    const employeeWorkshop = new Map(
      employees.map((row) => [row.id, row.workshopId ?? NO_WORKSHOP_KEY]),
    );
    const employeePosition = new Map(
      employees.map((row) => [row.id, row.positionId ?? null]),
    );
    const requiredLevelMap = new Map<string, number>();
    for (const req of requirements) {
      requiredLevelMap.set(`${req.positionId}|${req.skillId}`, req.requiredLevel);
    }

    for (const row of assessments) {
      const index = skillIndex.get(row.skillId);
      const bucket = buckets.get(employeeWorkshop.get(row.employeeId) ?? NO_WORKSHOP_KEY);
      if (index === undefined || !bucket) continue;
      const level = Math.min(Math.max(row.level, 1), 5);
      bucket.cells[index][level - 1] += 1;
      bucket.assessedIds.add(row.employeeId);
      globalAssessed.add(row.employeeId);

      const positionId = employeePosition.get(row.employeeId);
      if (positionId) {
        const required = requiredLevelMap.get(`${positionId}|${row.skillId}`);
        if (typeof required === 'number' && row.level < required) {
          bucket.gapIds.add(row.employeeId);
          globalGap.add(row.employeeId);
        }
      }
    }

    const skillColumns: SkillBoardSkillColumn[] = skills.map((skill) => ({
      id: skill.id,
      code: skill.code,
      nameZh: skill.nameZh,
      nameVi: skill.nameVi,
      nameEn: skill.nameEn,
      category: skill.category,
      totalHolders: 0,
      levelCounts: [0, 0, 0, 0, 0],
    }));

    const workshopRows: SkillBoardWorkshopRow[] = [];
    for (const bucket of buckets.values()) {
      const cells: SkillBoardCell[] = bucket.cells.map((counts, index) => {
        const holders = counts.reduce((sum, value) => sum + value, 0);
        const weighted = counts.reduce((sum, value, levelIndex) => sum + value * (levelIndex + 1), 0);
        const column = skillColumns[index];
        column.totalHolders += holders;
        counts.forEach((value, levelIndex) => {
          column.levelCounts[levelIndex] += value;
        });
        return {
          levelCounts: [...counts],
          holders,
          avgLevel: holders === 0 ? null : round2(weighted / holders),
        };
      });

      workshopRows.push({
        workshopId: bucket.workshopId,
        workshopCode: null,
        workshopNameZh: '未归属车间',
        workshopNameVi: 'Chưa gán xưởng',
        employeeCount: bucket.employeeIds.size,
        assessedEmployeeCount: bucket.assessedIds.size,
        coverageRate:
          bucket.employeeIds.size === 0
            ? 0
            : round1((bucket.assessedIds.size / bucket.employeeIds.size) * 100),
        gapEmployeeCount: bucket.gapIds.size,
        cells,
      });
    }

    // 行头：车间名称 + 排序（未归属车间置底）
    const workshopMap = new Map(workshops.map((dept) => [dept.id, dept]));
    for (const row of workshopRows) {
      if (!row.workshopId) continue;
      const dept = workshopMap.get(row.workshopId);
      if (!dept) continue;
      row.workshopCode = dept.code;
      row.workshopNameZh = dept.nameZh;
      row.workshopNameVi = dept.nameVi;
    }
    workshopRows.sort((left, right) => {
      if (!left.workshopId) return 1;
      if (!right.workshopId) return -1;
      const leftDept = workshopMap.get(left.workshopId);
      const rightDept = workshopMap.get(right.workshopId);
      const sortDiff = (leftDept?.sortOrder ?? 0) - (rightDept?.sortOrder ?? 0);
      if (sortDiff !== 0) return sortDiff;
      return left.workshopNameZh.localeCompare(right.workshopNameZh, 'zh-CN');
    });

    const assessmentCount = assessments.length;
    const summary: SkillBoardSummary = {
      employeeCount: employees.length,
      assessedEmployeeCount: globalAssessed.size,
      coverageRate:
        employees.length === 0 ? 0 : round1((globalAssessed.size / employees.length) * 100),
      skillCount: skillColumns.length,
      assessmentCount,
      gapEmployeeCount: globalGap.size,
      workshopCount: workshopRows.length,
    };

    return {
      summary,
      skills: skillColumns,
      workshops: workshopRows,
      generatedDate: new Date().toISOString().slice(0, 10),
    };
  }
}