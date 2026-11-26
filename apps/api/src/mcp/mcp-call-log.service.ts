import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../common/prisma/prisma.service';

export interface McpCallLogEntry {
  agentClientId: string;
  toolName: string;
  success: boolean;
  errorCode?: number | null;
  latencyMs: number;
  traceId: string;
  resultCount?: number | null;
}

/**
 * MCP 调用日志（mcp_call_log）。
 * M5-01 只写基础字段：requestSummary / maskedFields 留空，脱敏规则属 M5-04。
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
        },
      });
    } catch (error) {
      this.logger.error(
        `写 mcp_call_log 失败 tool=${entry.toolName} client=${entry.agentClientId}: ${(error as Error).message}`,
      );
    }
  }
}