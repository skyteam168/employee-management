import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** 滑动窗口长度与缺省配额（rule.md §10.3：单 Agent 60 次/分钟） */
const WINDOW_MS = 60_000;
const DEFAULT_LIMIT_PER_MINUTE = 60;
/** 单实例内存上限，超过时清理已过期的桶（多实例上线后换 Redis） */
const MAX_TRACKED_CLIENTS = 2_000;

export interface RateLimitDecision {
  ok: boolean;
  /** 超限时需要等待的秒数（写进 Retry-After） */
  retryAfterSeconds: number;
  /** 窗口内已用次数（日志用） */
  used: number;
  limit: number;
}

/**
 * M5-03：Agent 调用限流（内存滑动窗口，单实例足够）。
 * 口径：按 agent_client.id 计数，60 次/60 秒；超限返回 9106（429）。
 */
@Injectable()
export class McpRateLimitService {
  private readonly logger = new Logger(McpRateLimitService.name);
  private readonly buckets = new Map<string, number[]>();

  constructor(private readonly config: ConfigService) {}

  get limit(): number {
    const raw = Number(this.config.get<string>('MCP_RATE_LIMIT_PER_MINUTE') ?? '');
    if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_LIMIT_PER_MINUTE;
    return Math.floor(raw);
  }

  consume(agentClientId: string, now = Date.now()): RateLimitDecision {
    const limit = this.limit;
    const from = now - WINDOW_MS;
    if (this.buckets.size > MAX_TRACKED_CLIENTS) this.sweep(from);

    const hits = (this.buckets.get(agentClientId) ?? []).filter((at) => at > from);
    if (hits.length >= limit) {
      const oldest = hits[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000));
      this.buckets.set(agentClientId, hits);
      this.logger.warn(`Agent 限流命中 client=${agentClientId} used=${hits.length}/${limit} retry=${retryAfterSeconds}s`);
      return { ok: false, retryAfterSeconds, used: hits.length, limit };
    }

    hits.push(now);
    this.buckets.set(agentClientId, hits);
    return { ok: true, retryAfterSeconds: 0, used: hits.length, limit };
  }

  /** 清空某个客户端的计数（密钥轮换 / 重新启用时调用，便于立即恢复） */
  reset(agentClientId?: string): void {
    if (agentClientId) {
      this.buckets.delete(agentClientId);
      return;
    }
    this.buckets.clear();
  }

  private sweep(from: number): void {
    for (const [key, hits] of this.buckets) {
      const alive = hits.filter((at) => at > from);
      if (alive.length === 0) this.buckets.delete(key);
      else this.buckets.set(key, alive);
    }
  }
}