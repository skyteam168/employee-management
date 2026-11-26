/** 考试成绩统计接口（M4-01，rule.md §7.7：URL 只在本文件出现） */
import type { ExamResultGranularity, ExamResultSummary } from '@em/shared';
import { currentLocale } from '@/locales';
import { http, request } from './http';

export interface ExamResultQuery {
  /** 发布时间起（YYYY-MM-DD） */
  from?: string;
  /** 发布时间止（YYYY-MM-DD，含当日） */
  to?: string;
  taskId?: string;
  /** 部门/车间 id（子树语义） */
  deptId?: string;
  positionId?: string;
  granularity?: ExamResultGranularity;
}

export const examResultApi = {
  /** 成绩统计汇总 —— exam:result:read */
  summary(params: ExamResultQuery): Promise<ExamResultSummary> {
    return http.get<ExamResultSummary>('/exam-results/summary', { params });
  },
  /** 导出成绩明细 CSV（Blob）—— exam:result:export，表头随界面语言 */
  exportCsv(params: ExamResultQuery): Promise<Blob> {
    return request<Blob>({
      url: '/exam-results/export',
      method: 'GET',
      params: { ...params, lang: currentLocale() },
      responseType: 'blob',
      timeout: 60000,
    });
  },
};

export default examResultApi;