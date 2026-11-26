import { findMcpTool } from '@em/shared';
import type { McpToolHandler } from '../mcp.types';

/**
 * system 组工具（M5-01 骨架起就有）：system.ping。
 * 用途：Agent 接完密钥后的连通性自检，不读任何业务数据，因此不校验主体账号。
 */
export function createSystemMcpTools(): McpToolHandler[] {
  const def = findMcpTool('system.ping');
  if (!def) throw new Error('shared 中缺少 system.ping 工具定义');

  return [
    {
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
    },
  ];
}