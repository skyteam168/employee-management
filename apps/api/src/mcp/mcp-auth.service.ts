import { Injectable, Logger } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { ERRORS } from '@em/shared';
import { BizException } from '../common/exceptions/biz.exception';
import { AgentClientRepository } from '../modules/agent-client/agent-client.repository';
import { McpTokenService } from './mcp-token.service';
import type { McpPrincipal } from './mcp.types';

const CLIENT_ID_PREFIX = 'agt_';
const SECRET_PREFIX = 'sk_';
/** 同一客户端 lastUsedAt 的写入节流，避免每次调用都产生一次 UPDATE */
const TOUCH_INTERVAL_MS = 60_000;
/** 客户端不存在时用于对比的假哈希，保证耗时与真实校验一致（防按响应时间枚举 clientId） */
const DUMMY_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

export interface BearerCredential {
  clientId: string;
  secret: string;
}

/**
 * Authorization 头的两种形态（M5-03）：
 * - `token`：client_credentials 签发的 JWT（推荐，15 分钟过期）
 * - `legacy`：`<clientId>.<secret>` 长期密钥（兼容存量集成，M6 安全自查后关闭）
 */
export type McpBearer =
  | { kind: 'token'; token: string }
  | { kind: 'legacy'; clientId: string; secret: string };

/** agent_client.scopeDeptIds（Json）→ string[]，脏数据不导致鉴权崩溃 */
function readScopeDeptIds(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/**
 * Agent 鉴权（M5-01）：复用 M5-00 的 agent_client（clientId + sk_ 密钥 + bcrypt 哈希）。
 * 不区分「不存在 / 密钥错 / 已停用」，一律 9101，与 JwtAuthGuard 的取法保持一致。
 */
@Injectable()
export class McpAuthService {
  private readonly logger = new Logger(McpAuthService.name);
  private readonly touchedAt = new Map<string, number>();

  constructor(
    private readonly repo: AgentClientRepository,
    private readonly tokens: McpTokenService,
  ) {}

  /**
   * 解析 Authorization 头：三段式 JWT → token；`agt_x.sk_y` → legacy。
   * 两者都不符返回 null（由调用方判 9101）。
   */
  parseAuthorization(header?: string | string[] | null): McpBearer | null {
    const raw = Array.isArray(header) ? header[0] : header;
    if (!raw) return null;
    const match = /^Bearer\s+(\S+)$/i.exec(raw.trim());
    if (!match) return null;
    const token = match[1];
    // JWT 恒为三段（header.payload.signature）
    if (token.split('.').length === 3) return { kind: 'token', token };
    // clientId 与 secret 都不含「.」，按第一个「.」切分
    const dot = token.indexOf('.');
    if (dot <= 0 || dot >= token.length - 1) return null;
    const clientId = token.slice(0, dot);
    const secret = token.slice(dot + 1);
    if (!clientId.startsWith(CLIENT_ID_PREFIX) || !secret.startsWith(SECRET_PREFIX)) return null;
    return { kind: 'legacy', clientId, secret };
  }

  /**
   * 校验凭据并返回身份。
   * @throws BizException 9101 AGENT_UNAUTHORIZED
   */
  async authenticate(clientId: string, secret: string): Promise<McpPrincipal> {
    if (!clientId || !secret) {
      throw new BizException(ERRORS.AGENT_UNAUTHORIZED, 'missing credential');
    }
    const client = await this.repo.findByClientId(clientId);
    const matched = await bcrypt.compare(secret, client?.clientSecretHash ?? DUMMY_HASH);
    if (!client || !matched || client.status !== 1) {
      const reason = !client ? 'client_not_found' : !matched ? 'secret_mismatch' : 'client_disabled';
      this.logger.warn(`MCP 鉴权失败 clientId=${clientId} reason=${reason} code=9101`);
      throw new BizException(ERRORS.AGENT_UNAUTHORIZED, reason);
    }

    const grants = await this.repo.findGrants(client.id);
    void this.touch(client.id);
    this.logger.debug(`MCP 鉴权通过 clientId=${clientId} grants=${grants.length}`);
    return {
      agentClientId: client.id,
      clientId: client.clientId,
      name: client.name,
      ownerUserId: client.ownerUserId,
      scopeMode: client.scopeMode,
      scopeDeptIds: readScopeDeptIds(client.scopeDeptIds),
      secretFingerprint: this.tokens.fingerprint(client.clientSecretHash),
      grants: new Map(grants.map((grant) => [grant.toolName, grant])),
    };
  }

  /**
   * M5-03：校验 client_credentials 令牌并返回身份。
   * 验签通过后还要查库比对：客户端仍启用、clientId 一致、密钥指纹未变（轮换后旧令牌立即失效）。
   * @throws BizException 9101 AGENT_UNAUTHORIZED
   */
  async authenticateToken(token: string): Promise<McpPrincipal> {
    const payload = await this.tokens.verify(token);
    const client = await this.repo.findAuthById(payload.sub);
    const currentFingerprint = client ? this.tokens.fingerprint(client.clientSecretHash) : null;
    if (!client || client.status !== 1 || client.clientId !== payload.cid || currentFingerprint !== payload.sfp) {
      const reason = !client
        ? 'client_not_found'
        : client.status !== 1
          ? 'client_disabled'
          : client.clientId !== payload.cid
            ? 'client_mismatch'
            : 'secret_rotated';
      this.logger.warn(`MCP 令牌不可用 clientId=${payload.cid} reason=${reason} code=9101`);
      throw new BizException(ERRORS.AGENT_UNAUTHORIZED, reason);
    }

    const grants = await this.repo.findGrants(client.id);
    void this.touch(client.id);
    this.logger.debug(`MCP 令牌鉴权通过 clientId=${client.clientId} grants=${grants.length}`);
    return {
      agentClientId: client.id,
      clientId: client.clientId,
      name: client.name,
      ownerUserId: client.ownerUserId,
      scopeMode: client.scopeMode,
      scopeDeptIds: readScopeDeptIds(client.scopeDeptIds),
      secretFingerprint: currentFingerprint,
      grants: new Map(grants.map((grant) => [grant.toolName, grant])),
    };
  }

  /** 更新 lastUsedAt（60s 节流；失败只记日志，不影响调用） */
  private async touch(agentClientId: string): Promise<void> {
    const now = Date.now();
    const last = this.touchedAt.get(agentClientId) ?? 0;
    if (now - last < TOUCH_INTERVAL_MS) return;
    this.touchedAt.set(agentClientId, now);
    try {
      await this.repo.touchLastUsed(agentClientId);
    } catch (error) {
      this.logger.error(`更新 lastUsedAt 失败 agentClientId=${agentClientId}: ${(error as Error).message}`);
    }
  }
}