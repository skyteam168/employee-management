import { Injectable } from '@nestjs/common';
import { ERRORS } from '@em/shared';
import type {
  AppraisalTemplateDetail,
  AppraisalTemplateGradeItem,
  AppraisalTemplateListItem,
  AppraisalTemplateStatus,
  AppraisalTemplateSummary,
  PageResult,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth } from '../../core/context/auth-context';
import type {
  AppraisalGradeDto,
  AppraisalIndicatorDto,
  AppraisalTemplateQueryDto,
  CreateAppraisalTemplateDto,
  UpdateAppraisalTemplateDto,
  UpdateAppraisalTemplateStatusDto,
} from './dto/appraisal-template.dto';
import {
  AppraisalTemplateRepository,
  type GradeWriteData,
  type IndicatorWriteData,
  type TemplateDetailRow,
  type TemplateRow,
  type TemplateWriteData,
} from './appraisal-template.repository';

/** 权重合计目标值（百分比） */
const WEIGHT_TOTAL = 100;
/** 分值与权重的比较容差：两位小数入库，0.01 以内视为相等 */
const EPSILON = 0.011;
const DEFAULT_MAX_SCORE = 100;

/** 两位小数，消掉 0.1 + 0.2 这种浮点噪声 */
const round2 = (value: number): number => Number(Number(value).toFixed(2));

@Injectable()
export class AppraisalTemplateService {
  constructor(private readonly repo: AppraisalTemplateRepository) {}

  async list(query: AppraisalTemplateQueryDto): Promise<PageResult<AppraisalTemplateListItem>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const { items, total } = await this.repo.list(
      { keyword: query.keyword, status: query.status },
      page,
      pageSize,
    );
    return { items: items.map((row) => this.toListItem(row)), total, page, pageSize };
  }

  summary(query: AppraisalTemplateQueryDto): Promise<AppraisalTemplateSummary> {
    return this.repo.summary({ keyword: query.keyword, status: query.status });
  }

  async detail(id: string): Promise<AppraisalTemplateDetail> {
    const row = await this.repo.findDetail(id);
    if (!row) throw new BizException(ERRORS.APPRAISAL_TEMPLATE_NOT_FOUND);
    return this.toDetail(row);
  }

  async create(
    auth: RequestAuth,
    dto: CreateAppraisalTemplateDto,
  ): Promise<AppraisalTemplateDetail> {
    if (await this.repo.codeExists(dto.code)) {
      throw new BizException(ERRORS.APPRAISAL_TEMPLATE_CODE_EXISTS, `code=${dto.code}`);
    }
    const indicators = this.normalizeIndicators(dto.indicators);
    const grades = this.normalizeGrades(dto.grades);
    const maxScore = round2(dto.maxScore ?? DEFAULT_MAX_SCORE);
    this.assertWeights(indicators);
    this.assertGrades(grades, maxScore);

    const data = this.toWriteData(dto, maxScore, indicators, dto.status ?? 'DRAFT');
    const id = await this.repo.create(data, indicators, grades, auth.userId);
    return this.detail(id);
  }

  async update(
    auth: RequestAuth,
    id: string,
    dto: UpdateAppraisalTemplateDto,
  ): Promise<AppraisalTemplateDetail> {
    const brief = await this.repo.findBrief(id);
    if (!brief) throw new BizException(ERRORS.APPRAISAL_TEMPLATE_NOT_FOUND);
    if (await this.repo.codeExists(dto.code, id)) {
      throw new BizException(ERRORS.APPRAISAL_TEMPLATE_CODE_EXISTS, `code=${dto.code}`);
    }

    const indicators = this.normalizeIndicators(dto.indicators);
    const grades = this.normalizeGrades(dto.grades);
    const maxScore = round2(dto.maxScore ?? DEFAULT_MAX_SCORE);
    this.assertWeights(indicators);
    this.assertGrades(grades, maxScore);
    const data = this.toWriteData(dto, maxScore, indicators, dto.status ?? brief.status);

    const count = await this.repo.update(id, dto.version, data, indicators, grades, auth.userId);
    if (count === 0) {
      throw new BizException(ERRORS.SYS_CONFLICT, 'version mismatch or deleted');
    }
    return this.detail(id);
  }

  /**
   * 状态流转：启用前必须结构完整（权重 100 + 区间连续覆盖 0～满分）。
   * 已归档模板可退回草稿重新编辑。
   */
  async changeStatus(
    auth: RequestAuth,
    id: string,
    dto: UpdateAppraisalTemplateStatusDto,
  ): Promise<AppraisalTemplateDetail> {
    const row = await this.repo.findDetail(id);
    if (!row) throw new BizException(ERRORS.APPRAISAL_TEMPLATE_NOT_FOUND);
    if (row.status === dto.status) return this.toDetail(row);

    if (dto.status === 'ACTIVE') {
      const issues = this.collectStructureIssues(row);
      if (issues.length > 0) {
        const isWeightIssue = issues.some((item) => item.includes('权重'));
        throw new BizException(
          isWeightIssue
            ? ERRORS.APPRAISAL_TEMPLATE_WEIGHT_INVALID
            : ERRORS.APPRAISAL_TEMPLATE_GRADE_INVALID,
          issues.join('; '),
        );
      }
    }

    const count = await this.repo.updateStatus(id, dto.version, dto.status, auth.userId);
    if (count === 0) {
      throw new BizException(ERRORS.SYS_CONFLICT, 'version mismatch or deleted');
    }
    return this.detail(id);
  }

  async remove(auth: RequestAuth, id: string, version: number): Promise<{ ok: true }> {
    const brief = await this.repo.findBrief(id);
    if (!brief) throw new BizException(ERRORS.APPRAISAL_TEMPLATE_NOT_FOUND);
    if (brief.status === 'ACTIVE') {
      throw new BizException(ERRORS.APPRAISAL_STATUS_INVALID, 'active template must be archived first');
    }
    const count = await this.repo.softDelete(id, version, auth.userId);
    if (count === 0) {
      throw new BizException(ERRORS.SYS_CONFLICT, 'version mismatch or deleted');
    }
    return { ok: true };
  }

  // ---------- 入参归一化与校验 ----------

  private normalizeIndicators(list: AppraisalIndicatorDto[]): IndicatorWriteData[] {
    return list.map((item, index) => ({
      nameZh: item.nameZh,
      nameVi: item.nameVi,
      nameEn: item.nameEn ?? null,
      weight: round2(item.weight),
      maxScore: round2(item.maxScore),
      sortOrder: item.sortOrder ?? index,
      remark: item.remark ?? null,
    }));
  }

  private normalizeGrades(list: AppraisalGradeDto[]): GradeWriteData[] {
    return list.map((item, index) => ({
      level: item.level,
      nameZh: item.nameZh,
      nameVi: item.nameVi,
      nameEn: item.nameEn ?? null,
      minScore: round2(item.minScore),
      maxScore: round2(item.maxScore),
      sortOrder: item.sortOrder ?? index,
    }));
  }

  private assertWeights(indicators: IndicatorWriteData[]): void {
    const sum = round2(indicators.reduce((total, item) => total + item.weight, 0));
    if (Math.abs(sum - WEIGHT_TOTAL) > EPSILON) {
      throw new BizException(
        ERRORS.APPRAISAL_TEMPLATE_WEIGHT_INVALID,
        `weight sum=${sum}, expected ${WEIGHT_TOTAL}`,
      );
    }
  }

  /**
   * 评分区间：每条合法（0 ≤ 下限 < 上限 ≤ 满分）、等级编码不重复、
   * 按分值升序后首段从 0 起、段间首尾相接无缝隙无重叠、末段到满分。
   */
  private assertGrades(grades: GradeWriteData[], maxScore: number): void {
    const issues = this.gradeIssues(grades, maxScore);
    if (issues.length > 0) {
      throw new BizException(ERRORS.APPRAISAL_TEMPLATE_GRADE_INVALID, issues.join('; '));
    }
  }

  private gradeIssues(
    grades: Array<Pick<GradeWriteData, 'level' | 'minScore' | 'maxScore'>>,
    maxScore: number,
  ): string[] {
    const issues: string[] = [];
    const levels = new Set<string>();
    for (const item of grades) {
      if (levels.has(item.level)) issues.push(`等级编码 ${item.level} 重复`);
      levels.add(item.level);
      if (!(item.minScore >= 0 && item.maxScore > item.minScore && item.maxScore <= maxScore)) {
        issues.push(`等级 ${item.level} 区间 ${item.minScore}–${item.maxScore} 不在 0–${maxScore} 内或上下限颠倒`);
      }
    }
    const sorted = [...grades].sort((a, b) => a.minScore - b.minScore);
    if (sorted.length > 0) {
      if (Math.abs(sorted[0].minScore) > EPSILON) {
        issues.push(`评分区间未从 0 开始（最低段下限 ${sorted[0].minScore}）`);
      }
      for (let i = 1; i < sorted.length; i += 1) {
        const prev = sorted[i - 1];
        const curr = sorted[i];
        const gap = round2(curr.minScore - prev.maxScore);
        if (gap > EPSILON) {
          issues.push(`等级 ${prev.level} 与 ${curr.level} 之间存在空隙 ${prev.maxScore}–${curr.minScore}`);
        } else if (gap < -EPSILON) {
          issues.push(`等级 ${prev.level} 与 ${curr.level} 区间重叠`);
        }
      }
      const last = sorted[sorted.length - 1];
      if (round2(last.maxScore) < round2(maxScore) - EPSILON) {
        issues.push(`评分区间上限 ${last.maxScore} 未覆盖模板满分 ${maxScore}`);
      }
    }
    return issues;
  }

  private collectStructureIssues(row: TemplateDetailRow): string[] {
    const maxScore = Number(row.maxScore);
    const indicators = row.indicators.map((item) => ({
      weight: Number(item.weight),
      maxScore: Number(item.maxScore),
    }));
    const issues: string[] = [];
    if (indicators.length === 0) {
      issues.push('模板没有考核指标');
    } else {
      const sum = round2(indicators.reduce((total, item) => total + item.weight, 0));
      if (Math.abs(sum - WEIGHT_TOTAL) > EPSILON) {
        issues.push(`指标权重合计 ${sum}%，应为 ${WEIGHT_TOTAL}%`);
      }
      const badScore = indicators.find((item) => !(item.maxScore > 0));
      if (badScore) issues.push('存在指标满分不大于 0');
    }
    if (row.grades.length === 0) {
      issues.push('模板没有评分区间');
    } else {
      issues.push(
        ...this.gradeIssues(
          row.grades.map((item) => ({
            level: item.level,
            minScore: Number(item.minScore),
            maxScore: Number(item.maxScore),
          })),
          maxScore,
        ),
      );
    }
    return issues;
  }

  // ---------- 出参映射 ----------

  private toWriteData(
    dto: CreateAppraisalTemplateDto,
    maxScore: number,
    indicators: IndicatorWriteData[],
    status: AppraisalTemplateStatus,
  ): TemplateWriteData {
    return {
      code: dto.code,
      nameZh: dto.nameZh,
      nameVi: dto.nameVi,
      nameEn: dto.nameEn ?? null,
      descZh: dto.descZh ?? null,
      descVi: dto.descVi ?? null,
      descEn: dto.descEn ?? null,
      maxScore,
      totalWeight: round2(indicators.reduce((total, item) => total + item.weight, 0)),
      status,
      remark: dto.remark ?? null,
    };
  }

  private toListItem(row: TemplateRow): AppraisalTemplateListItem {
    return {
      id: row.id,
      code: row.code,
      nameZh: row.nameZh,
      nameVi: row.nameVi,
      nameEn: row.nameEn,
      status: row.status,
      maxScore: Number(row.maxScore),
      totalWeight: Number(row.totalWeight),
      indicatorCount: row._count.indicators,
      gradeCount: row._count.grades,
      version: row.version,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toDetail(row: TemplateDetailRow): AppraisalTemplateDetail {
    const issues = this.collectStructureIssues(row);
    const grades: AppraisalTemplateGradeItem[] = row.grades.map((item) => ({
      id: item.id,
      level: item.level,
      nameZh: item.nameZh,
      nameVi: item.nameVi,
      nameEn: item.nameEn,
      minScore: Number(item.minScore),
      maxScore: Number(item.maxScore),
      sortOrder: item.sortOrder,
    }));
    return {
      ...this.toListItem(row),
      descZh: row.descZh,
      descVi: row.descVi,
      descEn: row.descEn,
      remark: row.remark,
      indicators: row.indicators.map((item) => ({
        id: item.id,
        nameZh: item.nameZh,
        nameVi: item.nameVi,
        nameEn: item.nameEn,
        weight: Number(item.weight),
        maxScore: Number(item.maxScore),
        sortOrder: item.sortOrder,
        remark: item.remark,
      })),
      grades,
      structureValid: issues.length === 0,
      structureIssues: issues,
    };
  }
}