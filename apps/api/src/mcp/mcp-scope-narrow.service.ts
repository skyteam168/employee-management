import { Injectable } from '@nestjs/common';
import type { AuthPrincipal, ResolvedScope } from '../core/context/auth-context';
import { AgentScopeService, type AgentScopeConfig } from '../modules/agent-client/agent-scope.service';

/**
 * M5-03：MCP 侧对数据范围收窄的入口（薄封装）。
 * 真正的规则在 `AgentScopeService`（agent-client 模块）里，与「保存客户端时的越权校验」共用同一份实现，
 * 避免出现「配置校验一个口径、运行时另一个口径」的分歧。
 */
@Injectable()
export class McpScopeNarrowService {
  constructor(private readonly scope: AgentScopeService) {}

  resolve(owner: AuthPrincipal, config: AgentScopeConfig): Promise<ResolvedScope> {
    return this.scope.resolve(owner, config);
  }
}