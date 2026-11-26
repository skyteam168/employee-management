import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../core/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/decorators/require-permissions.decorator';
import type { RequestAuth } from '../../core/context/auth-context';
import { PERM } from '../../core/permissions';
import { AgentClientService } from '../../modules/agent-client/agent-client.service';
import {
  AgentCallLogQueryDto,
  AgentClientQueryDto,
  CreateAgentClientDto,
  UpdateAgentClientDto,
  UpdateAgentGrantsDto,
} from '../../modules/agent-client/dto/agent-client.dto';

/**
 * Agent 接入管理（M5-00）。
 * 密钥只在创建与重置的响应里出现一次，库里存 bcrypt 哈希；列表接口不返回哈希。
 */
@ApiTags('Agent 接入')
@ApiBearerAuth()
@Controller('agent-clients')
export class AgentClientController {
  constructor(private readonly agentClientService: AgentClientService) {}

  @Get('tools')
  @RequirePermissions(PERM.AGENT_READ)
  @ApiOperation({ summary: '可授权的 MCP 工具清单（三语名称与说明）' })
  tools() {
    return this.agentClientService.tools();
  }

  @Get()
  @RequirePermissions(PERM.AGENT_READ)
  @ApiOperation({ summary: 'Agent 客户端分页列表（含归属人、授权数、调用数）' })
  list(@Query() query: AgentClientQueryDto) {
    return this.agentClientService.list(query);
  }

  @Post()
  @RequirePermissions(PERM.AGENT_MANAGE)
  @ApiOperation({ summary: '创建 Agent 客户端（响应中的 clientSecret 只返回一次）' })
  create(@Body() dto: CreateAgentClientDto, @CurrentUser() auth: RequestAuth) {
    return this.agentClientService.create(dto, auth);
  }

  @Get(':id')
  @RequirePermissions(PERM.AGENT_READ)
  @ApiOperation({ summary: '客户端详情' })
  detail(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.agentClientService.detail(id);
  }

  @Patch(':id')
  @RequirePermissions(PERM.AGENT_MANAGE)
  @ApiOperation({ summary: '编辑客户端（改名 / 改说明 / 启停）' })
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAgentClientDto,
    @CurrentUser() auth: RequestAuth,
  ) {
    return this.agentClientService.update(id, dto, auth);
  }

  @Post(':id/secret')
  @RequirePermissions(PERM.AGENT_MANAGE)
  @ApiOperation({ summary: '重置客户端密钥（旧密钥立即失效，新密钥只返回一次）' })
  rotateSecret(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() auth: RequestAuth) {
    return this.agentClientService.rotateSecret(id, auth);
  }

  @Delete(':id')
  @RequirePermissions(PERM.AGENT_MANAGE)
  @ApiOperation({ summary: '删除客户端（授权与调用日志级联删除）' })
  remove(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() auth: RequestAuth) {
    return this.agentClientService.remove(id, auth);
  }

  @Get(':id/grants')
  @RequirePermissions(PERM.AGENT_READ)
  @ApiOperation({ summary: '客户端已授权工具' })
  grants(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.agentClientService.grants(id);
  }

  @Put(':id/grants')
  @RequirePermissions(PERM.AGENT_MANAGE)
  @ApiOperation({ summary: '全量保存工具授权（未出现的工具视为撤销）' })
  updateGrants(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAgentGrantsDto,
    @CurrentUser() auth: RequestAuth,
  ) {
    return this.agentClientService.updateGrants(id, dto, auth);
  }

  @Get(':id/logs')
  @RequirePermissions(PERM.AGENT_READ)
  @ApiOperation({ summary: '客户端调用日志（按时间倒序，可按工具/成功失败筛选）' })
  logs(@Param('id', new ParseUUIDPipe()) id: string, @Query() query: AgentCallLogQueryDto) {
    return this.agentClientService.logs(id, query);
  }
}