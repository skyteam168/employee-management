import { Module } from '@nestjs/common';
import { AgentClientRepository } from './agent-client.repository';
import { AgentClientService } from './agent-client.service';
import { AgentScopeService } from './agent-scope.service';

/** Agent 接入管理（M5-00）：客户端注册、密钥轮换、工具授权、调用日志；M5-03 起含数据范围收窄。 */
@Module({
  providers: [AgentClientRepository, AgentClientService, AgentScopeService],
  exports: [AgentClientService, AgentClientRepository, AgentScopeService],
})
export class AgentClientModule {}