import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash } from 'crypto';
import { ERRORS, type AgentTokenResponse } from '@em/shared';
import { BizException } from '../common/exceptions/biz.exception';
import type { McpPrincipal } from './mcp.types';

/** 令牌类型标识：与员工 JWT 靠 typ 双向隔离（两者默认共用 JWT_SECRET） */
export const AGENT_TOKEN_TYPE = 'agent';
/** 令牌作用域（MCP 工具调用），与 OAuth2 的 scope 字段对齐 */
export const AGENT_TOKEN_SCOPE = 'mcp:tools';
/** 缺省有效期 15 分钟（MCP_TOKEN_TTL_SECONDS 可覆盖，上限 1 小时） */
const DEFAULT_TTL_SECONDS = 900;
const MAX_TTL_SECONDS = 3600;

export interface AgentTokenPayload {
  /** 固定 'agent'，员工 JWT 不带该字段，双向校验用 */
  typ: string;
  /** agent_client.id */
  sub: string;
  /** 对外 clientId（日志与排查用） */
  cid: string;
  /** 密钥哈希指纹：停用/轮换后旧令牌立即失效 */
  sfp: string;
  scope: string;
  iat?: number;
  exp?: number;
}

/**
 * M5-03：client_credentials 令牌（JWT HS256，15 分钟）。
 *
 * 设计要点：
 * ① 令牌只承载身份与密钥指纹，**不承载数据范围**——范围每次调用读库，
 *    管理员改了范围立即生效（不依赖令牌过期）。
 * ② `sfp` = sha256(clientSecretHash) 前 16 位，不可逆；换密钥后旧令牌验签能过、指纹对不上，等同失效。
 * ③ 与员工 JWT 共用 JWT_SECRET 时靠 `typ` 隔离：员工 JWT 没有 typ=agent，Agent 令牌的 sub 也不指向 user。
 */
@Injectable()
export class McpTokenService {
  private readonly logger = new Logger(McpTokenService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
  ) {}

  get ttlSeconds(): number {
    const raw = Number(this.config.get<string>('MCP_TOKEN_TTL_SECONDS') ?? '');
    if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_TTL_SECONDS;
    return Math.min(Math.floor(raw), MAX_TTL_SECONDS);
  }

  /** 签名密钥：优先 MCP_TOKEN_SECRET，缺省回落到 JWT_SECRET（rule.md §4.1 只从环境读） */
  private get signingSecret(): string {
    const secret = this.config.get<string>('MCP_TOKEN_SECRET') || this.config.get<string>('JWT_SECRET') || '';
    if (!secret) throw new BizException(ERRORS.AGENT_UNAUTHORIZED, 'token secret not configured');
    return secret;
  }

  /** 密钥哈希指纹（不可逆，只用于判断「令牌签发时的密钥」是否仍是当前密钥） */
  fingerprint(clientSecretHash: string): string {
    return createHash('sha256').update(clientSecretHash).digest('hex').slice(0, 16);
  }

  async issue(principal: McpPrincipal): Promise<AgentTokenResponse> {
    const ttl = this.ttlSeconds;
    const payload: AgentTokenPayload = {
      typ: AGENT_TOKEN_TYPE,
      sub: principal.agentClientId,
      cid: principal.clientId,
      sfp: principal.secretFingerprint,
      scope: AGENT_TOKEN_SCOPE,
    };
    const accessToken = await this.jwt.signAsync(payload, {
      secret: this.signingSecret,
      algorithm: 'HS256',
      expiresIn: ttl,
    });
    this.logger.log(`签发 Agent 令牌 clientId=${principal.clientId} ttl=${ttl}s`);
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ttl,
      scope: AGENT_TOKEN_SCOPE,
      client_id: principal.clientId,
    };
  }

  /** 验签 + 类型校验；任何失败一律 9101（不区分过期/签名错，避免给爆破者反馈） */
  async verify(token: string): Promise<AgentTokenPayload> {
    let payload: AgentTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AgentTokenPayload>(token, {
        secret: this.signingSecret,
        algorithms: ['HS256'],
      });
    } catch (error) {
      const name = (error as Error).name;
      const reason = name === 'TokenExpiredError' ? 'token_expired' : 'token_invalid';
      this.logger.warn(`MCP 令牌验签失败 reason=${reason} code=9101`);
      throw new BizException(ERRORS.AGENT_UNAUTHORIZED, reason);
    }
    if (payload.typ !== AGENT_TOKEN_TYPE || !payload.sub || !payload.cid || !payload.sfp) {
      this.logger.warn('MCP 令牌类型不符（可能是员工 JWT 串用）code=9101');
      throw new BizException(ERRORS.AGENT_UNAUTHORIZED, 'token_type_mismatch');
    }
    return payload;
  }
}