import { Module } from '@nestjs/common';
import { AgentClientRepository } from './agent-client.repository';
import { AgentClientService } from './agent-client.service';

/** Agent 接入管理（M5-00）：客户端注册、密钥轮换、工具授权、调用日志。 */
@Module({
  providers: [AgentClientRepository, AgentClientService],
  exports: [AgentClientService, AgentClientRepository],
})
export class AgentClientModule {}