import { Injectable } from '@nestjs/common';
import { ERRORS } from '@em/shared';
import type {
  ExamPaperDetail,
  ExamPaperListItem,
  ExamPaperPreviewResult,
  ExamPaperQuestionItem,
  ExamPaperRuleItem,
  ExamPaperSummary,
  PageResult,
} from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth } from '../../core/context/auth-context';
import type {
  CreateExamPaperDto,
  ExamPaperQueryDto,
  ExamPaperRuleDto,
  UpdateExamPaperDto,
} from './dto/exam-paper.dto';
import {
  ExamPaperRepository,
  type PaperDetailRow,
  type PaperQuestionWriteData,
  type PaperRow,
  type PaperRuleWriteData,
  type PublishedQuestionRow,
} from './exam-paper.repository';

/** 两位小数，消掉浮点噪声 */
const round2 = (value: number): number => Number(Number(value).toFixed(2));

/** 洗牌（Fisher-Yates）：随机组卷按规则抽题 */
function shuffle<T>(list: T[]): T[] {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

interface DrawnQuestion {
  question: PublishedQuestionRow;
  score: number;
  sortOrder: number;
}

interface DrawResult {
  ok: boolean;
  message?: string;
  picked: DrawnQuestion[];
  ruleResults: ExamPaperPreviewResult['rules'];
  totalScore: number;
}

@Injectable()
export class ExamPaperService {
  constructor(private readonly repo: ExamPaperRepository) {}

  async list(query: ExamPaperQueryDto): Promise<PageResult<ExamPaperListItem>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const [rows, total] = await this.repo.list(query, (page - 1) * pageSize, pageSize);
    return { items: rows.map((row) => this.toListItem(row)), total, page, pageSize };
  }

  async summary(query: ExamPaperQueryDto): Promise<ExamPaperSummary> {
    const s = await this.repo.summary(query);
    const avgTotal = Number(s.avg.totalScore ?? 0);
    const avgPass = Number(s.avg.passScore ?? 0);
    return {
      total: s.total,
      draft: s.draft,
      published: s.published,
      manual: s.manual,
      random: s.random,
      avgTotalScore: round2(avgTotal),
      avgPassScore: round2(avgPass),
      avgPassRate: avgTotal > 0 ? round2((avgPass / avgTotal) * 100) : 0,
    };
  }

  /** 新建时的下一个编号：P-年份-四位序号（当年最大号 +1） */
  nextCode(): Promise<string> {
    return this.repo.nextCode();
  }

  async detail(id: string): Promise<ExamPaperDetail> {
    const row = await this.repo.findDetail(id);
    if (!row) throw new BizException(ERRORS.EXAM_PAPER_NOT_FOUND, `id=${id}`);
    return this.toDetail(row);
  }

  /** 随机规则试算：不落库，返回每条规则的圈定数与抽样预览 */
  async preview(rules: ExamPaperRuleDto[]): Promise<ExamPaperPreviewResult> {
    await this.assertRules(rules);
    const draw = await this.draw(rules);
    return {
      ok: draw.ok,
      message: draw.message,
      rules: draw.ruleResults,
      totalQuestions: draw.picked.length,
      totalScore: round2(draw.totalScore),
      sample: draw.picked.slice(0, 20).map((item) => ({
        id: item.question.id,
        code: item.question.code,
        type: item.question.type,
        difficulty: item.question.difficulty,
        contentZh: item.question.contentZh,
        contentVi: item.question.contentVi,
        score: item.score,
      })),
    };
  }

  async create(auth: RequestAuth, dto: CreateExamPaperDto): Promise<ExamPaperDetail> {
    if (await this.repo.codeExists(dto.code)) {
      throw new BizException(ERRORS.EXAM_PAPER_CODE_EXISTS, `code=${dto.code}`);
    }
    const composed = await this.compose(dto);
    const created = await this.repo.create(
      this.toWriteData(dto, composed.totalScore),
      composed.questions,
      composed.rules,
      auth.userId,
    );
    return this.toDetail(created);
  }

  async update(auth: RequestAuth, id: string, dto: UpdateExamPaperDto): Promise<ExamPaperDetail> {
    const paper = await this.repo.findById(id);
    if (!paper) throw new BizException(ERRORS.EXAM_PAPER_NOT_FOUND, `id=${id}`);
    if (paper.status !== 'DRAFT') {
      throw new BizException(ERRORS.EXAM_PAPER_STATUS_INVALID, `status=${paper.status}`);
    }
    if (paper.version !== dto.version) {
      throw new BizException(ERRORS.EXAM_PAPER_STATUS_INVALID, `version=${dto.version}`);
    }
    if (await this.repo.codeExists(dto.code, id)) {
      throw new BizException(ERRORS.EXAM_PAPER_CODE_EXISTS, `code=${dto.code}`);
    }
    const composed = await this.compose(dto);
    const ok = await this.repo.replace(
      id,
      dto.version,
      this.toWriteData(dto, composed.totalScore),
      composed.questions,
      composed.rules,
      auth.userId,
    );
    if (!ok) throw new BizException(ERRORS.EXAM_PAPER_STATUS_INVALID, `id=${id}`);
    return this.detail(id);
  }

  async publish(auth: RequestAuth, id: string, version: number): Promise<ExamPaperDetail> {
    const paper = await this.repo.findDetail(id);
    if (!paper) throw new BizException(ERRORS.EXAM_PAPER_NOT_FOUND, `id=${id}`);
    if (paper.status !== 'DRAFT') {
      throw new BizException(ERRORS.EXAM_PAPER_STATUS_INVALID, `status=${paper.status}`);
    }
    if (paper.version !== version) {
      throw new BizException(ERRORS.EXAM_PAPER_STATUS_INVALID, `version=${version}`);
    }
    if (paper.questions.length === 0) {
      throw new BizException(ERRORS.EXAM_PAPER_QUESTION_INVALID, 'empty paper');
    }
    const ok = await this.repo.setStatus(id, version, ['DRAFT'], 'PUBLISHED', auth.userId);
    if (!ok) throw new BizException(ERRORS.EXAM_PAPER_STATUS_INVALID, `id=${id}`);
    return this.detail(id);
  }

  async withdraw(auth: RequestAuth, id: string, version: number): Promise<ExamPaperDetail> {
    const paper = await this.repo.findById(id);
    if (!paper) throw new BizException(ERRORS.EXAM_PAPER_NOT_FOUND, `id=${id}`);
    if (paper.status !== 'PUBLISHED') {
      throw new BizException(ERRORS.EXAM_PAPER_STATUS_INVALID, `status=${paper.status}`);
    }
    if (paper.version !== version) {
      throw new BizException(ERRORS.EXAM_PAPER_STATUS_INVALID, `version=${version}`);
    }
    const ok = await this.repo.setStatus(id, version, ['PUBLISHED'], 'DRAFT', auth.userId);
    if (!ok) throw new BizException(ERRORS.EXAM_PAPER_STATUS_INVALID, `id=${id}`);
    return this.detail(id);
  }

  async remove(auth: RequestAuth, id: string, version: number): Promise<{ ok: true }> {
    const paper = await this.repo.findById(id);
    if (!paper) throw new BizException(ERRORS.EXAM_PAPER_NOT_FOUND, `id=${id}`);
    if (paper.status !== 'DRAFT') {
      throw new BizException(ERRORS.EXAM_PAPER_STATUS_INVALID, `status=${paper.status}`);
    }
    if (paper.version !== version) {
      throw new BizException(ERRORS.EXAM_PAPER_STATUS_INVALID, `version=${version}`);
    }
    const ok = await this.repo.softDelete(id, version, auth.userId);
    if (!ok) throw new BizException(ERRORS.EXAM_PAPER_STATUS_INVALID, `id=${id}`);
    return { ok: true };
  }

  // ---------------- 内部：组卷校验与抽题 ----------------

  /** 按方式组卷：手动校验题目可用性，随机按规则抽题；两者都把分值固化 */
  private async compose(dto: CreateExamPaperDto): Promise<{
    questions: PaperQuestionWriteData[];
    rules: PaperRuleWriteData[];
    totalScore: number;
  }> {
    const total = await (async () => {
      if (dto.mode === 'MANUAL') {
        return this.composeManual(dto);
      }
      await this.assertRules(dto.rules ?? []);
      const draw = await this.draw(dto.rules ?? []);
      if (!draw.ok) throw new BizException(ERRORS.EXAM_PAPER_RULE_INSUFFICIENT, draw.message);
      return {
        questions: draw.picked.map((item) => ({
          questionId: item.question.id,
          score: item.score,
          sortOrder: item.sortOrder,
        })),
        totalScore: draw.totalScore,
      };
    })();

    if (dto.mode === 'MANUAL' && total.questions.length === 0) {
      throw new BizException(ERRORS.EXAM_PAPER_QUESTION_INVALID, 'manual paper empty');
    }
    if (dto.passScore > total.totalScore) {
      throw new BizException(
        ERRORS.EXAM_PAPER_SCORE_INVALID,
        `passScore=${dto.passScore} total=${total.totalScore}`,
      );
    }

    const rules: PaperRuleWriteData[] =
      dto.mode === 'RANDOM'
        ? (dto.rules ?? []).map((rule, index) => ({
            type: rule.type ?? null,
            difficulty: rule.difficulty ?? null,
            knowledgePointId: rule.knowledgePointId ?? null,
            count: rule.count,
            score: round2(rule.score),
            sortOrder: rule.sortOrder ?? index + 1,
          }))
        : [];

    return { questions: total.questions, rules, totalScore: total.totalScore };
  }

  private async composeManual(dto: CreateExamPaperDto): Promise<{
    questions: PaperQuestionWriteData[];
    totalScore: number;
  }> {
    const list = dto.questions ?? [];
    if (list.length === 0) return { questions: [], totalScore: 0 };
    const ids = list.map((q) => q.questionId);
    if (new Set(ids).size !== ids.length) {
      throw new BizException(ERRORS.EXAM_PAPER_QUESTION_INVALID, 'duplicate question');
    }
    const rows = await this.repo.questionsForCompose(ids);
    const byId = new Map(rows.map((row) => [row.id, row]));
    const questions = list.map((item, index) => {
      const question = byId.get(item.questionId);
      if (!question || question.deletedAt || question.status !== 'PUBLISHED') {
        throw new BizException(ERRORS.EXAM_PAPER_QUESTION_INVALID, `questionId=${item.questionId}`);
      }
      return {
        questionId: item.questionId,
        score: round2(item.score),
        sortOrder: item.sortOrder ?? index + 1,
      };
    });
    const totalScore = round2(questions.reduce((sum, q) => sum + q.score, 0));
    return { questions, totalScore };
  }

  /** 规则合法性：至少 1 条，知识点必须存在且启用 */
  private async assertRules(rules: ExamPaperRuleDto[]): Promise<void> {
    if (rules.length === 0) {
      throw new BizException(ERRORS.EXAM_PAPER_RULE_INVALID, 'empty rules');
    }
    const kpIds = [...new Set(rules.map((r) => r.knowledgePointId).filter(Boolean))] as string[];
    const active = await this.repo.activeKnowledgePointIds(kpIds);
    for (const rule of rules) {
      if (rule.knowledgePointId && !active.has(rule.knowledgePointId)) {
        throw new BizException(ERRORS.EXAM_PAPER_RULE_INVALID, `knowledgePointId=${rule.knowledgePointId}`);
      }
    }
  }

  /**
   * 按规则逐条抽题：同一卷内已抽中的题不再参与后续规则；
   * 某条规则可选题不足时继续算完其余规则，最后统一报缺口（便于前端提示）。
   */
  private async draw(rules: ExamPaperRuleDto[]): Promise<DrawResult> {
    const pool = await this.repo.publishedQuestionPool();
    const used = new Set<string>();
    const picked: DrawnQuestion[] = [];
    const ruleResults: ExamPaperPreviewResult['rules'] = [];
    const deficits: string[] = [];
    let totalScore = 0;

    rules.forEach((rule, index) => {
      const matched = pool.filter((q) => this.matchRule(q, rule));
      const candidates = matched.filter((q) => !used.has(q.id));
      const take = shuffle(candidates).slice(0, rule.count);
      take.forEach((question) => {
        used.add(question.id);
        totalScore += rule.score;
        picked.push({ question, score: rule.score, sortOrder: picked.length + 1 });
      });
      if (take.length < rule.count) {
        deficits.push(
          `第 ${index + 1} 条规则需 ${rule.count} 道、可抽 ${take.length} 道（范围内 ${matched.length} 道，已被前序规则占用 ${matched.length - candidates.length} 道）`,
        );
      }
      ruleResults.push({
        ruleIndex: index,
        matched: matched.length,
        picked: rule.count,
        available: take.length,
        score: round2(rule.score * take.length),
      });
    });

    return {
      ok: deficits.length === 0,
      message: deficits.length ? deficits.join('；') : undefined,
      picked,
      ruleResults,
      totalScore: round2(totalScore),
    };
  }

  private matchRule(question: PublishedQuestionRow, rule: ExamPaperRuleDto): boolean {
    if (rule.type && question.type !== rule.type) return false;
    if (rule.difficulty && question.difficulty !== rule.difficulty) return false;
    if (rule.knowledgePointId && !question.knowledgePointIds.includes(rule.knowledgePointId)) {
      return false;
    }
    return true;
  }

  // ---------------- 内部：映射 ----------------

  private toWriteData(dto: CreateExamPaperDto, totalScore: number) {
    return {
      code: dto.code,
      titleZh: dto.titleZh,
      titleVi: dto.titleVi,
      titleEn: dto.titleEn ?? null,
      remark: dto.remark ?? null,
      mode: dto.mode,
      totalScore,
      passScore: round2(dto.passScore),
      durationMinutes: dto.durationMinutes ?? 60,
    };
  }

  private toListItem(row: PaperRow): ExamPaperListItem {
    return {
      id: row.id,
      code: row.code,
      titleZh: row.titleZh,
      titleVi: row.titleVi,
      titleEn: row.titleEn,
      mode: row.mode,
      status: row.status,
      totalScore: Number(row.totalScore),
      passScore: Number(row.passScore),
      durationMinutes: row.durationMinutes,
      questionCount: row._count.questions,
      version: row.version,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  private toDetail(row: PaperDetailRow): ExamPaperDetail {
    const questions: ExamPaperQuestionItem[] = row.questions.map((item) => ({
      id: item.id,
      questionId: item.questionId,
      code: item.question.code,
      type: item.question.type,
      difficulty: item.question.difficulty,
      contentZh: item.question.contentZh,
      contentVi: item.question.contentVi,
      contentEn: item.question.contentEn,
      score: Number(item.score),
      defaultScore: Number(item.question.score),
      sortOrder: item.sortOrder,
    }));
    const rules: ExamPaperRuleItem[] = row.rules.map((rule) => ({
      id: rule.id,
      type: rule.type,
      difficulty: rule.difficulty,
      knowledgePointId: rule.knowledgePointId,
      knowledgePointName: rule.knowledgePoint?.nameZh ?? null,
      count: rule.count,
      score: Number(rule.score),
      sortOrder: rule.sortOrder,
    }));
    return {
      id: row.id,
      code: row.code,
      titleZh: row.titleZh,
      titleVi: row.titleVi,
      titleEn: row.titleEn,
      remark: row.remark,
      mode: row.mode,
      status: row.status,
      totalScore: Number(row.totalScore),
      passScore: Number(row.passScore),
      durationMinutes: row.durationMinutes,
      questionCount: questions.length,
      version: row.version,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
      questions,
      rules,
    };
  }
}