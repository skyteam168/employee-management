import { Module } from '@nestjs/common';
import { AgentClientModule } from '../modules/agent-client/agent-client.module';
import { McpAuthService } from './mcp-auth.service';
import { McpCallLogService } from './mcp-call-log.service';
import { McpGateway } from './mcp-gateway';
import { McpToolRegistry } from './mcp-tool.registry';

/**
 * MCP 接入（M5-01）：Agent 鉴权 + 工具列表 + 工具调用链路 + 调用日志。
 * 两种传输共用本模块的同一份实例：
 * ① Streamable HTTP —— main.ts 把 createMcpHttpHandler 挂到 express 的 /mcp；
 * ② stdio —— src/mcp/stdio.ts 用 createApplicationContext 取本模块的服务。
 */
@Module({
  imports: [AgentClientModule],
  providers: [McpAuthService, McpToolRegistry, McpCallLogService, McpGateway],
  exports: [McpGateway, McpAuthService, McpToolRegistry],
})
export class McpModule {}