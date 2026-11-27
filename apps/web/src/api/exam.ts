/** 题库接口（rule.md §7.7：URL 只在本文件出现） */
import type {
  ExamKnowledgePointItem,
  ExamMediaUploadResult,
  ExamPaperDetail,
  ExamPaperListItem,
  ExamPaperMode,
  ExamPaperPreviewResult,
  ExamPaperStatus,
  ExamPaperSummary,
  ExamQuestionDetail,
  ExamQuestionDifficulty,
  ExamQuestionListItem,
  ExamQuestionStatus,
  ExamQuestionSummary,
  ExamQuestionType,
  PageResult,
} from '@em/shared';
import { http } from './http';

export interface ExamQuestionQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
  type?: ExamQuestionType;
  /** M3-02：难度 / 审核状态 / 知识点筛选 */
  difficulty?: ExamQuestionDifficulty;
  status?: ExamQuestionStatus;
  knowledgePointId?: string;
}

export interface ExamQuestionOptionPayload {
  key: string;
  textZh: string;
  textVi: string;
  textEn?: string;
  /** M3-10：选项配图 objectKey */
  imageKey?: string | null;
  isCorrect: boolean;
  sortOrder?: number;
}

export interface ExamQuestionRubricPayload {
  itemZh: string;
  itemVi: string;
  itemEn?: string;
  maxScore: number;
  criteriaZh?: string;
  criteriaVi?: string;
  sortOrder?: number;
}

/** 新建/编辑共用的题目载荷；编辑时另带 version */
export interface ExamQuestionPayload {
  code: string;
  type: ExamQuestionType;
  contentZh: string;
  contentVi: string;
  contentEn?: string;
  /** M3-10：题干配图 objectKey */
  imageKey?: string | null;
  fillAnswers?: string[];
  answerZh?: string;
  answerVi?: string;
  analysisZh?: string;
  analysisVi?: string;
  score?: number;
  remark?: string;
  /** M3-02：难度与知识点标签 */
  difficulty?: ExamQuestionDifficulty;
  knowledgePointIds?: string[];
  options?: ExamQuestionOptionPayload[];
  rubrics?: ExamQuestionRubricPayload[];
}

export interface ExamQuestionUpdatePayload extends ExamQuestionPayload {
  version: number;
}

/** 图片令牌（M3-10）：与后端 base64url 保持一致，objectKey → token */
export function examImageToken(objectKey: string): string {
  return btoa(objectKey).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 图片读取地址（登录态由 http 拦截器带令牌，这里给 src 用） */
export function examImageUrl(objectKey: string): string {
  return `/exam-questions/images/${examImageToken(objectKey)}`;
}

/** 知识点维护载荷（新增 / 编辑共用，编辑另带 version） */
export interface KnowledgePointPayload {
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string;
  description?: string;
  enabled?: boolean;
  sortOrder?: number;
}

export interface KnowledgePointUpdatePayload extends KnowledgePointPayload {
  version: number;
}

export interface KnowledgePointQuery {
  keyword?: string;
  enabled?: boolean;
}

export const examQuestionApi = {
  list(params: ExamQuestionQuery): Promise<PageResult<ExamQuestionListItem>> {
    return http.get<PageResult<ExamQuestionListItem>>('/exam-questions', { params });
  },
  stats(params: ExamQuestionQuery = {}): Promise<ExamQuestionSummary> {
    return http.get<ExamQuestionSummary>('/exam-questions/stats', { params });
  },
  detail(id: string): Promise<ExamQuestionDetail> {
    return http.get<ExamQuestionDetail>(`/exam-questions/${id}`);
  },
  create(payload: ExamQuestionPayload): Promise<ExamQuestionDetail> {
    return http.post<ExamQuestionDetail>('/exam-questions', payload);
  },
  update(id: string, payload: ExamQuestionUpdatePayload): Promise<ExamQuestionDetail> {
    return http.patch<ExamQuestionDetail>(`/exam-questions/${id}`, payload);
  },
  remove(id: string, version: number): Promise<{ ok: true }> {
    return http.delete<{ ok: true }>(`/exam-questions/${id}`, { params: { version } });
  },
  /** M3-02：提交审核 / 撤回 / 审核 */
  submit(id: string, version: number): Promise<ExamQuestionDetail> {
    return http.post<ExamQuestionDetail>(`/exam-questions/${id}/submit`, { version });
  },
  withdraw(id: string, version: number): Promise<ExamQuestionDetail> {
    return http.post<ExamQuestionDetail>(`/exam-questions/${id}/withdraw`, { version });
  },
  review(
    id: string,
    payload: { version: number; action: 'APPROVE' | 'REJECT'; remark?: string },
  ): Promise<ExamQuestionDetail> {
    return http.post<ExamQuestionDetail>(`/exam-questions/${id}/review`, payload);
  },
  /** M3-10：上传题目配图（PNG/JPG/WEBP/GIF，≤ 5MB） */
  uploadImage(file: File): Promise<ExamMediaUploadResult> {
    const form = new FormData();
    form.append('file', file);
    return http.post<ExamMediaUploadResult>('/exam-questions/images', form);
  },
  /** M3-10：按 objectKey 拉图片字节（img 标签带不了 Authorization，故用 blob） */
  imageBlob(objectKey: string): Promise<Blob> {
    return http.get<Blob>(examImageUrl(objectKey), { responseType: 'blob' });
  },
};

export const examKnowledgePointApi = {
  list(params: KnowledgePointQuery = {}): Promise<ExamKnowledgePointItem[]> {
    return http.get<ExamKnowledgePointItem[]>('/exam-knowledge-points', { params });
  },
  create(payload: KnowledgePointPayload): Promise<ExamKnowledgePointItem> {
    return http.post<ExamKnowledgePointItem>('/exam-knowledge-points', payload);
  },
  update(id: string, payload: KnowledgePointUpdatePayload): Promise<ExamKnowledgePointItem> {
    return http.patch<ExamKnowledgePointItem>(`/exam-knowledge-points/${id}`, payload);
  },
  remove(id: string, version: number): Promise<{ id: string }> {
    return http.delete<{ id: string }>(`/exam-knowledge-points/${id}`, { params: { version } });
  },
};

/** ===== 组卷（M3-03） ===== */

export interface ExamPaperQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
  mode?: ExamPaperMode;
  status?: ExamPaperStatus;
}

/** 手动组卷：入卷题目与本题分值（不传 sortOrder 按数组顺序） */
export interface ExamPaperQuestionPayload {
  questionId: string;
  score: number;
  sortOrder?: number;
}

/** 随机组卷：规则项，三项范围条件都可空（空=不限） */
export interface ExamPaperRulePayload {
  type?: ExamQuestionType;
  difficulty?: ExamQuestionDifficulty;
  knowledgePointId?: string;
  count: number;
  score: number;
  sortOrder?: number;
}

/** 新建/编辑共用的试卷载荷；编辑时另带 version */
export interface ExamPaperPayload {
  code: string;
  titleZh: string;
  titleVi: string;
  titleEn?: string;
  mode: ExamPaperMode;
  passScore: number;
  durationMinutes: number;
  remark?: string;
  questions?: ExamPaperQuestionPayload[];
  rules?: ExamPaperRulePayload[];
}

export interface ExamPaperUpdatePayload extends ExamPaperPayload {
  version: number;
}

export const examPaperApi = {
  list(params: ExamPaperQuery): Promise<PageResult<ExamPaperListItem>> {
    return http.get<PageResult<ExamPaperListItem>>('/exam-papers', { params });
  },
  stats(params: ExamPaperQuery = {}): Promise<ExamPaperSummary> {
    return http.get<ExamPaperSummary>('/exam-papers/stats', { params });
  },
  /** 自动生成的下一个试卷编号（P-YYYY-####） */
  nextCode(): Promise<string> {
    return http.get<string>('/exam-papers/next-code');
  },
  detail(id: string): Promise<ExamPaperDetail> {
    return http.get<ExamPaperDetail>(`/exam-papers/${id}`);
  },
  /** 随机规则试算（不落库） */
  preview(rules: ExamPaperRulePayload[]): Promise<ExamPaperPreviewResult> {
    return http.post<ExamPaperPreviewResult>('/exam-papers/preview', { rules });
  },
  create(payload: ExamPaperPayload): Promise<ExamPaperDetail> {
    return http.post<ExamPaperDetail>('/exam-papers', payload);
  },
  update(id: string, payload: ExamPaperUpdatePayload): Promise<ExamPaperDetail> {
    return http.patch<ExamPaperDetail>(`/exam-papers/${id}`, payload);
  },
  remove(id: string, version: number): Promise<{ ok: true }> {
    return http.delete<{ ok: true }>(`/exam-papers/${id}`, { params: { version } });
  },
  publish(id: string, version: number): Promise<ExamPaperDetail> {
    return http.post<ExamPaperDetail>(`/exam-papers/${id}/publish`, { version });
  },
  withdraw(id: string, version: number): Promise<ExamPaperDetail> {
    return http.post<ExamPaperDetail>(`/exam-papers/${id}/withdraw`, { version });
  },
};