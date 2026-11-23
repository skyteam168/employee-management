/** 谈话记录接口（rule.md §7.7：URL 只在本文件出现） */
import type {
  PageResult,
  TalkAttachmentItem,
  TalkDetail,
  TalkFollowUpItem,
  TalkFollowUpStatus,
  TalkFollowUpSummary,
  TalkListItem,
  TalkParticipantRole,
  TalkSecrecy,
  TalkSummary,
} from '@em/shared';
import { http, request } from './http';

export interface TalkQuery {
  page?: number;
  pageSize?: number;
  employeeId?: string;
  /** 部门 id，与后端数据范围取交集 */
  deptId?: string;
  /** 字典 talk_type 的 itemKey */
  type?: string;
  secrecy?: TalkSecrecy;
  /** YYYY-MM-DD */
  from?: string;
  to?: string;
  keyword?: string;
}

export interface TalkParticipantPayload {
  role: TalkParticipantRole;
  name: string;
  employeeId?: string | null;
  userId?: string | null;
  sortOrder?: number;
}

/** 新建/编辑入参，字段与后端 CreateTalkDto 对齐（日期一律 YYYY-MM-DD） */
export interface TalkPayload {
  employeeId: string;
  talkAt: string;
  type: string;
  secrecy?: TalkSecrecy;
  topic: string;
  content?: string;
  talkerId?: string;
  talkerName?: string;
  participants?: TalkParticipantPayload[];
  /** 编辑时必传，服务端乐观锁 */
  version?: number;
}

export interface TalkFollowUpQuery {
  page?: number;
  pageSize?: number;
  talkId?: string;
  /** 被谈话员工 */
  employeeId?: string;
  /** 责任人 */
  ownerId?: string;
  status?: TalkFollowUpStatus;
  /** true 只看逾期，false 只看未逾期 */
  overdue?: boolean;
  /** YYYY-MM-DD */
  dueFrom?: string;
  dueTo?: string;
  keyword?: string;
}

/** 新建/编辑跟进事项（日期 YYYY-MM-DD，编辑必传 version） */
export interface TalkFollowUpPayload {
  title: string;
  ownerId?: string | null;
  dueDate: string;
  status?: TalkFollowUpStatus;
  remark?: string;
  version?: number;
}

export const talkApi = {
  list(query: TalkQuery): Promise<PageResult<TalkListItem>> {
    return http.get<PageResult<TalkListItem>>('/talks', { params: query });
  },
  summary(query: TalkQuery = {}): Promise<TalkSummary> {
    return http.get<TalkSummary>('/talks/summary', { params: query });
  },
  detail(id: string): Promise<TalkDetail> {
    return http.get<TalkDetail>(`/talks/${id}`);
  },
  create(payload: TalkPayload): Promise<TalkDetail> {
    return http.post<TalkDetail>('/talks', payload);
  },
  update(id: string, payload: TalkPayload): Promise<TalkDetail> {
    return http.patch<TalkDetail>(`/talks/${id}`, payload);
  },
  remove(id: string): Promise<{ ok: true }> {
    return http.delete<{ ok: true }>(`/talks/${id}`);
  },
  uploadAttachment(talkId: string, file: File): Promise<TalkAttachmentItem> {
    const form = new FormData();
    form.append('file', file);
    return http.post<TalkAttachmentItem>(`/talks/${talkId}/attachments`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    });
  },
  deleteAttachment(talkId: string, attachmentId: string): Promise<{ ok: true }> {
    return http.delete<{ ok: true }>(`/talks/${talkId}/attachments/${attachmentId}`);
  },
  /** 带令牌下载：拿到 Blob 后由调用方触发保存 */
  downloadAttachment(talkId: string, attachmentId: string): Promise<Blob> {
    return request<Blob>({
      url: `/talks/attachments/${attachmentId}/download`,
      method: 'GET',
      params: { talkId },
      responseType: 'blob',
    });
  },

  // ---------- 跟进事项（M2-02） ----------

  followUpList(query: TalkFollowUpQuery = {}): Promise<PageResult<TalkFollowUpItem>> {
    return http.get<PageResult<TalkFollowUpItem>>('/talks/follow-ups', { params: query });
  },
  followUpSummary(query: TalkFollowUpQuery = {}): Promise<TalkFollowUpSummary> {
    return http.get<TalkFollowUpSummary>('/talks/follow-ups/summary', { params: query });
  },
  followUpsByTalk(talkId: string): Promise<TalkFollowUpItem[]> {
    return http.get<TalkFollowUpItem[]>(`/talks/${talkId}/follow-ups`);
  },
  createFollowUp(talkId: string, payload: TalkFollowUpPayload): Promise<TalkFollowUpItem> {
    return http.post<TalkFollowUpItem>(`/talks/${talkId}/follow-ups`, payload);
  },
  updateFollowUp(
    talkId: string,
    followUpId: string,
    payload: TalkFollowUpPayload,
  ): Promise<TalkFollowUpItem> {
    return http.patch<TalkFollowUpItem>(`/talks/${talkId}/follow-ups/${followUpId}`, payload);
  },
  deleteFollowUp(talkId: string, followUpId: string): Promise<{ ok: true }> {
    return http.delete<{ ok: true }>(`/talks/${talkId}/follow-ups/${followUpId}`);
  },
};