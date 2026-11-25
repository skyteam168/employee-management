/** 阅卷与成绩发布接口（M3-06，rule.md §7.7：URL 只在本文件出现） */
import type {
  ExamGradingDetail,
  ExamGradingListItem,
  ExamGradingPublishPayload,
  ExamGradingPublishResult,
  ExamGradingSaveResult,
  ExamGradingScoreItem,
  ExamGradingStatusFilter,
  ExamGradingSummary,
} from '@em/shared';
import { http } from './http';

export interface ExamGradingQuery {
  taskId: string;
  keyword?: string;
  status?: ExamGradingStatusFilter;
  page?: number;
  pageSize?: number;
}

export interface ExamGradingListResult {
  summary: ExamGradingSummary;
  items: ExamGradingListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export const examGradingApi = {
  /** 阅卷列表（指标卡 + 分页，按人取最新一次作答）—— exam:attempt:read */
  list(params: ExamGradingQuery): Promise<ExamGradingListResult> {
    return http.get<ExamGradingListResult>('/exam-grades', { params });
  },
  /** 指标卡 —— exam:attempt:read */
  summary(taskId: string): Promise<ExamGradingSummary> {
    return http.get<ExamGradingSummary>('/exam-grades/summary', { params: { taskId } });
  },
  /** 阅卷详情（含标准答案与解析）—— exam:attempt:grade */
  detail(id: string): Promise<ExamGradingDetail> {
    return http.get<ExamGradingDetail>(`/exam-grades/${id}`);
  },
  /** 保存人工评分 —— exam:attempt:grade */
  saveScores(id: string, items: ExamGradingScoreItem[]): Promise<ExamGradingSaveResult> {
    return http.put<ExamGradingSaveResult>(`/exam-grades/${id}/scores`, { items });
  },
  /** 单份发布 —— exam:result:publish */
  publish(id: string): Promise<ExamGradingPublishResult> {
    return http.post<ExamGradingPublishResult>(`/exam-grades/${id}/publish`, {});
  },
  /** 批量发布（按任务或勾选）—— exam:result:publish */
  publishBatch(payload: ExamGradingPublishPayload): Promise<ExamGradingPublishResult> {
    return http.post<ExamGradingPublishResult>('/exam-grades/publish', payload);
  },
};

export default examGradingApi;