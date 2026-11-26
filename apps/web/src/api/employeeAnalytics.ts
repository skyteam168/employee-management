/** 人员分析接口（M4-03，rule.md §7.7：URL 只在本文件出现） */
import type {
  EmployeeAnalyticsDimension,
  EmployeeGrowthCurve,
  EmployeeRankingSummary,
} from '@em/shared';
import { currentLocale } from '@/locales';
import { http, request } from './http';

export interface EmployeeRankingQuery {
  /** 成绩发布时间起（YYYY-MM-DD，默认近 90 天） */
  from?: string;
  /** 成绩发布时间止（YYYY-MM-DD，含当日） */
  to?: string;
  /** 排名维度：workshop（默认）/ team，非法值后端返回 4053 */
  dimension?: EmployeeAnalyticsDimension;
  /** 部门/车间 id（子树语义） */
  deptId?: string;
  /** 钻取：dimension=team 时限定某个车间 */
  parentId?: string;
  /** 组织排名样本门槛 1–100（默认 3），非法值返回 4055 */
  minSample?: number;
}

export interface EmployeeGrowthQuery {
  from?: string;
  to?: string;
  /** 员工 id（必填，超出数据范围返回 4054） */
  employeeId: string;
}

export const employeeAnalyticsApi = {
  /** 车间/班组排名 + 个人榜 —— analytics:employee:read（601） */
  ranking(params: EmployeeRankingQuery): Promise<EmployeeRankingSummary> {
    return http.get<EmployeeRankingSummary>('/analytics/employee/ranking', { params });
  },
  /** 个人成长曲线 —— analytics:employee:read（601） */
  growth(params: EmployeeGrowthQuery): Promise<EmployeeGrowthCurve> {
    return http.get<EmployeeGrowthCurve>('/analytics/employee/growth', { params });
  },
  /** 导出排名明细 CSV（Blob）—— analytics:export（602），表头随界面语言 */
  exportCsv(params: EmployeeRankingQuery): Promise<Blob> {
    return request<Blob>({
      url: '/analytics/employee/ranking/export',
      method: 'GET',
      params: { ...params, lang: currentLocale() },
      responseType: 'blob',
      timeout: 60000,
    });
  },
};

export default employeeAnalyticsApi;