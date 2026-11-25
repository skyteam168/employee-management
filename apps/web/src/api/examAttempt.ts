/** 作答端接口（M3-05，rule.md §7.7：URL 只在本文件出现） */
import type {
  ExamAnswerSaveItem,
  ExamAnswerSaveResult,
  ExamAttemptEventReportItem,
  ExamAttemptEventReportResult,
  ExamAttemptEventsResult,
  ExamAttemptHeartbeatResult,
  ExamAttemptProgressResult,
  ExamAttemptSession,
  ExamAttemptStatus,
  ExamAttemptSubmitResult,
  ExamMyExamItem,
} from '@em/shared';
import { http } from './http';

/** 管理端作答进度筛选（status=NOT_STARTED 表示参与人还没开考） */
export interface ExamAttemptProgressQuery {
  taskId: string;
  keyword?: string;
  status?: 'NOT_STARTED' | ExamAttemptStatus;
  page?: number;
  pageSize?: number;
}

export const examAttemptApi = {
  /** 我的考试：待开始 / 进行中 / 已交卷 / 已超时 / 已结束 */
  mine(): Promise<ExamMyExamItem[]> {
    return http.get<ExamMyExamItem[]>('/exam-attempts/mine');
  },
  /** 开考（进行中时幂等返回该次现场，前端与续答共用一套逻辑） */
  open(taskId: string): Promise<ExamAttemptSession> {
    return http.post<ExamAttemptSession>('/exam-attempts', {
      taskId,
      // M3-07 防作弊取证用，只取前 200 字
      deviceInfo: (navigator.userAgent || '').slice(0, 200),
    });
  },
  /** 续答 / 刷新恢复现场 */
  session(id: string): Promise<ExamAttemptSession> {
    return http.get<ExamAttemptSession>(`/exam-attempts/${id}`);
  },
  /** 批量保存答案（1–20 条/次，answeredAt 旧的补传不覆盖新答案） */
  save(id: string, items: ExamAnswerSaveItem[]): Promise<ExamAnswerSaveResult> {
    return http.patch<ExamAnswerSaveResult>(`/exam-attempts/${id}/answers`, { items });
  },
  /** 交卷（带上最后一批未同步答案，服务端先落库再封存） */
  submit(id: string, items: ExamAnswerSaveItem[] = []): Promise<ExamAttemptSubmitResult> {
    return http.post<ExamAttemptSubmitResult>(`/exam-attempts/${id}/submit`, items.length ? { items } : {});
  },
  /** 心跳：校准倒计时与服务端断线计数 */
  heartbeat(id: string): Promise<ExamAttemptHeartbeatResult> {
    return http.post<ExamAttemptHeartbeatResult>(`/exam-attempts/${id}/heartbeat`, {});
  },
  /** 切屏上报（M3-07：本人 + 进行中，1–20 条/次，服务端记时间） */
  reportEvents(
    id: string,
    items: ExamAttemptEventReportItem[],
  ): Promise<ExamAttemptEventReportResult> {
    return http.post<ExamAttemptEventReportResult>(`/exam-attempts/${id}/events`, { items });
  },
  /** 管理端·切屏记录（需要 exam:attempt:read） */
  events(id: string): Promise<ExamAttemptEventsResult> {
    return http.get<ExamAttemptEventsResult>(`/exam-attempts/${id}/events`);
  },
  /** 管理端·作答进度（需要 exam:attempt:read） */
  progress(params: ExamAttemptProgressQuery): Promise<ExamAttemptProgressResult> {
    return http.get<ExamAttemptProgressResult>('/exam-attempts', { params });
  },
};

export default examAttemptApi;