/** 考试下发接口（rule.md §7.7：URL 只在本文件出现） */
import type {
  ExamTaskDetail,
  ExamTaskListItem,
  ExamTaskParticipantItem,
  ExamTaskStatus,
  ExamTaskSummary,
  ExamTaskTargetPreviewResult,
  ExamTaskTargetType,
  ExamTaskWindowState,
  PageResult,
} from '@em/shared';
import { http } from './http';

export interface ExamTaskQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
  status?: ExamTaskStatus;
  /** 按当前时间算的时间窗筛选 */
  window?: ExamTaskWindowState;
}

export interface ExamTaskTargetPayload {
  targetType: ExamTaskTargetType;
  deptId?: string;
  positionId?: string;
  employeeId?: string;
}

/** 新建/编辑共用的下发载荷；编辑时另带 version */
export interface ExamTaskPayload {
  code: string;
  paperId: string;
  titleZh: string;
  titleVi: string;
  titleEn?: string;
  remark?: string;
  /** ISO 时间串 */
  startAt: string;
  endAt: string;
  /** 作答次数上限 1–10（重考次数 = 上限 − 1） */
  maxAttempts: number;
  /** M3-07 防作弊：是否打乱题目 / 选项顺序（默认开，不传按开启处理） */
  shuffleQuestions?: boolean;
  shuffleOptions?: boolean;
  targets: ExamTaskTargetPayload[];
}

export interface ExamTaskUpdatePayload extends ExamTaskPayload {
  version: number;
}

export interface ExamTaskParticipantQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
}

export const examTaskApi = {
  list(params: ExamTaskQuery): Promise<PageResult<ExamTaskListItem>> {
    return http.get<PageResult<ExamTaskListItem>>('/exam-tasks', { params });
  },
  stats(params: ExamTaskQuery = {}): Promise<ExamTaskSummary> {
    return http.get<ExamTaskSummary>('/exam-tasks/stats', { params });
  },
  /** 自动生成的下一个任务编号（T-YYYY-####） */
  nextCode(): Promise<string> {
    return http.get<string>('/exam-tasks/next-code');
  },
  detail(id: string): Promise<ExamTaskDetail> {
    return http.get<ExamTaskDetail>(`/exam-tasks/${id}`);
  },
  participants(id: string, params: ExamTaskParticipantQuery = {}): Promise<PageResult<ExamTaskParticipantItem>> {
    return http.get<PageResult<ExamTaskParticipantItem>>(`/exam-tasks/${id}/participants`, { params });
  },
  /** 试算下发目标会圈到多少人（不落库） */
  preview(targets: ExamTaskTargetPayload[]): Promise<ExamTaskTargetPreviewResult> {
    return http.post<ExamTaskTargetPreviewResult>('/exam-tasks/preview-participants', { targets });
  },
  create(payload: ExamTaskPayload): Promise<ExamTaskDetail> {
    return http.post<ExamTaskDetail>('/exam-tasks', payload);
  },
  update(id: string, payload: ExamTaskUpdatePayload): Promise<ExamTaskDetail> {
    return http.patch<ExamTaskDetail>(`/exam-tasks/${id}`, payload);
  },
  publish(id: string, version: number): Promise<ExamTaskDetail> {
    return http.post<ExamTaskDetail>(`/exam-tasks/${id}/publish`, { version });
  },
  withdraw(id: string, version: number): Promise<ExamTaskDetail> {
    return http.post<ExamTaskDetail>(`/exam-tasks/${id}/withdraw`, { version });
  },
  close(id: string, version: number): Promise<ExamTaskDetail> {
    return http.post<ExamTaskDetail>(`/exam-tasks/${id}/close`, { version });
  },
  remove(id: string, version: number): Promise<{ id: string }> {
    return http.delete<{ id: string }>(`/exam-tasks/${id}`, { params: { version } });
  },
};