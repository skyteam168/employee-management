import type { AgentToolGrant } from '@prisma/client';
import type { AgentScopeMode, McpToolDef } from '@em/shared';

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
  /** 数据范围档位（M5-03）：INHERIT 继承 owner / DEPT 指定部门子树 / SELF 仅本人 */
  scopeMode: AgentScopeMode;
  /** DEPT 模式订阅的部门根节点 id（其余模式为空数组） */
  scopeDeptIds: string[];
  /** 密钥哈希指纹：令牌签发时写入 sfp，用于判断密钥是否已轮换（不可逆） */
  secretFingerprint: string;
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
  /** 本次调用的数据范围档位（M5-04 落库用） */
  scopeMode?: AgentScopeMode;
}

export interface McpToolResult {
  payload: unknown;
  /** 命中条数，写进 mcp_call_log.resultCount */
  resultCount?: number;
  /** 本次实际被施码的字段（可选；不填时由网关扫描返回体得出） */
  maskedFields?: string[];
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
  /** M5-04：本次调用实际的脱敏字段，写进 mcp_call_log.maskedFields */
  maskedFields?: string[];
}