/** 审计日志接口（rule.md §7.7：URL 只在本文件出现） */
import type { PageResult } from '@em/shared';
import { http } from './http';

export interface AuditLogItem {
  id: string;
  traceId: string | null;
  userId: string | null;
  username: string | null;
  module: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  method: string | null;
  path: string | null;
  ip: string | null;
  success: boolean;
  errorCode: number | null;
  durationMs: number | null;
  createdAt: string;
}

/** 详情额外带上脱敏后的入参 */
export interface AuditLogDetail extends AuditLogItem {
  userAgent: string | null;
  payload: unknown;
}

export interface AuditQuery {
  page?: number;
  pageSize?: number;
  username?: string;
  module?: string;
  action?: string;
  /** true 只看成功，false 只看失败 */
  success?: boolean;
  /** ISO 字符串 */
  dateFrom?: string;
  /** ISO 字符串 */
  dateTo?: string;
}

export const auditApi = {
  list(query: AuditQuery): Promise<PageResult<AuditLogItem>> {
    return http.get<PageResult<AuditLogItem>>('/audit-logs', { params: query });
  },
  /** 已出现过的模块清单，用于筛选下拉 */
  modules(): Promise<Array<{ module: string }>> {
    return http.get<Array<{ module: string }>>('/audit-logs/modules');
  },
  detail(id: string): Promise<AuditLogDetail> {
    return http.get<AuditLogDetail>(`/audit-logs/${id}`);
  },
};

export default auditApi;