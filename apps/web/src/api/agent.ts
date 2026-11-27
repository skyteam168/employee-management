/** Agent 接入管理接口（M5-00，rule.md §7.7：URL 只在本文件出现） */
import type { AgentScopeMode, McpToolDef } from '@em/shared';
import { http } from './http';

export type { McpToolDef };

export interface AgentClientRow {
  id: string;
  clientId: string;
  name: string;
  description?: string | null;
  ownerUserId: string;
  ownerName: string;
  status: number;
  /** 数据范围档位（M5-03）：INHERIT / DEPT / SELF */
  scopeMode: AgentScopeMode;
  /** DEPT 模式选中的部门 id */
  scopeDeptIds: string[];
  /** 部门名称（按语言取 nameZh / nameVi） */
  scopeDeptLabels: Array<{ id: string; nameZh: string; nameVi: string }>;
  lastUsedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  grantCount: number;
  logCount: number;
}

export interface AgentGrantView {
  id: string;
  agentClientId: string;
  toolName: string;
  mode: string;
  allowSensitive: boolean;
  requiresConfirmation: boolean;
  createdAt?: string;
  meta: McpToolDef | null;
}

export interface AgentCallLogRow {
  id: string;
  agentClientId: string;
  toolName: string;
  toolNameZh: string;
  requestSummary?: unknown;
  resultCount?: number | null;
  maskedFields?: string | null;
  /** M5-05：两步确认令牌 id（首调签发、二次消费、9107 失败都会记） */
  confirmTokenId?: string | null;
  latencyMs?: number | null;
  success: boolean;
  errorCode?: number | null;
  traceId?: string | null;
  createdAt: string;
}

/** 只在创建与重置密钥时出现一次 */
export interface AgentSecretResult {
  id: string;
  clientId: string;
  clientSecret: string;
}

export interface AgentClientPage {
  items: AgentClientRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AgentCallLogPage {
  clientId: string;
  items: AgentCallLogRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CreateAgentClientPayload {
  name: string;
  description?: string;
  ownerUserId?: string;
  toolNames?: string[];
  scopeMode?: AgentScopeMode;
  scopeDeptIds?: string[];
}

export interface UpdateAgentClientPayload {
  name?: string;
  description?: string;
  status?: number;
  scopeMode?: AgentScopeMode;
  scopeDeptIds?: string[];
}

export interface AgentGrantPayload {
  toolName: string;
  mode?: 'READ' | 'WRITE';
  allowSensitive?: boolean;
  requiresConfirmation?: boolean;
}

export const agentApi = {
  list(params: { keyword?: string; status?: number; page?: number; pageSize?: number }): Promise<AgentClientPage> {
    return http.get<AgentClientPage>('/agent-clients', { params });
  },

  tools(): Promise<McpToolDef[]> {
    return http.get<McpToolDef[]>('/agent-clients/tools');
  },

  create(payload: CreateAgentClientPayload): Promise<AgentSecretResult> {
    return http.post<AgentSecretResult>('/agent-clients', payload);
  },

  update(id: string, payload: UpdateAgentClientPayload): Promise<AgentClientRow> {
    return http.patch<AgentClientRow>(`/agent-clients/${id}`, payload);
  },

  rotateSecret(id: string): Promise<AgentSecretResult> {
    return http.post<AgentSecretResult>(`/agent-clients/${id}/secret`);
  },

  remove(id: string): Promise<{ deleted: true }> {
    return http.delete<{ deleted: true }>(`/agent-clients/${id}`);
  },

  grants(id: string): Promise<{ client: AgentClientRow; grants: AgentGrantView[] }> {
    return http.get<{ client: AgentClientRow; grants: AgentGrantView[] }>(`/agent-clients/${id}/grants`);
  },

  updateGrants(id: string, grants: AgentGrantPayload[]): Promise<AgentGrantView[]> {
    return http.put<AgentGrantView[]>(`/agent-clients/${id}/grants`, { grants });
  },

  logs(
    id: string,
    params: { toolName?: string; success?: boolean; page?: number; pageSize?: number },
  ): Promise<AgentCallLogPage> {
    return http.get<AgentCallLogPage>(`/agent-clients/${id}/logs`, { params });
  },
};

export default agentApi;