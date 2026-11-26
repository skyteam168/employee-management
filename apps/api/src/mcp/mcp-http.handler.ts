import { randomUUID } from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import type { Logger } from '@nestjs/common';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { BizException } from '../common/exceptions/biz.exception';
import { ERRORS } from '@em/shared';
import type { McpGateway } from './mcp-gateway';
import type { McpRateLimitService } from './mcp-rate-limit.service';
import type { McpPrincipal } from './mcp.types';

/** express 已解析好的请求（含 body 与 ip），只依赖 Node 类型，避免与平台的 express 版本耦合 */
interface McpHttpRequest extends IncomingMessage {
  body?: unknown;
  ip?: string;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version, x-trace-id',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, x-trace-id',
  'Access-Control-Max-Age': '86400',
};

function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

/** Accept-Language 首段 → zh / vi / en（工具文案语言） */
function pickLocale(acceptLanguage?: string): string {
  const first = (acceptLanguage ?? '').split(',')[0]?.trim().toLowerCase() ?? '';
  if (first.startsWith('vi')) return 'vi';
  if (first.startsWith('en')) return 'en';
  return 'zh';
}

function clientIp(req: McpHttpRequest): string | null {
  const forwarded = headerValue(req.headers['x-forwarded-for']);
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

function sendJsonRpcError(
  res: ServerResponse,
  httpStatus: number,
  rpcCode: number,
  message: string,
  extraHeaders: Record<string, string> = {},
  data?: Record<string, unknown>,
): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: null,
    error: { code: rpcCode, message, ...(data ? { data } : {}) },
  });
  res.writeHead(httpStatus, {
    ...CORS_HEADERS,
    ...extraHeaders,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body).toString(),
  });
  res.end(body);
}

/**
 * Streamable HTTP 入口（M5-01）。
 * 直接挂在 express 实例上、不进 Nest 路由链：MCP 是 JSON-RPC 协议，
 * 走 Controller 会被 ValidationPipe / TransformInterceptor（{code,data,message} 包装）/ 异常过滤器破坏报文。
 * 采用 stateless 模式（sessionIdGenerator: undefined）：每个 POST 独立建 Server + Transport，响应结束即销毁。
 */
export function createMcpHttpHandler(
  gateway: McpGateway,
  rateLimit: McpRateLimitService,
  logger: Logger,
) {
  return async function mcpHttpHandler(req: McpHttpRequest, res: ServerResponse): Promise<void> {
    for (const [key, value] of Object.entries(CORS_HEADERS)) res.setHeader(key, value);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS);
      res.end();
      return;
    }

    if (req.method !== 'POST') {
      sendJsonRpcError(res, 405, -32000, 'Method Not Allowed: stateless MCP endpoint only supports POST', {
        Allow: 'POST, OPTIONS',
      });
      return;
    }

    const traceId = headerValue(req.headers['x-trace-id']) ?? randomUUID();
    res.setHeader('x-trace-id', traceId);

    const credential = gateway.parseAuthorization(headerValue(req.headers.authorization));
    if (!credential) {
      sendJsonRpcError(
        res,
        401,
        -32001,
        'Agent unauthorized: Authorization must be "Bearer <access_token>" (or legacy "Bearer <clientId>.<secret>")',
        { 'WWW-Authenticate': 'Bearer realm="mcp"' },
        { errorCode: ERRORS.AGENT_UNAUTHORIZED.code },
      );
      logger.warn(`MCP 鉴权失败 trace=${traceId}: 凭据格式不符 code=9101`);
      return;
    }

    let principal: McpPrincipal;
    try {
      principal =
        credential.kind === 'token'
          ? await gateway.authenticateToken(credential.token)
          : await gateway.authenticate(credential.clientId, credential.secret);
    } catch (error) {
      if (error instanceof BizException) {
        sendJsonRpcError(res, error.def.httpStatus, -32001, 'Agent unauthorized', {
          'WWW-Authenticate': 'Bearer realm="mcp"',
        }, { errorCode: error.def.code });
        return;
      }
      logger.error(`MCP 鉴权异常 trace=${traceId}: ${(error as Error).message}`);
      sendJsonRpcError(res, 500, -32603, 'Internal error');
      return;
    }

    // M5-03：单 Agent 限流（60 次/分钟，rule.md §10.3），超限 9106 + Retry-After
    const quota = rateLimit.consume(principal.agentClientId);
    if (!quota.ok) {
      sendJsonRpcError(
        res,
        ERRORS.AGENT_RATE_LIMITED.httpStatus,
        -32002,
        'Agent rate limit exceeded',
        { 'Retry-After': String(quota.retryAfterSeconds) },
        { errorCode: ERRORS.AGENT_RATE_LIMITED.code },
      );
      return;
    }
    if (credential.kind === 'legacy' && gateway.legacyBearerEnabled) {
      logger.debug(`MCP 使用长期密钥鉴权（兼容通道）clientId=${principal.clientId} trace=${traceId}`);
    }

    const server = gateway.createServer(principal, {
      traceId,
      ip: clientIp(req),
      transport: 'http',
      locale: pickLocale(headerValue(req.headers['accept-language'])),
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      // 无状态请求/响应直接用 JSON，避免为一次性交互挂 SSE 长连接
      enableJsonResponse: true,
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      logger.error(`MCP 请求处理失败 trace=${traceId}: ${(error as Error).message}`);
      if (!res.headersSent) {
        sendJsonRpcError(res, 500, -32603, 'Internal error', {}, { errorCode: ERRORS.SYS_INTERNAL.code });
      } else {
        res.end();
      }
    } finally {
      try {
        await server.close();
      } catch (error) {
        logger.debug(`关闭 MCP Server 失败 trace=${traceId}: ${(error as Error).message}`);
      }
    }
  };
}/** express 挂载用的 handler 类型（main.ts 里据此窄化，避免依赖平台 express 的类型定义） */
export type McpHttpHandler = ReturnType<typeof createMcpHttpHandler>;