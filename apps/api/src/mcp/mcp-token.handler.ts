import { randomUUID } from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import type { Logger } from '@nestjs/common';
import { ERRORS } from '@em/shared';
import { BizException } from '../common/exceptions/biz.exception';
import type { AuditService } from '../core/audit/audit.service';
import type { McpGateway } from './mcp-gateway';
import type { McpTokenService } from './mcp-token.service';

/** 表单体积上限，避免被灌大包 */
const MAX_BODY_BYTES = 8 * 1024;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-trace-id',
  'Access-Control-Expose-Headers': 'x-trace-id',
  'Access-Control-Max-Age': '86400',
};

interface TokenRequest extends IncomingMessage {
  body?: unknown;
  ip?: string;
}

function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function pickLocale(acceptLanguage?: string): 'zh' | 'vi' | 'en' {
  const first = (acceptLanguage ?? '').split(',')[0]?.trim().toLowerCase() ?? '';
  if (first.startsWith('vi')) return 'vi';
  if (first.startsWith('en')) return 'en';
  return 'zh';
}

function localized(
  def: { messageZh: string; messageVi: string; messageEn: string },
  locale: 'zh' | 'vi' | 'en',
): string {
  if (locale === 'vi') return def.messageVi;
  if (locale === 'en') return def.messageEn;
  return def.messageZh;
}

function clientIp(req: TokenRequest): string | null {
  const forwarded = headerValue(req.headers['x-forwarded-for']);
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.ip ?? req.socket?.remoteAddress ?? null;
}

/** 取表单参数：优先用上游已解析的 body，其次按 OAuth2 标准解析 application/x-www-form-urlencoded */
async function readParams(req: TokenRequest): Promise<URLSearchParams> {
  const parsed = req.body;
  if (parsed && typeof parsed === 'object') {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string') params.set(key, value);
      else if (Array.isArray(value) && typeof value[0] === 'string') params.set(key, value[0]);
    }
    if (params.size > 0) return params;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    size += buf.length;
    if (size > MAX_BODY_BYTES) break;
    chunks.push(buf);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

/** 从 Authorization: Basic base64(clientId:secret) 取凭据（OAuth2 §2.3.1 推荐写法） */
function readBasic(header?: string | string[]): { clientId: string; secret: string } | null {
  const raw = headerValue(header);
  if (!raw) return null;
  const match = /^Basic\s+(\S+)$/i.exec(raw.trim());
  if (!match) return null;
  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const sep = decoded.indexOf(':');
  if (sep <= 0) return null;
  return { clientId: decoded.slice(0, sep), secret: decoded.slice(sep + 1) };
}

function sendJson(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    ...CORS_HEADERS,
    ...extra,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Pragma': 'no-cache',
    'Content-Length': Buffer.byteLength(payload).toString(),
  });
  res.end(payload);
}

/**
 * M5-03：client_credentials 令牌端点 `POST /mcp/oauth/token`。
 *
 * 与 /mcp 一样直接挂在 express 实例上（不进 Nest 路由链），返回标准 OAuth2 字段：
 * `{ access_token, token_type, expires_in, scope, client_id }`。
 * grant_type 只支持 `client_credentials`；凭据取表单 client_id/client_secret 或 Basic 头。
 */
export function createMcpTokenHandler(
  gateway: McpGateway,
  tokens: McpTokenService,
  audit: AuditService,
  logger: Logger,
) {
  return async function mcpTokenHandler(req: TokenRequest, res: ServerResponse): Promise<void> {
    for (const [key, value] of Object.entries(CORS_HEADERS)) res.setHeader(key, value);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS_HEADERS);
      res.end();
      return;
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'invalid_request', error_description: 'Method Not Allowed' }, { Allow: 'POST, OPTIONS' });
      return;
    }

    const traceId = headerValue(req.headers['x-trace-id']) ?? randomUUID();
    const locale = pickLocale(headerValue(req.headers['accept-language']));
    res.setHeader('x-trace-id', traceId);
    const ip = clientIp(req);

    const params = await readParams(req);
    const grantType = params.get('grant_type') ?? 'client_credentials';
    const basic = readBasic(req.headers.authorization);
    const clientId = params.get('client_id') ?? basic?.clientId ?? '';
    const secret = params.get('client_secret') ?? basic?.secret ?? '';

    if (grantType !== 'client_credentials') {
      sendJson(res, 400, {
        error: 'unsupported_grant_type',
        error_description: 'only client_credentials is supported',
        code: ERRORS.SYS_VALIDATION_FAILED.code,
      });
      return;
    }
    // 缺参属于参数校验（A3：9001），错误凭据才走 9101（A2，且不泄露具体原因）
    if (!clientId || !secret) {
      sendJson(res, 400, {
        error: 'invalid_request',
        error_description: 'client_id and client_secret are required',
        code: ERRORS.SYS_VALIDATION_FAILED.code,
      });
      logger.warn(`MCP 令牌签发失败 trace=${traceId}: 缺少 client_id/client_secret code=9001`);
      return;
    }

    try {
      const principal = await gateway.authenticate(clientId, secret);
      const token = await tokens.issue(principal);
      void audit.write({
        module: 'agent',
        action: 'agent.token.issue',
        targetType: 'agent_client',
        targetId: principal.agentClientId,
        userId: principal.ownerUserId,
        username: principal.clientId,
        traceId,
        ip,
        userAgent: headerValue(req.headers['user-agent']) ?? null,
        success: true,
        payload: { ttl: token.expires_in, scope: token.scope },
      });
      sendJson(res, 200, token);
    } catch (error) {
      if (error instanceof BizException) {
        sendJson(
          res,
          error.def.httpStatus,
          {
            error: 'invalid_client',
            error_description: localized(error.def, locale),
            code: error.def.code,
          },
          { 'WWW-Authenticate': 'Basic realm="mcp"' },
        );
        return;
      }
      logger.error(`MCP 令牌签发异常 trace=${traceId}: ${(error as Error).message}`);
      sendJson(res, 500, { error: 'server_error', code: ERRORS.SYS_INTERNAL.code });
    }
  };
}

export type McpTokenHandler = ReturnType<typeof createMcpTokenHandler>;