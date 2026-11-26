import type { AgentToolGrant } from '@prisma/client';
import type { McpToolDef } from '@em/shared';

/**
 * MCP 侧的身份（M5-01）。
 * 与员工 JWT 身份（AuthPrincipal）刻意隔离：MCP 只有「工具授权」，
 * 没有权限码、没有数据范围（数据范围收窄属 M5-03）。
 */
export interface McpPrincipal {
  /** agent_client.id（uuid，写日志用） */
  agentClientId: string;
  /** 对外可见的客户端编号，如 agt_demo_hr */
  clientId: string;
  /** 客户端名称，供日志与 ping 返回 */
  name: string;
  /** 主体账号：M5-03 之后的数据范围以此为上限（rule.md §10.3） */
  ownerUserId: string;
  /** toolName → 授权项 */
  grants: Map<string, AgentToolGrant>;
}

export type McpTransportKind = 'http' | 'stdio';

export interface McpCallContext {
  principal: McpPrincipal;
  traceId: string;
  ip: string | null;
  transport: McpTransportKind;
  /** 响应文案语言（取自请求头 Accept-Language），如 zh-CN / vi / en */
  locale: string;
}

export interface McpToolResult {
  payload: unknown;
  /** 命中条数，写进 mcp_call_log.resultCount */
  resultCount?: number;
}

/**
 * 工具处理器（M5-01 只有 system.ping；M5-02 起每个业务工具在此追加一项）。
 * inputSchema 用 JSON Schema 描述，直接作为 tools/list 的 inputSchema 返回。
 */
export interface McpToolHandler {
  name: string;
  def: McpToolDef;
  inputSchema: Record<string, unknown>;
  call(ctx: McpCallContext, args: Record<string, unknown>): Promise<McpToolResult>;
}

/** 网关到传输层的统一返回（HTTP 与 stdio 共用同一份判定结果） */
export interface McpToolOutcome {
  ok: boolean;
  payload: unknown;
  errorCode?: number;
  resultCount?: number;
}