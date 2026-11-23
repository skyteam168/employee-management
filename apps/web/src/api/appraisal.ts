/** 考核模板与考核记录接口（rule.md §7.7：URL 只在本文件出现） */
import type {
  AppraisalAppealResult,
  AppraisalLatestItem,
  AppraisalRecordDetail,
  AppraisalRecordListItem,
  AppraisalRecordStatus,
  AppraisalRecordSummary,
  AppraisalScoreInput,
  AppraisalTemplateDetail,
  AppraisalTemplateListItem,
  AppraisalTemplateStatus,
  AppraisalTemplateSummary,
  PageResult,
} from '@em/shared';
import { http } from './http';

export interface AppraisalTemplateQuery {
  page?: number;
  pageSize?: number;
  /** 模板编号 / 名称关键字（中越英） */
  keyword?: string;
  status?: AppraisalTemplateStatus;
}

export interface AppraisalIndicatorPayload {
  nameZh: string;
  nameVi: string;
  nameEn?: string;
  /** 权重百分比，两位小数 */
  weight: number;
  /** 指标满分 */
  maxScore: number;
  sortOrder?: number;
  remark?: string;
}

export interface AppraisalGradePayload {
  level: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string;
  minScore: number;
  maxScore: number;
  sortOrder?: number;
}

/** 新建 / 编辑入参，字段与后端 CreateAppraisalTemplateDto 对齐 */
export interface AppraisalTemplatePayload {
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string;
  descZh?: string;
  descVi?: string;
  descEn?: string;
  maxScore?: number;
  status?: AppraisalTemplateStatus;
  remark?: string;
  indicators: AppraisalIndicatorPayload[];
  grades: AppraisalGradePayload[];
}

/** 编辑时额外带乐观锁版本号 */
export interface AppraisalTemplateUpdatePayload extends AppraisalTemplatePayload {
  version: number;
}

export const appraisalTemplateApi = {
  list(query: AppraisalTemplateQuery = {}): Promise<PageResult<AppraisalTemplateListItem>> {
    return http.get<PageResult<AppraisalTemplateListItem>>('/appraisal-templates', { params: query });
  },
  summary(query: AppraisalTemplateQuery = {}): Promise<AppraisalTemplateSummary> {
    return http.get<AppraisalTemplateSummary>('/appraisal-templates/stats', { params: query });
  },
  detail(id: string): Promise<AppraisalTemplateDetail> {
    return http.get<AppraisalTemplateDetail>(`/appraisal-templates/${id}`);
  },
  create(payload: AppraisalTemplatePayload): Promise<AppraisalTemplateDetail> {
    return http.post<AppraisalTemplateDetail>('/appraisal-templates', payload);
  },
  update(id: string, payload: AppraisalTemplateUpdatePayload): Promise<AppraisalTemplateDetail> {
    return http.patch<AppraisalTemplateDetail>(`/appraisal-templates/${id}`, payload);
  },
  changeStatus(
    id: string,
    status: AppraisalTemplateStatus,
    version: number,
  ): Promise<AppraisalTemplateDetail> {
    return http.patch<AppraisalTemplateDetail>(`/appraisal-templates/${id}/status`, {
      status,
      version,
    });
  },
  remove(id: string, version: number): Promise<{ ok: true }> {
    return http.delete<{ ok: true }>(`/appraisal-templates/${id}`, { params: { version } });
  },
};

// ===== 考核记录（M2-04） =====

export interface AppraisalRecordQuery {
  page?: number;
  pageSize?: number;
  /** 记录编号 / 工号 / 姓名 / 模板名称 */
  keyword?: string;
  status?: AppraisalRecordStatus;
  employeeId?: string;
  deptId?: string;
  templateId?: string;
  /** 考核期间（YYYY-MM-DD） */
  from?: string;
  to?: string;
}

/** 新建 / 编辑入参，字段与后端 CreateAppraisalRecordDto 对齐 */
export interface AppraisalRecordPayload {
  employeeId: string;
  templateId: string;
  periodStart: string;
  periodEnd: string;
  scores: AppraisalScoreInput[];
  remark?: string;
  /** 新建后直接提交复核 */
  submit?: boolean;
}

export interface AppraisalRecordUpdatePayload extends AppraisalRecordPayload {
  version: number;
}

export const appraisalRecordApi = {
  list(query: AppraisalRecordQuery = {}): Promise<PageResult<AppraisalRecordListItem>> {
    return http.get<PageResult<AppraisalRecordListItem>>('/appraisals', { params: query });
  },
  summary(query: AppraisalRecordQuery = {}): Promise<AppraisalRecordSummary> {
    return http.get<AppraisalRecordSummary>('/appraisals/stats', { params: query });
  },
  /**
   * 员工维度最近一次考核结果（M2-05）。
   * 后端单次上限 50 个员工 id，员工列表一页可达 200，故按 50 一批并发取后合并。
   */
  async latest(employeeIds: string[]): Promise<AppraisalLatestItem[]> {
    const ids = Array.from(new Set(employeeIds.filter((id) => !!id)));
    if (ids.length === 0) return [];
    const batches: string[][] = [];
    for (let i = 0; i < ids.length; i += 50) batches.push(ids.slice(i, i + 50));
    const pages = await Promise.all(
      batches.map((batch) =>
        http.get<AppraisalLatestItem[]>('/appraisals/latest', {
          params: { employeeIds: batch.join(',') },
        }),
      ),
    );
    return pages.flat();
  },
  detail(id: string): Promise<AppraisalRecordDetail> {
    return http.get<AppraisalRecordDetail>(`/appraisals/${id}`);
  },
  create(payload: AppraisalRecordPayload): Promise<AppraisalRecordDetail> {
    return http.post<AppraisalRecordDetail>('/appraisals', payload);
  },
  update(id: string, payload: AppraisalRecordUpdatePayload): Promise<AppraisalRecordDetail> {
    return http.patch<AppraisalRecordDetail>(`/appraisals/${id}`, payload);
  },
  submit(id: string, version: number): Promise<AppraisalRecordDetail> {
    return http.post<AppraisalRecordDetail>(`/appraisals/${id}/submit`, { version });
  },
  review(
    id: string,
    payload: { decision: 'APPROVE' | 'REJECT'; comment?: string; version: number },
  ): Promise<AppraisalRecordDetail> {
    return http.post<AppraisalRecordDetail>(`/appraisals/${id}/review`, payload);
  },
  appeal(id: string, reason: string, version: number): Promise<AppraisalRecordDetail> {
    return http.post<AppraisalRecordDetail>(`/appraisals/${id}/appeal`, { reason, version });
  },
  withdrawAppeal(id: string, version: number): Promise<AppraisalRecordDetail> {
    return http.post<AppraisalRecordDetail>(`/appraisals/${id}/appeal/withdraw`, { version });
  },
  resolveAppeal(
    id: string,
    payload: { decision: AppraisalAppealResult; adjustedScore?: number; comment?: string; version: number },
  ): Promise<AppraisalRecordDetail> {
    return http.post<AppraisalRecordDetail>(`/appraisals/${id}/appeal/resolve`, payload);
  },
  remove(id: string, version: number): Promise<{ ok: true }> {
    return http.delete<{ ok: true }>(`/appraisals/${id}`, { params: { version } });
  },
};