/** 谈话记录接口（rule.md §7.7：URL 只在本文件出现） */
import type {
  PageResult,
  TalkAttachmentItem,
  TalkDetail,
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
};