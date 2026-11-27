import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service';

export interface McpCallLogEntry {
  agentClientId: string;
  toolName: string;
  success: boolean;
  errorCode?: number | null;
  latencyMs: number;
  traceId: string;
  resultCount?: number | null;
  /** M5-04：入参摘要（已脱敏），写 requestSummary */
  requestSummary?: Record<string, unknown> | null;
  /** M5-04：本次实际被掩码的字段名，写 maskedFields（逗号分隔，截 255） */
  maskedFields?: string[] | null;
  /** M5-05：关联的确认令牌 id（首调签发、二次消费、9107 失败都记） */
  confirmTokenId?: string | null;
}

/**
 * MCP 调用日志（mcp_call_log）。
 * M5-01 只写基础字段；M5-04 起补上 requestSummary（入参摘要，已脱敏）与 maskedFields（实际脱敏字段）。
 * 写日志失败不得影响工具调用结果，因此内部吞掉异常并记应用日志。
 */
@Injectable()
export class McpCallLogService {
  private readonly logger = new Logger(McpCallLogService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(entry: McpCallLogEntry): Promise<void> {
    try {
      await this.prisma.mcpCallLog.create({
        data: {
          agentClientId: entry.agentClientId,
          toolName: entry.toolName,
          latencyMs: Math.max(0, Math.round(entry.latencyMs)),
          success: entry.success,
          errorCode: entry.errorCode ?? null,
          traceId: entry.traceId.slice(0, 64),
          resultCount: entry.resultCount ?? null,
          requestSummary: toJsonColumn(entry.requestSummary),
          maskedFields: toMaskedColumn(entry.maskedFields),
          confirmTokenId: entry.confirmTokenId ?? null,
        },
      });
    } catch (error) {
      this.logger.error(
        `写 mcp_call_log 失败 tool=${entry.toolName} client=${entry.agentClientId}: ${(error as Error).message}`,
      );
    }
  }
}

/** 空的入参摘要不落库，保持 NULL 语义 */
function toJsonColumn(value: Record<string, unknown> | null | undefined): Prisma.InputJsonValue | undefined {
  if (!value || Object.keys(value).length === 0) return undefined;
  return value as Prisma.InputJsonValue;
}

/** mcp_call_log.maskedFields 是 VarChar(255)：去重 + 逗号拼接 + 截断 */
function toMaskedColumn(value: string[] | null | undefined): string | null {
  if (!value || value.length === 0) return null;
  const unique = [...new Set(value.filter((name) => typeof name === 'string' && name.trim() !== ''))];
  if (unique.length === 0) return null;
  return unique.join(',').slice(0, 255);
}