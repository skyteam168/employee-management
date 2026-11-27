import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { ERRORS, mcpToolDesc, mcpToolName } from '@em/shared';
import { BizException } from '../common/exceptions/biz.exception';
import { McpAuthService, type McpBearer } from './mcp-auth.service';
import { McpCallLogService } from './mcp-call-log.service';
import { McpFieldPolicyService } from './mcp-field-policy.service';
import { McpToolRegistry } from './mcp-tool.registry';
import type { McpCallContext, McpPrincipal, McpToolOutcome, McpTransportKind } from './mcp.types';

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
   * `MCP_LEGACY_BEARER=false` 时不再接受长期密钥（计划在 M6 安全自查时关闭）。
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
    return (this.config.get<string>('MCP_LEGACY_BEARER') ?? 'true').toLowerCase() !== 'false';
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
      return this.toCallToolResult(outcome);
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

  /** tools/call 判定顺序：未实现(9104) → 未授权(9102) → 需确认(9103) → 敏感未授权(9102) → 执行 */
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
      });
      return outcome;
    };

    if (!handler) {
      return finish(this.failure(ERRORS.AGENT_TOOL_NOT_IMPLEMENTED, `tool not registered: ${params.name}`));
    }

    const grant = principal.grants.get(handler.name);
    if (!grant) {
      return finish(this.failure(ERRORS.AGENT_TOOL_FORBIDDEN, `tool not granted: ${handler.name}`));
    }
    if (handler.def.mode === 'WRITE' && (handler.def.requiresConfirmation || grant.requiresConfirmation)) {
      // 两步确认流程属 M5-05，骨架阶段直接拒绝，避免「看起来能写」
      return finish(this.failure(ERRORS.AGENT_CONFIRM_REQUIRED, `confirm_token flow not implemented (M5-05): ${handler.name}`));
    }
    if (handler.def.sensitive && !grant.allowSensitive) {
      return finish(this.failure(ERRORS.AGENT_TOOL_FORBIDDEN, `sensitive fields not granted: ${handler.name}`));
    }

    const callCtx: McpCallContext = {
      principal,
      traceId: ctx.traceId,
      ip: ctx.ip,
      transport: ctx.transport,
      locale: ctx.locale,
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

  private failure(
    def: { code: number; messageZh: string; messageVi: string; messageEn: string },
    detail: string,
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
      },
    };
  }

  /** 工具级错误走 isError，而不是 JSON-RPC error：Agent 侧才能读到结构化错误码 */
  private toCallToolResult(outcome: McpToolOutcome) {
    const result: {
      content: Array<{ type: 'text'; text: string }>;
      structuredContent?: Record<string, unknown>;
      isError?: boolean;
    } = {
      content: [{ type: 'text', text: JSON.stringify(outcome.payload) }],
    };
    if (outcome.ok && outcome.payload && typeof outcome.payload === 'object' && !Array.isArray(outcome.payload)) {
      result.structuredContent = outcome.payload as Record<string, unknown>;
    }
    if (!outcome.ok) result.isError = true;
    return result;
  }
}