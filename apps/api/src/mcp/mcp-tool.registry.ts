import { Injectable } from '@nestjs/common';
import { findMcpTool } from '@em/shared';
import type { McpToolHandler } from './mcp.types';

/**
 * 工具处理器注册表（M5-01 只有 system.ping）。
 * 只有「已实现且已授权」的工具才会出现在 tools/list（领导 2026-11-26 确认的方案 A）：
 * Agent 看到的就是能用的，未实现 / 未授权一律不暴露。
 * 新增业务工具时在 MCP_TOOL_HANDLERS 追加一项即可，网关不需要改。
 */
const PING_HANDLER: McpToolHandler = (() => {
  const def = findMcpTool('system.ping');
  if (!def) throw new Error('shared 中缺少 system.ping 工具定义');
  return {
    name: def.name,
    def,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async call(ctx) {
      return {
        payload: {
          pong: true,
          clientId: ctx.principal.clientId,
          clientName: ctx.principal.name,
          transport: ctx.transport,
          serverTime: new Date().toISOString(),
          traceId: ctx.traceId,
        },
        resultCount: 1,
      };
    },
  };
})();

export const MCP_TOOL_HANDLERS: McpToolHandler[] = [PING_HANDLER];

@Injectable()
export class McpToolRegistry {
  private readonly handlers = new Map<string, McpToolHandler>(
    MCP_TOOL_HANDLERS.map((handler) => [handler.name, handler]),
  );

  get(name: string): McpToolHandler | undefined {
    return this.handlers.get(name);
  }

  list(): McpToolHandler[] {
    return Array.from(this.handlers.values());
  }
}