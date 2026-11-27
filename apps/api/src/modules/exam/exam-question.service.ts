import { Injectable } from '@nestjs/common';
import { ERRORS } from '@em/shared';
import type {
  ExamQuestionDetail,
  ExamQuestionListItem,
  ExamQuestionStatus,
  ExamQuestionSummary,
  ExamQuestionType,
  PageResult,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth } from '../../core/context/auth-context';
import type {
  CreateExamQuestionDto,
  ExamQuestionOptionDto,
  ExamQuestionQueryDto,
  ExamQuestionRubricDto,
  ReviewExamQuestionDto,
  UpdateExamQuestionDto,
} from './dto/exam-question.dto';
import { ExamKnowledgePointService } from './exam-knowledge-point.service';
import {
  ExamQuestionRepository,
  type OptionWriteData,
  type QuestionDetailRow,
  type QuestionRow,
  type QuestionWriteData,
  type RubricWriteData,
} from './exam-question.repository';

/** 选择题类：答案靠选项 isCorrect 标记 */
const CHOICE_TYPES: ExamQuestionType[] = [
  'SINGLE_CHOICE',
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
];

/** 题目默认分值（未填时） */
const DEFAULT_SCORE = 5;

/** 可编辑与可删除的状态（M3-02）：审核中与已发布必须先撤回 */
const EDITABLE_STATUSES: ExamQuestionStatus[] = ['DRAFT', 'REJECTED'];

/** 分项分值与题目分值的比较容差：两位小数入库，0.01 以内视为相等 */
const EPSILON = 0.011;

/** 两位小数，消掉 0.1 + 0.2 这种浮点噪声 */
const round2 = (value: number): number => Number(Number(value).toFixed(2));

/** 判断题在未传选项时补的默认两项（对 / 错，中文 + 越南语） */
const TRUE_FALSE_OPTIONS: ExamQuestionOptionDto[] = [
  { key: 'A', textZh: '正确', textVi: 'Đúng', isCorrect: true, sortOrder: 1 },
  { key: 'B', textZh: '错误', textVi: 'Sai', isCorrect: false, sortOrder: 2 },
];

@Injectable()
export class ExamQuestionService {
  constructor(
    private readonly repo: ExamQuestionRepository,
    private readonly knowledge: ExamKnowledgePointService,
  ) {}

  async list(query: ExamQuestionQueryDto): Promise<PageResult<ExamQuestionListItem>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const { items, total } = await this.repo.list(
      {
        keyword: query.keyword,
        type: query.type,
        difficulty: query.difficulty,
        status: query.status,
        knowledgePointId: query.knowledgePointId,
      },
      page,
      pageSize,
    );
    return { items: items.map((row) => this.toListItem(row)), total, page, pageSize };
  }

  async summary(query: ExamQuestionQueryDto): Promise<ExamQuestionSummary> {
    const raw = await this.repo.summary({
      keyword: query.keyword,
      type: query.type,
      difficulty: query.difficulty,
      status: query.status,
      knowledgePointId: query.knowledgePointId,
    });
    return {
      total: raw.total,
      byType: raw.byType,
      practical: raw.practical,
      rubricMismatch: raw.rubricMismatch,
      avgScore: raw.avgScore,
      avgPracticalScore: raw.avgPracticalScore,
      pending: raw.pending,
      published: raw.published,
      byDifficulty: raw.byDifficulty,
    };
  }

  async detail(id: string): Promise<ExamQuestionDetail> {
    const row = await this.repo.findDetail(id);
    if (!row) throw new BizException(ERRORS.EXAM_QUESTION_NOT_FOUND);
    return this.toDetail(row);
  }

  async create(auth: RequestAuth, dto: CreateExamQuestionDto): Promise<ExamQuestionDetail> {
    if (await this.repo.codeExists(dto.code)) {
      throw new BizException(ERRORS.EXAM_QUESTION_CODE_EXISTS, `code=${dto.code}`);
    }
    const prepared = this.prepare(dto);
    const knowledgePointIds = await this.knowledge.assertUsable(dto.knowledgePointIds);
    const id = await this.repo.create(
      prepared.data,
      prepared.options,
      prepared.rubrics,
      knowledgePointIds,
      auth.userId,
    );
    return this.detail(id);
  }

  async update(
    auth: RequestAuth,
    id: string,
    dto: UpdateExamQuestionDto,
  ): Promise<ExamQuestionDetail> {
    const brief = await this.repo.findBrief(id);
    if (!brief) throw new BizException(ERRORS.EXAM_QUESTION_NOT_FOUND);
    if (!EDITABLE_STATUSES.includes(brief.status)) {
      throw new BizException(
        ERRORS.EXAM_QUESTION_STATUS_INVALID,
        `status=${brief.status} 不可编辑，请先撤回`,
      );
    }
    if (await this.repo.codeExists(dto.code, id)) {
      throw new BizException(ERRORS.EXAM_QUESTION_CODE_EXISTS, `code=${dto.code}`);
    }
    const prepared = this.prepare(dto);
    const knowledgePointIds = await this.knowledge.assertUsable(dto.knowledgePointIds);
    const count = await this.repo.update(
      id,
      dto.version,
      {
        ...prepared.data,
        // 编辑后回到草稿并清空审核轨迹：内容变了，原审核结论不再成立（M3-02）
        status: 'DRAFT',
        reviewedBy: null,
        reviewedAt: null,
        reviewRemark: null,
        publishedAt: null,
      },
      prepared.options,
      prepared.rubrics,
      knowledgePointIds,
      auth.userId,
    );
    if (count === 0) {
      throw new BizException(ERRORS.SYS_CONFLICT, 'version mismatch or deleted');
    }
    return this.detail(id);
  }

  async remove(auth: RequestAuth, id: string, version: number): Promise<{ ok: true }> {
    const brief = await this.repo.findBrief(id);
    if (!brief) throw new BizException(ERRORS.EXAM_QUESTION_NOT_FOUND);
    if (!EDITABLE_STATUSES.includes(brief.status)) {
      throw new BizException(
        ERRORS.EXAM_QUESTION_STATUS_INVALID,
        `status=${brief.status} 不可删除，请先撤回`,
      );
    }
    const count = await this.repo.softDelete(id, version, auth.userId);
    if (count === 0) {
      throw new BizException(ERRORS.SYS_CONFLICT, 'version mismatch or deleted');
    }
    return { ok: true };
  }

  /** 提交审核（M3-02）：草稿 / 已驳回 → 待审核；提交前校验中越题干齐全 */
  async submit(auth: RequestAuth, id: string, version: number): Promise<ExamQuestionDetail> {
    const brief = await this.repo.findBrief(id);
    if (!brief) throw new BizException(ERRORS.EXAM_QUESTION_NOT_FOUND);
    if (!EDITABLE_STATUSES.includes(brief.status)) {
      throw new BizException(
        ERRORS.EXAM_QUESTION_STATUS_INVALID,
        `status=${brief.status} 不可提交审核`,
      );
    }
    if (!brief.contentZh?.trim() || !brief.contentVi?.trim()) {
      throw new BizException(ERRORS.EXAM_QUESTION_NOT_BILINGUAL);
    }
    const count = await this.repo.updateStatus(
      id,
      version,
      { status: 'PENDING', reviewedBy: null, reviewedAt: null, reviewRemark: null, publishedAt: null },
      auth.userId,
    );
    if (count === 0) throw new BizException(ERRORS.SYS_CONFLICT, 'version mismatch or deleted');
    return this.detail(id);
  }

  /** 审核（M3-02）：通过即发布；驳回必须写意见 */
  async review(
    auth: RequestAuth,
    id: string,
    dto: ReviewExamQuestionDto,
  ): Promise<ExamQuestionDetail> {
    const brief = await this.repo.findBrief(id);
    if (!brief) throw new BizException(ERRORS.EXAM_QUESTION_NOT_FOUND);
    if (brief.status !== 'PENDING') {
      throw new BizException(
        ERRORS.EXAM_QUESTION_STATUS_INVALID,
        `status=${brief.status} 不是待审核`,
      );
    }
    const now = new Date();
    if (dto.action === 'APPROVE') {
      if (!brief.contentZh?.trim() || !brief.contentVi?.trim()) {
        throw new BizException(ERRORS.EXAM_QUESTION_NOT_BILINGUAL);
      }
      const count = await this.repo.updateStatus(
        id,
        dto.version,
        {
          status: 'PUBLISHED',
          reviewedBy: auth.userId,
          reviewedAt: now,
          reviewRemark: dto.remark ?? null,
          publishedAt: now,
        },
        auth.userId,
      );
      if (count === 0) throw new BizException(ERRORS.SYS_CONFLICT, 'version mismatch or deleted');
      return this.detail(id);
    }
    const remark = (dto.remark ?? '').trim();
    if (remark.length < 2) throw new BizException(ERRORS.EXAM_QUESTION_REVIEW_REMARK_REQUIRED);
    const count = await this.repo.updateStatus(
      id,
      dto.version,
      { status: 'REJECTED', reviewedBy: auth.userId, reviewedAt: now, reviewRemark: remark },
      auth.userId,
    );
    if (count === 0) throw new BizException(ERRORS.SYS_CONFLICT, 'version mismatch or deleted');
    return this.detail(id);
  }

  /** 撤回（M3-02）：待审核 / 已发布 → 草稿，清空审核轨迹 */
  async withdraw(auth: RequestAuth, id: string, version: number): Promise<ExamQuestionDetail> {
    const brief = await this.repo.findBrief(id);
    if (!brief) throw new BizException(ERRORS.EXAM_QUESTION_NOT_FOUND);
    if (brief.status !== 'PENDING' && brief.status !== 'PUBLISHED') {
      throw new BizException(
        ERRORS.EXAM_QUESTION_STATUS_INVALID,
        `status=${brief.status} 无需撤回`,
      );
    }
    const count = await this.repo.updateStatus(
      id,
      version,
      { status: 'DRAFT', reviewedBy: null, reviewedAt: null, reviewRemark: null, publishedAt: null },
      auth.userId,
    );
    if (count === 0) throw new BizException(ERRORS.SYS_CONFLICT, 'version mismatch or deleted');
    return this.detail(id);
  }

  /**
   * 按题型整理入参与结构校验（rule.md §7：校验在用例层，Controller 不写业务判断）。
   * - 单选：≥2 项、恰好 1 个正确；多选：≥3 项、≥2 个正确；判断：固定 2 项、恰好 1 个正确（未传则补默认「正确/错误」）；
   * - 填空：1–20 个空，答案按顺序拼接存储；简答：中越参考答案必填；实操：≥1 个评分项且分项合计 = 题目分值。
   */
  private prepare(dto: CreateExamQuestionDto): {
    data: QuestionWriteData;
    options: OptionWriteData[];
    rubrics: RubricWriteData[];
  } {
    const score = round2(dto.score ?? DEFAULT_SCORE);
    const type = dto.type;

    let optionDtos: ExamQuestionOptionDto[] = [];
    let rubrics: RubricWriteData[] = [];
    let fillAnswers: string[] = [];
    let answerZh: string | null = null;
    let answerVi: string | null = null;

    if (CHOICE_TYPES.includes(type)) {
      let rawOptions = dto.options ?? [];
      if (type === 'TRUE_FALSE' && rawOptions.length === 0) {
        rawOptions = TRUE_FALSE_OPTIONS;
      }
      const options = this.normalizeOptions(rawOptions);
      this.assertChoiceAnswer(type, options);
      optionDtos = options;
    } else if (dto.options && dto.options.length > 0) {
      // 非选择题不允许带选项，避免脏数据留在库里
      throw new BizException(ERRORS.EXAM_QUESTION_OPTION_INVALID, `type=${type} 不接收选项`);
    }

    if (type === 'FILL_BLANK') {
      fillAnswers = (dto.fillAnswers ?? []).filter((item) => item.trim() !== '');
      if (fillAnswers.length === 0) {
        throw new BizException(ERRORS.EXAM_QUESTION_OPTION_INVALID, '填空题至少要有 1 个标准答案');
      }
    }

    if (type === 'SHORT_ANSWER' || type === 'ANALYSIS') {
      const zh = (dto.answerZh ?? '').trim();
      const vi = (dto.answerVi ?? '').trim();
      if (!zh || !vi) {
        throw new BizException(
          ERRORS.EXAM_QUESTION_OPTION_INVALID,
          type === 'ANALYSIS'
            ? '分析题中越参考答案（评分要点）都必须填写'
            : '简答题中越参考答案都必须填写',
        );
      }
      answerZh = zh;
      answerVi = vi;
    }

    if (type === 'PRACTICAL') {
      rubrics = this.normalizeRubrics(dto.rubrics ?? []);
      if (rubrics.length === 0) {
        throw new BizException(ERRORS.EXAM_QUESTION_RUBRIC_INVALID, '实操题至少要有 1 个评分项');
      }
      const total = round2(rubrics.reduce((acc, item) => acc + item.maxScore, 0));
      if (Math.abs(total - score) > EPSILON) {
        throw new BizException(
          ERRORS.EXAM_QUESTION_RUBRIC_INVALID,
          `评分项合计 ${total} ≠ 题目分值 ${score}`,
        );
      }
    }

    return {
      data: {
        code: dto.code,
        type,
        contentZh: dto.contentZh,
        contentVi: dto.contentVi,
        contentEn: dto.contentEn ?? null,
        imageKey: dto.imageKey ?? null,
        fillAnswers: fillAnswers.length > 0 ? fillAnswers.join('|') : null,
        answerZh,
        answerVi,
        analysisZh: dto.analysisZh ?? null,
        analysisVi: dto.analysisVi ?? null,
        score,
        remark: dto.remark ?? null,
        difficulty: dto.difficulty ?? 'MEDIUM',
        status: 'DRAFT',
      },
      options: optionDtos.map((item, index) => ({
        optionKey: item.key.toUpperCase(),
        textZh: item.textZh,
        textVi: item.textVi,
        textEn: item.textEn ?? null,
        imageKey: item.imageKey ?? null,
        isCorrect: item.isCorrect,
        sortOrder: item.sortOrder ?? index + 1,
      })),
      rubrics,
    };
  }

  /** 选项规范化：键去重（大小写不敏感），排序号缺省按顺序补 */
  private normalizeOptions(options: ExamQuestionOptionDto[]): ExamQuestionOptionDto[] {
    const seen = new Set<string>();
    return options.map((item, index) => {
      const key = item.key.trim().toUpperCase();
      if (seen.has(key)) {
        throw new BizException(ERRORS.EXAM_QUESTION_OPTION_INVALID, `选项键重复：${key}`);
      }
      seen.add(key);
      return {
        key,
        textZh: item.textZh.trim(),
        textVi: item.textVi.trim(),
        textEn: item.textEn?.trim(),
        imageKey: item.imageKey,
        isCorrect: Boolean(item.isCorrect),
        sortOrder: item.sortOrder ?? index + 1,
      };
    });
  }

  /** 各选择题型的正确答案数量规则 */
  private assertChoiceAnswer(type: ExamQuestionType, options: ExamQuestionOptionDto[]): void {
    const correct = options.filter((item) => item.isCorrect).length;
    if (type === 'SINGLE_CHOICE') {
      if (options.length < 2) {
        throw new BizException(ERRORS.EXAM_QUESTION_OPTION_INVALID, '单选题至少要有 2 个选项');
      }
      if (correct !== 1) {
        throw new BizException(ERRORS.EXAM_QUESTION_OPTION_INVALID, '单选题必须恰好 1 个正确选项');
      }
      return;
    }
    if (type === 'MULTIPLE_CHOICE') {
      if (options.length < 3) {
        throw new BizException(ERRORS.EXAM_QUESTION_OPTION_INVALID, '多选题至少要有 3 个选项');
      }
      if (correct < 2) {
        throw new BizException(ERRORS.EXAM_QUESTION_OPTION_INVALID, '多选题至少要 2 个正确选项');
      }
      return;
    }
    // TRUE_FALSE
    if (options.length !== 2) {
      throw new BizException(ERRORS.EXAM_QUESTION_OPTION_INVALID, '判断题必须恰好 2 个选项');
    }
    if (correct !== 1) {
      throw new BizException(ERRORS.EXAM_QUESTION_OPTION_INVALID, '判断题必须恰好 1 个正确选项');
    }
  }

  /** 评分项规范化：排序号缺省按顺序补，分值两位小数 */
  private normalizeRubrics(rubrics: ExamQuestionRubricDto[]): RubricWriteData[] {
    return rubrics.map((item, index) => ({
      itemZh: item.itemZh.trim(),
      itemVi: item.itemVi.trim(),
      itemEn: item.itemEn?.trim() ?? null,
      maxScore: round2(item.maxScore),
      criteriaZh: item.criteriaZh?.trim() ?? null,
      criteriaVi: item.criteriaVi?.trim() ?? null,
      sortOrder: item.sortOrder ?? index + 1,
    }));
  }

  private toListItem(row: QuestionRow): ExamQuestionListItem {
    return {
      id: row.id,
      code: row.code,
      version: row.version,
      type: row.type,
      contentZh: row.contentZh,
      contentVi: row.contentVi,
      contentEn: row.contentEn,
      score: Number(row.score),
      difficulty: row.difficulty,
      status: row.status,
      knowledgePoints: row.knowledgePoints.map((link) => ({
        id: link.knowledgePoint.id,
        code: link.knowledgePoint.code,
        nameZh: link.knowledgePoint.nameZh,
        nameVi: link.knowledgePoint.nameVi,
      })),
      optionCount: row._count.options,
      rubricCount: row._count.rubrics,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toDetail(row: QuestionDetailRow): ExamQuestionDetail {
    return {
      ...this.toListItem(row),
      imageKey: row.imageKey,
      fillAnswers: row.fillAnswers ? row.fillAnswers.split('|').filter((item) => item !== '') : [],
      answerZh: row.answerZh,
      answerVi: row.answerVi,
      analysisZh: row.analysisZh,
      analysisVi: row.analysisVi,
      remark: row.remark,
      version: row.version,
      reviewedBy: row.reviewedBy,
      reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
      reviewRemark: row.reviewRemark,
      publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
      options: row.options.map((item) => ({
        id: item.id,
        key: item.optionKey,
        textZh: item.textZh,
        textVi: item.textVi,
        textEn: item.textEn,
        imageKey: item.imageKey,
        isCorrect: item.isCorrect,
        sortOrder: item.sortOrder,
      })),
      rubrics: row.rubrics.map((item) => ({
        id: item.id,
        itemZh: item.itemZh,
        itemVi: item.itemVi,
        itemEn: item.itemEn,
        maxScore: Number(item.maxScore),
        criteriaZh: item.criteriaZh,
        criteriaVi: item.criteriaVi,
        sortOrder: item.sortOrder,
      })),
    };
  }
}