/** 考试分析接口（M4-02，rule.md §7.7：URL 只在本文件出现） */
import type { ExamAnalyticsDimension, ExamKnowledgeHeatmapSummary } from '@em/shared';
import { http } from './http';

export interface ExamHeatmapQuery {
  /** 成绩发布时间起（YYYY-MM-DD） */
  from?: string;
  /** 成绩发布时间止（YYYY-MM-DD，含当日） */
  to?: string;
  taskId?: string;
  /** 部门/车间 id（子树语义，按员工当前归属） */
  deptId?: string;
  positionId?: string;
  /** 对比维度：dept（默认）/ task / type / difficulty，非法值后端返回 4052 */
  dimension?: ExamAnalyticsDimension;
  /** 样本阈值 1–100，明细条数低于该值标「样本不足」 */
  minSample?: number;
}

export const examAnalyticsApi = {
  /** 知识点掌握热力图 —— analytics:exam:read */
  knowledgeHeatmap(params: ExamHeatmapQuery): Promise<ExamKnowledgeHeatmapSummary> {
    return http.get<ExamKnowledgeHeatmapSummary>('/analytics/exam/knowledge-heatmap', { params });
  },
};

export default examAnalyticsApi;