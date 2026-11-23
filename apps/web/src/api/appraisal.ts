/** 考核模板接口（rule.md §7.7：URL 只在本文件出现） */
import type {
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