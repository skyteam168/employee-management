import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { ERRORS, hasPermission, mcpToolDesc, mcpToolName } from '@em/shared';
import { BizException } from '../common/exceptions/biz.exception';
import type { RequestAuth } from '../core/context/auth-context';
import { McpAuthService, type McpBearer } from './mcp-auth.service';
import { McpCallLogService } from './mcp-call-log.service';
import { McpConfirmTokenService } from './mcp-confirm-token.service';
import { McpFieldPolicyService } from './mcp-field-policy.service';
import { McpRequestAuthService } from './mcp-request-auth.service';
import { McpToolRegistry } from './mcp-tool.registry';
import type { McpCallContext, McpConfirmSummary, McpPrincipal, McpToolHandler, McpToolOutcome, McpTransportKind } from './mcp.types';

export interface McpServerContext {
  traceId: string;
  ip: string | null;
  transport: McpTransportKind;
  locale: string;
}

interface CallToolParams {
  name: string;
  arguments?: Record<string, unknown>;
}

/**
 * MCP 网关（M5-01）：HTTP 与 stdio 两种传输共用的唯一实现。
 * 使用 SDK 底层 Server 而非 McpServer 封装，是为了自定义 tools/list 的过滤口径
 * （只返回「已授权 ∩ 已实现」），避免封装层自动暴露全部已注册工具。
 */
@Injectable()
export class McpGateway {
  private readonly logger = new Logger(McpGateway.name);

  constructor(
    private readonly config: ConfigService,
    private readonly auth: McpAuthService,
    private readonly registry: McpToolRegistry,
    private readonly callLog: McpCallLogService,
    private readonly fieldPolicy: McpFieldPolicyService,
    private readonly requestAuth: McpRequestAuthService,
    private readonly confirmToken: McpConfirmTokenService,
  ) {}

  get serverName(): string {
    return this.config.get<string>('MCP_SERVER_NAME') ?? 'employee-manager-mcp';
  }

  authenticate(clientId: string, secret: string): Promise<McpPrincipal> {
    return this.auth.authenticate(clientId, secret);
  }

  /** M5-03：校验 client_credentials 令牌 */
  authenticateToken(token: string): Promise<McpPrincipal> {
    return this.auth.authenticateToken(token);
  }

  /**
   * 解析 `Authorization: Bearer <token|clientId.secret>`（HTTP 入口用）。
   * `MCP_LEGACY_BEARER` 默认 false（M6-13 关闭长期密钥通道）；
   * 仅开发联调需要时在 .env 显式置 true。
   */
  parseAuthorization(header?: string | string[] | null): McpBearer | null {
    const parsed = this.auth.parseAuthorization(header);
    if (!parsed) return null;
    if (parsed.kind === 'legacy' && !this.legacyBearerEnabled) {
      this.logger.warn(`长期密钥 Bearer 通道已关闭，拒绝 clientId=${parsed.clientId}`);
      return null;
    }
    return parsed;
  }

  get legacyBearerEnabled(): boolean {
    // 安全默认：未配置即为关闭，只接受 client_credentials 令牌
    return (this.config.get<string>('MCP_LEGACY_BEARER') ?? 'false').toLowerCase() === 'true';
  }

  /** 每个连接（HTTP 每个请求、stdio 一次）建一个 Server 实例 */
  createServer(principal: McpPrincipal, ctx: McpServerContext): Server {
    const server = new Server(
      { name: this.serverName, version: '1.0.0' },
      { capabilities: { tools: {} } },
    );

    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: this.listTools(principal, ctx.locale),
    }));

    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const params = request.params as CallToolParams;
      const outcome = await this.callTool(principal, ctx, {
        name: params?.name ?? '',
        arguments: (params?.arguments ?? {}) as Record<string, unknown>,
      });
      return this.toCallToolResult(outcome, ctx.traceId);
    });

    return server;
  }

  /** tools/list：已授权 ∩ 已实现 */
  private listTools(principal: McpPrincipal, locale: string): Tool[] {
    return this.registry
      .list()
      .filter((handler) => principal.grants.has(handler.name))
      .map((handler) => ({
        name: handler.name,
        title: mcpToolName(handler.def, locale),
        description: mcpToolDesc(handler.def, locale),
        inputSchema: handler.inputSchema as Tool['inputSchema'],
        annotations: {
          readOnlyHint: handler.def.mode === 'READ',
          destructiveHint: false,
          openWorldHint: false,
        },
      }));
  }

  /**
   * tools/call 判定顺序（M5-05）：
   * ① 9104 未实现 → ② 9102 未授权 → ③ 9101 主体账号不可用 → ④ 1005 主体无功能权限码
   * → ⑤ WRITE 两步确认（无 token 发 9103；有 token 校验失败 9107）→ ⑥ 9102 敏感未授权 → ⑦ 执行
   */
  private async callTool(
    principal: McpPrincipal,
    ctx: McpServerContext,
    params: CallToolParams,
  ): Promise<McpToolOutcome> {
    const started = Date.now();
    const handler = this.registry.get(params.name);
    const argv = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    // M5-04：入参摘要（已脱敏），失败调用也记，便于排查 Agent 到底想干什么
    const requestSummary = this.fieldPolicy.summarizeArgs(argv);
    let confirmTokenId: string | undefined;

    const finish = async (outcome: McpToolOutcome): Promise<McpToolOutcome> => {
      await this.callLog.record({
        agentClientId: principal.agentClientId,
        toolName: params.name || '(unknown)',
        success: outcome.ok,
        errorCode: outcome.errorCode ?? null,
        latencyMs: Date.now() - started,
        traceId: ctx.traceId,
        resultCount: outcome.resultCount ?? null,
        requestSummary,
        maskedFields: outcome.maskedFields ?? null,
        confirmTokenId: confirmTokenId ?? outcome.confirmTokenId ?? null,
      });
      return outcome;
    };

    if (!handler) {
      return finish(this.failure(ERRORS.AGENT_TOOL_NOT_IMPLEMENTED, `tool not registered: ${params.name}`));
    }

    const grant = principal.grants.get(handler.name);
    if (!grant) {
      return finish(
        this.failure(ERRORS.AGENT_TOOL_FORBIDDEN, `tool not granted: ${handler.name}`, {
          missingScopes: [`tool:${handler.name}`],
          applyUrl: AGENT_GRANT_URL,
          fallback: this.fallbackTools(handler, principal),
        }),
      );
    }

    // ③ 主体身份：停用 / 删除一律 9101（M5-05 把这一步从 handler 内部提前到网关）
    const baseCtx: McpCallContext = {
      principal,
      traceId: ctx.traceId,
      ip: ctx.ip,
      transport: ctx.transport,
      locale: ctx.locale,
    };
    let auth;
    try {
      auth = await this.requestAuth.resolve(baseCtx);
    } catch (error) {
      if (error instanceof BizException) {
        return await finish(this.failure(error.def, error.detail ?? 'owner user unavailable'));
      }
      throw error;
    }

    // ④ 功能权限码：没有权限就不发令牌，避免「人确认完了才被 Service 打回」
    const missing = (handler.requiredPermissions ?? []).filter((code) => !hasPermission(auth.permissions, code));
    if (missing.length > 0) {
      return await finish(
        this.failure(ERRORS.AUTH_FORBIDDEN, `missing permission: ${missing.join(',')} (${handler.name})`, {
          missingPermissions: missing,
          applyUrl: ROLE_PERMISSION_URL,
        }),
      );
    }

    // ⑤ 写操作两步确认（口径③：WRITE 强制确认）
    const needConfirm =
      handler.def.mode === 'WRITE' && (handler.def.requiresConfirmation || grant.requiresConfirmation);
    if (needConfirm) {
      const presented = typeof argv.confirm_token === 'string' ? argv.confirm_token.trim() : '';
      if (!presented) {
        const issued = await this.issueConfirm(handler, argv, auth, baseCtx, principal);
        if ('error' in issued) return await finish(issued.error);
        requestSummary.confirmTokenId = issued.outcome.confirmTokenId;
        return await finish(issued.outcome);
      }
      const verified = await this.confirmToken.verifyAndConsume({
        agentClientId: principal.agentClientId,
        toolName: handler.name,
        confirmToken: presented,
        args: argv,
        traceId: ctx.traceId,
      });
      if (!verified.ok) {
        requestSummary.confirmFailReason = verified.reason;
        if (verified.confirmTokenId) {
          confirmTokenId = verified.confirmTokenId;
          requestSummary.confirmTokenId = verified.confirmTokenId;
        }
        return await finish(
          this.failure(ERRORS.AGENT_CONFIRM_TOKEN_INVALID, `confirm token rejected: ${verified.reason}`),
        );
      }
      confirmTokenId = verified.confirmTokenId;
      requestSummary.confirmTokenId = verified.confirmTokenId;
      requestSummary.confirmResult = 'consumed';
    }

    // M6-21（⑥）：声明了 degradeOnSensitiveDenied 的工具不整条拒绝，改为降级返回
    let sensitiveDegraded = false;
    if (handler.def.sensitive && !grant.allowSensitive) {
      if (!handler.def.degradeOnSensitiveDenied) {
        return await finish(
          this.failure(ERRORS.AGENT_TOOL_FORBIDDEN, `sensitive fields not granted: ${handler.name}`, {
            missingScopes: [`${handler.name}.sensitive`],
            applyUrl: AGENT_GRANT_URL,
            fallback: this.fallbackTools(handler, principal, true),
          }),
        );
      }
      sensitiveDegraded = true;
    }

    const callCtx: McpCallContext = {
      ...baseCtx,
      auth,
      confirmTokenId,
      ...(sensitiveDegraded ? { sensitiveDegraded: true } : {}),
    };

    try {
      const result = await handler.call(callCtx, argv);
      // M5-04：对返回体做幂等兜底掩码（Service 已掩码时结果不变），并收集本次脱敏字段
      const scrubbed = this.fieldPolicy.scrub(result.payload);
      return await finish({
        ok: true,
        payload: scrubbed.payload,
        resultCount: result.resultCount,
        maskedFields: result.maskedFields?.length ? result.maskedFields : scrubbed.maskedFields,
      });
    } catch (error) {
      if (error instanceof BizException) {
        return await finish(this.failure(error.def, error.detail ?? handler.name));
      }
      this.logger.error(`工具执行失败 tool=${handler.name} trace=${ctx.traceId}: ${(error as Error).message}`);
      return await finish(this.failure(ERRORS.SYS_INTERNAL, (error as Error).message));
    }
  }

  /** 首调：生成人读摘要 + 下发确认令牌（9103），不执行业务写 */
  private async issueConfirm(
    handler: McpToolHandler,
    argv: Record<string, unknown>,
    auth: RequestAuth,
    ctx: McpCallContext,
    principal: McpPrincipal,
  ): Promise<{ outcome: McpToolOutcome } | { error: McpToolOutcome }> {
    let summary: McpConfirmSummary | null = null;
    try {
      summary = handler.describe ? await handler.describe(argv, auth) : null;
    } catch (error) {
      if (error instanceof BizException) {
        return { error: this.failure(error.def, error.detail ?? handler.name) };
      }
      throw error;
    }
    const humanSummary: McpConfirmSummary = summary ?? {
      title: `${handler.def.nameZh}（${handler.name}）`,
      items: Object.entries(this.fieldPolicy.summarizeArgs(argv)).map(([label, value]) => ({
        label,
        value: String(value),
      })),
    };

    const issued = await this.confirmToken.issue({
      agentClientId: principal.agentClientId,
      toolName: handler.name,
      args: argv,
      humanSummary,
      locale: ctx.locale,
      traceId: ctx.traceId,
    });

    const base = this.failure(ERRORS.AGENT_CONFIRM_REQUIRED, `confirm required: ${handler.name}`);
    const payload = {
      ...(base.payload as Record<string, unknown>),
      confirmToken: issued.confirmToken,
      confirmTokenId: issued.confirmTokenId,
      expiresAt: issued.expiresAt.toISOString(),
      expiresInSeconds: Math.max(0, Math.round((issued.expiresAt.getTime() - Date.now()) / 1000)),
      reused: issued.reused,
      humanSummary,
      nextStep: confirmHint(ctx.locale),
    };
    return { outcome: { ...base, payload, confirmTokenId: issued.confirmTokenId } };
  }

  private failure(
    def: { code: number; messageZh: string; messageVi: string; messageEn: string },
    detail: string,
    extra?: Record<string, unknown>,
  ): McpToolOutcome {
    return {
      ok: false,
      errorCode: def.code,
      payload: {
        ok: false,
        code: def.code,
        message: def.messageZh,
        messageZh: def.messageZh,
        messageVi: def.messageVi,
        messageEn: def.messageEn,
        detail,
        ...(extra ?? {}),
      },
    };
  }

  /**
   * M6-20 P0-3：9102 时给出「同一分组里已经能用的工具」。
   * Agent 可以立刻降级取数（如档案详情被拒 → 先用 employee.search），而不是把问题抛回给人。
   */
  private fallbackTools(
    handler: McpToolHandler,
    principal: McpPrincipal,
    nonSensitiveOnly = false,
  ): string[] {
    const candidates: string[] = [];
    for (const item of this.registry.list()) {
      if (item.name === handler.name) continue;
      if (item.def.group !== handler.def.group) continue;
      if (item.def.mode !== 'READ') continue;
      const granted = principal.grants.get(item.name);
      if (!granted) continue;
      if (nonSensitiveOnly && item.def.sensitive) continue;
      if (item.def.sensitive && !granted.allowSensitive) continue;
      candidates.push(item.name);
    }
    return candidates.slice(0, 3);
  }

  /**
   * 工具级错误走 isError，而不是 JSON-RPC error：Agent 侧才能读到结构化错误码。
   *
   * M6-22（⑬ traceId）：每个响应都回传本次调用的 traceId，与 `mcp_call_log.traceId` 同值——
   * Agent 报「某次结果不对」时，服务端能直接定位到那条日志。
   * - payload 为普通对象：与 payload 顶层平铺合并（原有字段一个不动）；
   * - payload 为数组 / 标量 / 空：包成 `{ data, traceId }`；
   * - 错误响应也带，排查失败调用同样用得上。
   */
  private toCallToolResult(outcome: McpToolOutcome, traceId: string) {
    const payload = withTraceId(outcome.payload, traceId);
    const result: {
      content: Array<{ type: 'text'; text: string }>;
      structuredContent?: Record<string, unknown>;
      isError?: boolean;
    } = {
      content: [{ type: 'text', text: JSON.stringify(payload) }],
    };
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      result.structuredContent = payload as Record<string, unknown>;
    }
    if (!outcome.ok) result.isError = true;
    return result;
  }
}

/** M6-22（⑬）：把 traceId 贴到响应上，对象平铺、其余包一层 */
function withTraceId(payload: unknown, traceId: string): unknown {
  if (!traceId) return payload;
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    return { ...(payload as Record<string, unknown>), traceId };
  }
  return { data: payload ?? null, traceId };
}
/** M6-20 P0-3：错误体里的「去哪里申请」，与前端路由保持一致 */
const AGENT_GRANT_URL = '/system/agents';
const ROLE_PERMISSION_URL = '/system/roles';

/**
 * M5-05：9103 响应里的「下一步该怎么做」（口径①：人工确认在 Agent 宿主完成）。
 * 文案随请求语言走，避免 Agent 把人话翻错。
 */
function confirmHint(locale: string): string {
  const lang = (locale || '').toLowerCase();
  if (lang.startsWith('vi')) {
    return 'Hãy trình bày humanSummary cho người vận hành. Sau khi được đồng ý, gọi lại công cụ này với cùng tham số kèm confirm_token.';
  }
  if (lang.startsWith('en')) {
    return 'Show humanSummary to the operator. After approval, call this tool again with the same arguments plus confirm_token.';
  }
  return '请把 humanSummary 展示给操作人；确认后带同样的入参与 confirm_token 再次调用本工具。';
}