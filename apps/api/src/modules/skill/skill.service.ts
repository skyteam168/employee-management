import { Injectable } from '@nestjs/common';
import type { Position, Skill, SkillLevel } from '@prisma/client';
import {
  ERRORS,
  type PositionOption,
  type PositionSkillMatrix,
  type SkillDetail,
  type SkillItem,
  type SkillLevelItem,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import {
  CreateSkillDto,
  SavePositionSkillsDto,
  SaveSkillLevelsDto,
  SkillQueryDto,
  UpdateSkillDto,
} from './dto/skill.dto';
import { SkillRepository } from './skill.repository';

type SkillWithCounts = Skill & {
  levels: SkillLevel[];
  _count: { employeeSkills: number; positionRequirements: number };
};

const toLevelItem = (row: SkillLevel): SkillLevelItem => ({
  level: row.level,
  descZh: row.descZh,
  descVi: row.descVi,
  descEn: row.descEn,
});

const toSkillItem = (row: SkillWithCounts): SkillItem => ({
  id: row.id,
  code: row.code,
  nameZh: row.nameZh,
  nameVi: row.nameVi,
  nameEn: row.nameEn,
  category: row.category,
  status: row.status,
  levelCount: row.levels.length,
  employeeCount: row._count.employeeSkills,
  requirementCount: row._count.positionRequirements,
  updatedAt: row.updatedAt.toISOString(),
});

const toPositionOption = (row: Position): PositionOption => ({
  id: row.id,
  code: row.code,
  nameZh: row.nameZh,
  nameVi: row.nameVi,
  deptId: row.deptId,
  level: row.level,
  status: row.status,
});

/**
 * 技能库与岗位要求矩阵用例（M1-05）。
 * - 等级固定 1–5 级，保存时整体提交 5 条，避免出现缺级
 * - 删除技能前检查员工评定与岗位要求引用，有引用直接 409，不做静默级联
 * - 岗位矩阵按岗位整体覆盖保存（事务内先删后建）
 */
@Injectable()
export class SkillService {
  constructor(private readonly repo: SkillRepository) {}

  async list(query: SkillQueryDto): Promise<SkillItem[]> {
    const rows = await this.repo.findAll(query);
    return rows.map(toSkillItem);
  }

  categories(): Promise<string[]> {
    return this.repo.categories();
  }

  async detail(id: string): Promise<SkillDetail> {
    const row = await this.repo.findById(id);
    if (!row) throw new BizException(ERRORS.SYS_NOT_FOUND, 'skill not found');
    return { ...toSkillItem(row), levels: row.levels.map(toLevelItem) };
  }

  async create(dto: CreateSkillDto): Promise<SkillDetail> {
    const existed = await this.repo.findByCode(dto.code);
    if (existed) throw new BizException(ERRORS.SYS_CONFLICT, `skill code ${dto.code} exists`);
    const created = await this.repo.create({
      code: dto.code,
      nameZh: dto.nameZh,
      nameVi: dto.nameVi,
      nameEn: dto.nameEn ?? null,
      category: dto.category ?? null,
    });
    // 新建技能默认给出 1–5 级占位说明，管理员随后可细化
    await this.repo.replaceLevels(
      created.id,
      [1, 2, 3, 4, 5].map((lv) => ({
        level: lv,
        descZh: `${created.nameZh} ${lv} 级`,
        descVi: `${created.nameVi} cấp ${lv}`,
      })),
    );
    return this.detail(created.id);
  }

  async update(id: string, dto: UpdateSkillDto): Promise<SkillItem> {
    await this.mustExist(id);
    const data: Record<string, unknown> = {};
    for (const key of ['nameZh', 'nameVi', 'nameEn', 'category', 'status'] as const) {
      if (dto[key] !== undefined) data[key] = dto[key];
    }
    const row = await this.repo.update(id, data);
    const withCounts = await this.repo.findById(row.id);
    return toSkillItem(withCounts as SkillWithCounts);
  }

  async remove(id: string): Promise<{ id: string }> {
    const row = await this.repo.findById(id);
    if (!row) throw new BizException(ERRORS.SYS_NOT_FOUND, 'skill not found');
    if (row._count.employeeSkills > 0) {
      throw new BizException(
        ERRORS.SYS_CONFLICT,
        `skill ${row.code} is referenced by ${row._count.employeeSkills} employee skill(s)`,
      );
    }
    if (row._count.positionRequirements > 0) {
      throw new BizException(
        ERRORS.SYS_CONFLICT,
        `skill ${row.code} is referenced by ${row._count.positionRequirements} position requirement(s)`,
      );
    }
    await this.repo.remove(id);
    return { id };
  }

  async saveLevels(id: string, dto: SaveSkillLevelsDto): Promise<SkillLevelItem[]> {
    await this.mustExist(id);
    const levels = [...dto.levels].sort((a, b) => a.level - b.level);
    const expected = [1, 2, 3, 4, 5];
    const actual = levels.map((item) => item.level);
    if (actual.length !== 5 || actual.some((lv, idx) => lv !== expected[idx])) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'levels must be exactly 1..5');
    }
    const rows = await this.repo.replaceLevels(id, levels);
    return rows.map(toLevelItem);
  }

  async listPositions(): Promise<PositionOption[]> {
    const rows = await this.repo.findPositions();
    return rows.map(toPositionOption);
  }

  async getMatrix(positionId: string): Promise<PositionSkillMatrix> {
    const position = await this.repo.findPosition(positionId);
    if (!position) throw new BizException(ERRORS.SYS_NOT_FOUND, 'position not found');
    const rows = await this.repo.findRequirements(positionId);
    return {
      position: toPositionOption(position),
      items: rows.map((row) => ({
        skillId: row.skillId,
        skillCode: row.skill.code,
        skillNameZh: row.skill.nameZh,
        skillNameVi: row.skill.nameVi,
        category: row.skill.category,
        requiredLevel: row.requiredLevel,
      })),
    };
  }

  async saveMatrix(positionId: string, dto: SavePositionSkillsDto): Promise<PositionSkillMatrix> {
    const position = await this.repo.findPosition(positionId);
    if (!position) throw new BizException(ERRORS.SYS_NOT_FOUND, 'position not found');

    const skillIds = dto.items.map((item) => item.skillId);
    const uniqueIds = new Set(skillIds);
    if (uniqueIds.size !== skillIds.length) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'duplicated skill in matrix');
    }
    if (skillIds.length > 0) {
      const found = await this.repo.countSkills(skillIds);
      if (found !== skillIds.length) {
        throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'unknown skill in matrix');
      }
    }
    await this.repo.replaceRequirements(positionId, dto.items);
    return this.getMatrix(positionId);
  }

  private async mustExist(id: string): Promise<void> {
    const row = await this.repo.findById(id);
    if (!row) throw new BizException(ERRORS.SYS_NOT_FOUND, 'skill not found');
  }
}