import { Injectable } from '@nestjs/common';
import { ERRORS } from '@em/shared';
import type { ExamKnowledgePointItem } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth } from '../../core/context/auth-context';
import {
  CreateKnowledgePointDto,
  KnowledgePointQueryDto,
  UpdateKnowledgePointDto,
} from './dto/exam-knowledge-point.dto';
import {
  ExamKnowledgePointRepository,
  type KnowledgePointWriteData,
} from './exam-knowledge-point.repository';
import type { ExamKnowledgePoint } from '@prisma/client';

@Injectable()
export class ExamKnowledgePointService {
  constructor(private readonly repo: ExamKnowledgePointRepository) {}

  async list(query: KnowledgePointQueryDto): Promise<ExamKnowledgePointItem[]> {
    const rows = await this.repo.list({ keyword: query.keyword, enabled: query.enabled });
    return rows.map((row) => this.toItem(row, row.questionCount));
  }

  async create(auth: RequestAuth, dto: CreateKnowledgePointDto): Promise<ExamKnowledgePointItem> {
    if (await this.repo.codeExists(dto.code)) {
      throw new BizException(ERRORS.EXAM_KNOWLEDGE_POINT_CODE_EXISTS, `code=${dto.code}`);
    }
    const sortOrder = dto.sortOrder ?? (await this.repo.maxSortOrder()) + 10;
    const row = await this.repo.create(this.toWriteData(dto, sortOrder), auth.userId);
    return this.toItem(row, 0);
  }

  async update(
    auth: RequestAuth,
    id: string,
    dto: UpdateKnowledgePointDto,
  ): Promise<ExamKnowledgePointItem> {
    const current = await this.repo.findById(id);
    if (!current) throw new BizException(ERRORS.EXAM_KNOWLEDGE_POINT_NOT_FOUND, `id=${id}`);
    if (await this.repo.codeExists(dto.code, id)) {
      throw new BizException(ERRORS.EXAM_KNOWLEDGE_POINT_CODE_EXISTS, `code=${dto.code}`);
    }
    // 停用前检查引用：被题目引用的知识点先停用会让历史题目指向不可用标签，直接拦下
    const enabled = dto.enabled ?? current.enabled;
    if (current.enabled && !enabled) {
      const refs = await this.repo.countReferences(id);
      if (refs > 0) {
        throw new BizException(ERRORS.EXAM_KNOWLEDGE_POINT_IN_USE, `refs=${refs}`);
      }
    }
    const affected = await this.repo.update(
      id,
      dto.version,
      this.toWriteData(dto, dto.sortOrder ?? current.sortOrder),
      auth.userId,
    );
    if (affected === 0) {
      // 版本不匹配视为并发冲突，复用题目不存在语义外的通用冲突码不合适，直接按不存在提示
      throw new BizException(ERRORS.EXAM_KNOWLEDGE_POINT_NOT_FOUND, `version=${dto.version}`);
    }
    const row = await this.repo.findById(id);
    if (!row) throw new BizException(ERRORS.EXAM_KNOWLEDGE_POINT_NOT_FOUND, `id=${id}`);
    return this.toItem(row, await this.repo.countReferences(id));
  }

  async remove(auth: RequestAuth, id: string, version: number): Promise<{ id: string }> {
    const current = await this.repo.findById(id);
    if (!current) throw new BizException(ERRORS.EXAM_KNOWLEDGE_POINT_NOT_FOUND, `id=${id}`);
    const refs = await this.repo.countReferences(id);
    if (refs > 0) {
      throw new BizException(ERRORS.EXAM_KNOWLEDGE_POINT_IN_USE, `refs=${refs}`);
    }
    const affected = await this.repo.softDelete(id, version, auth.userId);
    if (affected === 0) {
      throw new BizException(ERRORS.EXAM_KNOWLEDGE_POINT_NOT_FOUND, `version=${version}`);
    }
    return { id };
  }

  /**
   * 题目提交的知识点校验：去重、必须存在且启用。
   * 题目仓库只负责写关联，业务约束留在这里（rule.md §3.1：Service 持有业务规则）。
   */
  async assertUsable(ids: string[] | undefined): Promise<string[]> {
    const unique = Array.from(new Set(ids ?? []));
    if (unique.length === 0) return [];
    const rows = await this.repo.findManyByIds(unique);
    if (rows.length !== unique.length) {
      const found = new Set(rows.map((row) => row.id));
      const missing = unique.filter((id) => !found.has(id));
      throw new BizException(ERRORS.EXAM_KNOWLEDGE_POINT_NOT_FOUND, `ids=${missing.join(',')}`);
    }
    const disabled = rows.filter((row) => !row.enabled).map((row) => row.id);
    if (disabled.length > 0) {
      throw new BizException(ERRORS.EXAM_KNOWLEDGE_POINT_DISABLED, `ids=${disabled.join(',')}`);
    }
    return unique;
  }

  private toWriteData(dto: CreateKnowledgePointDto, sortOrder: number): KnowledgePointWriteData {
    return {
      code: dto.code,
      nameZh: dto.nameZh,
      nameVi: dto.nameVi,
      nameEn: dto.nameEn ?? null,
      description: dto.description ?? null,
      enabled: dto.enabled ?? true,
      sortOrder,
    };
  }

  private toItem(row: ExamKnowledgePoint, questionCount: number): ExamKnowledgePointItem {
    return {
      id: row.id,
      code: row.code,
      nameZh: row.nameZh,
      nameVi: row.nameVi,
      nameEn: row.nameEn,
      description: row.description,
      enabled: row.enabled,
      sortOrder: row.sortOrder,
      questionCount,
      version: row.version,
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}