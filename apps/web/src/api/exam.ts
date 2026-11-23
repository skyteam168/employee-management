/** 题库接口（rule.md §7.7：URL 只在本文件出现） */
import type {
  ExamQuestionDetail,
  ExamQuestionListItem,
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
}

export interface ExamQuestionOptionPayload {
  key: string;
  textZh: string;
  textVi: string;
  textEn?: string;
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
  fillAnswers?: string[];
  answerZh?: string;
  answerVi?: string;
  analysisZh?: string;
  analysisVi?: string;
  score?: number;
  remark?: string;
  options?: ExamQuestionOptionPayload[];
  rubrics?: ExamQuestionRubricPayload[];
}

export interface ExamQuestionUpdatePayload extends ExamQuestionPayload {
  version: number;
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
};