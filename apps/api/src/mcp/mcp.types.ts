import type { AgentToolGrant } from '@prisma/client';
import type { AgentScopeMode, McpToolDef } from '@em/shared';
import type { RequestAuth } from '../core/context/auth-context';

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
  /**
   * M6-21（⑥ 权限降级）：调用方未获得敏感字段授权，但工具声明了 degradeOnSensitiveDenied，
   * 网关不拒绝而是置为 true 继续执行；工具据此只返回基础档案 + maskedFields。
   */
  sensitiveDegraded?: boolean;
  /** M5-05：网关已解析好的主体身份，handler 直接用，避免重复 resolve */
  auth?: RequestAuth;
  /** M5-05：本次调用消费的确认令牌 id（无令牌时为空） */
  confirmTokenId?: string;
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
  /** M5-05：主体必须具备的功能权限码（网关在发令牌 / 执行前判定，缺失 1005） */
  requiredPermissions?: string[];
  call(ctx: McpCallContext, args: Record<string, unknown>): Promise<McpToolResult>;
  /**
   * M5-05：写工具在签发确认令牌前，用**已校验入参**生成人读摘要。
   * 返回 null 表示该工具不需要摘要（只读工具不实现）。
   */
  describe?(args: Record<string, unknown>, auth: RequestAuth): Promise<McpConfirmSummary | null>;
}

/** 写操作确认摘要（M5-05，口径⑤：目标对象带姓名/工号/部门，正文只给字数） */
export interface McpConfirmSummary {
  /** 一行主题，如「新建谈话记录：张三（EMP0001）」 */
  title: string;
  /** 逐项关键信息，Agent 原样展示给人看 */
  items: Array<{ label: string; value: string }>;
  /** 风险提示（可选） */
  warning?: string;
}

/** 网关到传输层的统一返回（HTTP 与 stdio 共用同一份判定结果） */
export interface McpToolOutcome {
  ok: boolean;
  payload: unknown;
  errorCode?: number;
  resultCount?: number;
  /** M5-04：本次调用实际的脱敏字段，写进 mcp_call_log.maskedFields */
  maskedFields?: string[];
  /** M5-05：本次调用关联的确认令牌 id（首调签发 / 二次消费都记） */
  confirmTokenId?: string;
}