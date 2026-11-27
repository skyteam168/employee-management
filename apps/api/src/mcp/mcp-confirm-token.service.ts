import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../common/prisma/prisma.service';
import type { McpConfirmSummary } from './mcp.types';

/** 入参里不属于「业务内容」的键：参与规范化会破坏复用判定，必须先剔除 */
const NON_BUSINESS_KEYS = new Set(['confirm_token', 'confirm_note']);

export interface McpConfirmIssueInput {
  agentClientId: string;
  toolName: string;
  /** 已通过 zod 校验的入参 */
  args: Record<string, unknown>;
  /** 人读摘要（口径⑤） */
  humanSummary: McpConfirmSummary;
  locale: string;
  traceId: string;
}

export interface McpConfirmIssueResult {
  confirmToken: string;
  confirmTokenId: string;
  expiresAt: Date;
  /** true = 命中未过期的同参数令牌（口径②：300 秒内同参数复用） */
  reused: boolean;
}

export type McpConfirmFailReason =
  | 'not_found'
  | 'client_mismatch'
  | 'tool_mismatch'
  | 'args_mismatch'
  | 'expired'
  | 'replayed';

export type McpConfirmVerifyResult =
  | { ok: true; confirmTokenId: string }
  | { ok: false; reason: McpConfirmFailReason; confirmTokenId?: string };

export interface McpConfirmVerifyInput {
  agentClientId: string;
  toolName: string;
  /** 二次调用带的明文令牌 */
  confirmToken: string;
  /** 已通过 zod 校验的入参（含 confirm_token，规范化时剔除） */
  args: Record<string, unknown>;
  traceId: string;
}

/**
 * 写操作两步确认令牌（M5-05，口径已由领导 2026-11-27 确认）。
 *
 * 口径 ①：人工确认由 Agent 宿主完成，服务端只负责令牌的「签发 → 校验 → 一次性消费」；
 * 口径 ②：TTL 300 秒（`MCP_CONFIRM_TTL_SECONDS` 可覆盖），同 `客户端 + 工具 + 入参哈希`
 *          且未过期的 PENDING 令牌直接复用，避免 Agent 重试刷出一堆令牌；
 * 口径 ③：写工具强制确认，网关不看管理员是否关掉开关（授权页开关已置灰只读）。
 *
 * 安全边界：
 * - 库中只存 `sha256(明文)`，明文只在 9103 响应体里出现一次；复用所需的明文放进程内 Map（TTL 到期即清），
 *   多实例部署时会退化成「轮换同一行的 tokenHash 再返回新明文」，仍然可用但旧明文立即失效；
 * - 消费用 `updateMany({ where: { id, status: 'PENDING' } })` 原子抢占，count=0 即重放；
 * - 过期 / 重放 / 参数变更 / 跨客户端一律 9107，不区分文案（不给 Agent 试探空间）。
 */
@Injectable()
export class McpConfirmTokenService {
  private readonly logger = new Logger(McpConfirmTokenService.name);

  /** tokenId → 明文（仅本进程内，用于 ② 复用） */
  private readonly plaintext = new Map<string, { token: string; expiresAt: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  get ttlSeconds(): number {
    const raw = Number(this.config.get<string>('MCP_CONFIRM_TTL_SECONDS') ?? '');
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 300;
  }

  /** 规范化入参并取 sha256：键名递归排序、剔除确认相关键，保证同一语义只有一个哈希 */
  hashArgs(args: Record<string, unknown>): string {
    return createHash('sha256').update(canonicalJson(args)).digest('hex');
  }

  async issue(input: McpConfirmIssueInput): Promise<McpConfirmIssueResult> {
    const argsHash = this.hashArgs(input.args);
    const now = new Date();
    const existing = await this.prisma.mcpConfirmToken.findFirst({
      where: {
        agentClientId: input.agentClientId,
        toolName: input.toolName,
        argsHash,
        status: 'PENDING',
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (existing) {
      const cached = this.plaintext.get(existing.id);
      if (cached && cached.expiresAt > now.getTime()) {
        return {
          confirmToken: cached.token,
          confirmTokenId: existing.id,
          expiresAt: existing.expiresAt,
          reused: true,
        };
      }
      // 进程重启 / 多实例：同一行换一个新哈希，仍然只保留一条记录
      const rotated = this.newToken();
      await this.prisma.mcpConfirmToken.update({
        where: { id: existing.id },
        data: { tokenHash: rotated.hash, expiresAt: existing.expiresAt },
      });
      this.remember(existing.id, rotated.token, existing.expiresAt);
      return {
        confirmToken: rotated.token,
        confirmTokenId: existing.id,
        expiresAt: existing.expiresAt,
        reused: true,
      };
    }

    const fresh = this.newToken();
    const expiresAt = new Date(now.getTime() + this.ttlSeconds * 1000);
    const created = await this.prisma.mcpConfirmToken.create({
      data: {
        agentClientId: input.agentClientId,
        toolName: input.toolName,
        tokenHash: fresh.hash,
        argsHash,
        humanSummary: input.humanSummary as unknown as object,
        locale: input.locale || 'zh-CN',
        status: 'PENDING',
        issuedTraceId: input.traceId,
        expiresAt,
      },
      select: { id: true },
    });
    this.remember(created.id, fresh.token, expiresAt);
    return { confirmToken: fresh.token, confirmTokenId: created.id, expiresAt, reused: false };
  }

  async verifyAndConsume(input: McpConfirmVerifyInput): Promise<McpConfirmVerifyResult> {
    const tokenHash = createHash('sha256').update(input.confirmToken).digest('hex');
    const row = await this.prisma.mcpConfirmToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        agentClientId: true,
        toolName: true,
        argsHash: true,
        status: true,
        expiresAt: true,
      },
    });
    if (!row) return { ok: false, reason: 'not_found' };

    // 归属校验先于状态校验：跨客户端拿到别人的令牌，也必须落到同一个 9107
    if (row.agentClientId !== input.agentClientId) {
      return { ok: false, reason: 'client_mismatch', confirmTokenId: row.id };
    }
    if (row.toolName !== input.toolName) {
      return { ok: false, reason: 'tool_mismatch', confirmTokenId: row.id };
    }
    if (row.argsHash !== this.hashArgs(input.args)) {
      return { ok: false, reason: 'args_mismatch', confirmTokenId: row.id };
    }
    if (row.status === 'USED') {
      return { ok: false, reason: 'replayed', confirmTokenId: row.id };
    }
    if (row.status !== 'PENDING') {
      return { ok: false, reason: 'expired', confirmTokenId: row.id };
    }
    if (row.expiresAt.getTime() <= Date.now()) {
      await this.prisma.mcpConfirmToken.updateMany({
        where: { id: row.id, status: 'PENDING' },
        data: { status: 'EXPIRED' },
      });
      return { ok: false, reason: 'expired', confirmTokenId: row.id };
    }

    // 原子抢占：并发两个相同二次调用，只有一个能把 PENDING 改成 USED
    const claimed = await this.prisma.mcpConfirmToken.updateMany({
      where: { id: row.id, status: 'PENDING' },
      data: { status: 'USED', usedAt: new Date(), usedTraceId: input.traceId },
    });
    if (claimed.count === 0) {
      return { ok: false, reason: 'replayed', confirmTokenId: row.id };
    }
    this.plaintext.delete(row.id);
    return { ok: true, confirmTokenId: row.id };
  }

  private newToken(): { token: string; hash: string } {
    const token = `mcf_${randomBytes(24).toString('base64url')}`;
    return { token, hash: createHash('sha256').update(token).digest('hex') };
  }

  private remember(tokenId: string, token: string, expiresAt: Date): void {
    this.plaintext.set(tokenId, { token, expiresAt: expiresAt.getTime() });
    // 顺手清掉已过期的明文，避免常驻内存
    const now = Date.now();
    for (const [key, value] of this.plaintext) {
      if (value.expiresAt <= now) this.plaintext.delete(key);
    }
  }
}

/** 稳定序列化：对象键排序、剔除确认相关键、数组保持顺序 */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([key]) => !NON_BUSINESS_KEYS.has(key))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`);
  return `{${entries.join(',')}}`;
}