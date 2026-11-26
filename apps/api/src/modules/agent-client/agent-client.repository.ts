import { Injectable } from '@nestjs/common';
import { AgentClient, AgentScopeMode, AgentToolGrant, McpCallLog, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

export interface AgentClientListFilter {
  keyword?: string;
  status?: number;
}

export interface AgentCallLogFilter {
  toolName?: string;
  success?: boolean;
}

/** 对外返回的客户端字段（务必不含 clientSecretHash） */
const CLIENT_SELECT = {
  id: true,
  clientId: true,
  name: true,
  description: true,
  ownerUserId: true,
  status: true,
  scopeMode: true,
  scopeDeptIds: true,
  lastUsedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AgentClientSelect;

export type AgentClientSafe = Prisma.AgentClientGetPayload<{ select: typeof CLIENT_SELECT }>;

@Injectable()
export class AgentClientRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPage(
    filter: AgentClientListFilter,
    page: number,
    pageSize: number,
  ): Promise<{ items: Array<AgentClientSafe & { _count: { toolGrants: number; callLogs: number } }>; total: number }> {
    const where: Prisma.AgentClientWhereInput = {};
    if (typeof filter.status === 'number') where.status = filter.status;
    const keyword = filter.keyword?.trim();
    if (keyword) {
      where.OR = [
        { clientId: { contains: keyword } },
        { name: { contains: keyword } },
        { description: { contains: keyword } },
      ];
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.agentClient.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: { ...CLIENT_SELECT, _count: { select: { toolGrants: true, callLogs: true } } },
      }),
      this.prisma.agentClient.count({ where }),
    ]);
    return { items, total };
  }

  findById(id: string): Promise<AgentClientSafe | null> {
    return this.prisma.agentClient.findUnique({ where: { id }, select: CLIENT_SELECT });
  }

  findByClientId(clientId: string): Promise<AgentClient | null> {
    return this.prisma.agentClient.findUnique({ where: { clientId } });
  }

  /** 令牌验签后的二次校验要素（含密钥哈希，只在本仓储内部使用，不得直接透出到接口） */
  findAuthById(id: string): Promise<{
    id: string;
    clientId: string;
    name: string;
    ownerUserId: string;
    status: number;
    clientSecretHash: string;
    scopeMode: AgentScopeMode;
    scopeDeptIds: Prisma.JsonValue;
  } | null> {
    return this.prisma.agentClient.findUnique({
      where: { id },
      select: {
        id: true,
        clientId: true,
        name: true,
        ownerUserId: true,
        status: true,
        clientSecretHash: true,
        scopeMode: true,
        scopeDeptIds: true,
      },
    });
  }

  create(data: Prisma.AgentClientUncheckedCreateInput): Promise<AgentClientSafe> {
    return this.prisma.agentClient.create({ data, select: CLIENT_SELECT });
  }

  update(id: string, data: Prisma.AgentClientUncheckedUpdateInput): Promise<AgentClientSafe> {
    return this.prisma.agentClient.update({ where: { id }, data, select: CLIENT_SELECT });
  }

  async updateSecret(id: string, clientSecretHash: string): Promise<void> {
    await this.prisma.agentClient.update({ where: { id }, data: { clientSecretHash } });
  }

  /** MCP 调用时更新最近使用时间（M5-01；写入频率由 McpAuthService 节流） */
  async touchLastUsed(id: string): Promise<void> {
    await this.prisma.agentClient.update({ where: { id }, data: { lastUsedAt: new Date() } });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.agentClient.delete({ where: { id } });
  }

  findGrants(agentClientId: string): Promise<AgentToolGrant[]> {
    return this.prisma.agentToolGrant.findMany({ where: { agentClientId }, orderBy: { toolName: 'asc' } });
  }

  /** 全量替换授权：未出现在列表里的工具视为撤销授权 */
  async replaceGrants(
    agentClientId: string,
    rows: Array<Omit<Prisma.AgentToolGrantUncheckedCreateInput, 'agentClientId'>>,
  ): Promise<AgentToolGrant[]> {
    await this.prisma.$transaction([
      this.prisma.agentToolGrant.deleteMany({ where: { agentClientId } }),
      this.prisma.agentToolGrant.createMany({
        data: rows.map((row) => ({ ...row, agentClientId })),
      }),
    ]);
    return this.findGrants(agentClientId);
  }

  async findLogPage(
    agentClientId: string,
    filter: AgentCallLogFilter,
    page: number,
    pageSize: number,
  ): Promise<{ items: McpCallLog[]; total: number }> {
    const where: Prisma.McpCallLogWhereInput = { agentClientId };
    if (filter.toolName) where.toolName = filter.toolName;
    if (typeof filter.success === 'boolean') where.success = filter.success;
    const [items, total] = await this.prisma.$transaction([
      this.prisma.mcpCallLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.mcpCallLog.count({ where }),
    ]);
    return { items, total };
  }

  findUsersByIds(ids: string[]): Promise<Array<{ id: string; username: string; displayName: string | null }>> {
    if (ids.length === 0) return Promise.resolve([]);
    return this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, username: true, displayName: true },
    });
  }

  findUserById(id: string): Promise<{ id: string; username: string; displayName: string | null } | null> {
    return this.prisma.user.findUnique({
      where: { id },
      select: { id: true, username: true, displayName: true },
    });
  }
}