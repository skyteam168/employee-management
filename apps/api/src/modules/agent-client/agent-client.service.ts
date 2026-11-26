import { Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import { AgentToolGrant } from '@prisma/client';
import { ERRORS, findMcpTool, MCP_TOOLS, type McpToolDef, type AgentScopeMode } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import type { RequestAuth } from '../../core/context/auth-context';
import { AccessService } from '../../core/access/access.service';
import { AuditService } from '../../core/audit/audit.service';
import { AgentClientRepository, type AgentClientSafe } from './agent-client.repository';
import { AgentScopeService, readScopeDeptIds, type DeptLabel } from './agent-scope.service';
import type {
  AgentCallLogQueryDto,
  AgentClientQueryDto,
  AgentGrantItemDto,
  CreateAgentClientDto,
  UpdateAgentClientDto,
  UpdateAgentGrantsDto,
} from './dto/agent-client.dto';

export interface AgentClientRow extends Omit<AgentClientSafe, 'scopeDeptIds'> {
  /** 已从 Json 归一化为 string[] */
  scopeDeptIds: string[];
  /** 部门根节点名称（列表列与编辑回显） */
  scopeDeptLabels: DeptLabel[];
  ownerName: string;
  grantCount: number;
  logCount: number;
}

export interface AgentGrantView extends AgentToolGrant {
  mode: string;
  /** 工具元数据（三语名称与说明），供前端直接渲染 */
  meta: McpToolDef | null;
}

/** 一次性下发的密钥（服务端只存 bcrypt 哈希，之后无法再取回） */
export interface AgentSecretResult {
  id: string;
  clientId: string;
  clientSecret: string;
}

@Injectable()
export class AgentClientService {
  constructor(
    private readonly repo: AgentClientRepository,
    private readonly auditService: AuditService,
    private readonly access: AccessService,
    private readonly scope: AgentScopeService,
  ) {}

  async list(query: AgentClientQueryDto): Promise<{
    items: AgentClientRow[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const { items, total } = await this.repo.findPage(
      { keyword: query.keyword, status: query.status },
      query.page,
      query.pageSize,
    );
    const ownerIds = Array.from(new Set(items.map((item) => item.ownerUserId)));
    const owners = await this.repo.findUsersByIds(ownerIds);
    const ownerName = new Map(owners.map((user) => [user.id, user.displayName || user.username]));
    const labelById = await this.loadLabels(items.flatMap((item) => readScopeDeptIds(item.scopeDeptIds)));
    return {
      items: items.map((item) => {
        const scopeDeptIds = readScopeDeptIds(item.scopeDeptIds);
        return {
          ...item,
          scopeDeptIds,
          scopeDeptLabels: scopeDeptIds.map((id) => labelById.get(id)).filter((label): label is DeptLabel => Boolean(label)),
          ownerName: ownerName.get(item.ownerUserId) ?? '-',
          grantCount: item._count.toolGrants,
          logCount: item._count.callLogs,
        } as AgentClientRow;
      }),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async detail(id: string): Promise<AgentClientRow> {
    const client = await this.clientOrThrow(id);
    const [grants, owner] = await Promise.all([this.repo.findGrants(id), this.repo.findUserById(client.ownerUserId)]);
    const scopeDeptIds = readScopeDeptIds(client.scopeDeptIds);
    const labelById = await this.loadLabels(scopeDeptIds);
    return {
      ...client,
      scopeDeptIds,
      scopeDeptLabels: scopeDeptIds.map((deptId) => labelById.get(deptId)).filter((label): label is DeptLabel => Boolean(label)),
      ownerName: owner ? owner.displayName || owner.username : '-',
      grantCount: grants.length,
      logCount: 0,
    };
  }

  /**
   * 创建客户端：clientId 可公开（写进 Agent 配置），clientSecret 只在这里返回一次。
   */
  async create(dto: CreateAgentClientDto, auth: RequestAuth): Promise<AgentSecretResult> {
    const ownerUserId = dto.ownerUserId ?? auth.userId;
    const owner = await this.repo.findUserById(ownerUserId);
    if (!owner) throw new BizException(ERRORS.SYS_NOT_FOUND, `owner user ${ownerUserId} not found`);

    // M5-03：数据范围不得超过 owner（rule.md §10.3）
    const scopeConfig = await this.normalizeScope(dto.scopeMode, dto.scopeDeptIds, ownerUserId);

    const toolNames = Array.from(new Set(dto.toolNames ?? []));
    this.assertToolNames(toolNames);

    const clientId = `agt_${randomBytes(6).toString('hex')}`;
    const clientSecret = this.generateSecret();
    const created = await this.repo.create({
      clientId,
      clientSecretHash: await bcrypt.hash(clientSecret, 10),
      name: dto.name,
      description: dto.description,
      ownerUserId,
      scopeMode: scopeConfig.scopeMode,
      scopeDeptIds: scopeConfig.scopeDeptIds,
    });
    if (toolNames.length > 0) {
      await this.repo.replaceGrants(created.id, this.buildGrants(toolNames));
    }
    await this.audit(auth, 'create', created.id, {
      clientId: created.clientId,
      name: created.name,
      ownerUserId,
      scopeMode: scopeConfig.scopeMode,
      scopeDeptIds: scopeConfig.scopeDeptIds,
      toolNames,
    });
    return { id: created.id, clientId: created.clientId, clientSecret };
  }

  async update(id: string, dto: UpdateAgentClientDto, auth: RequestAuth): Promise<AgentClientRow> {
    const client = await this.clientOrThrow(id);
    // 未传则保持原值；传了任一项都重新做越权校验（DEPT 子树 ⊆ owner 范围）
    const scopeConfig = await this.normalizeScope(
      dto.scopeMode ?? client.scopeMode,
      dto.scopeDeptIds ?? readScopeDeptIds(client.scopeDeptIds),
      client.ownerUserId,
    );
    const updated = await this.repo.update(id, {
      name: dto.name,
      description: dto.description,
      status: dto.status,
      scopeMode: scopeConfig.scopeMode,
      scopeDeptIds: scopeConfig.scopeDeptIds,
    });
    await this.audit(auth, 'update', id, { clientId: client.clientId, ...dto });
    const labelById = await this.loadLabels(scopeConfig.scopeDeptIds);
    return {
      ...updated,
      scopeDeptIds: scopeConfig.scopeDeptIds,
      scopeDeptLabels: scopeConfig.scopeDeptIds
        .map((deptId) => labelById.get(deptId))
        .filter((label): label is DeptLabel => Boolean(label)),
      ownerName: '-',
      grantCount: (await this.repo.findGrants(id)).length,
      logCount: 0,
    };
  }

  /** 重置密钥：旧密钥立即失效，新密钥只返回一次 */
  async rotateSecret(id: string, auth: RequestAuth): Promise<AgentSecretResult> {
    const client = await this.clientOrThrow(id);
    const clientSecret = this.generateSecret();
    await this.repo.updateSecret(id, await bcrypt.hash(clientSecret, 10));
    await this.audit(auth, 'rotate-secret', id, { clientId: client.clientId });
    return { id: client.id, clientId: client.clientId, clientSecret };
  }

  /** 硬删除客户端（授权与调用日志级联删除），审计保留操作痕迹 */
  async remove(id: string, auth: RequestAuth): Promise<{ deleted: true }> {
    const client = await this.clientOrThrow(id);
    await this.repo.remove(id);
    await this.audit(auth, 'delete', id, { clientId: client.clientId, name: client.name });
    return { deleted: true };
  }

  async grants(id: string): Promise<{ client: AgentClientRow; grants: AgentGrantView[] }> {
    const client = await this.detail(id);
    const grants = await this.repo.findGrants(id);
    return {
      client,
      grants: grants.map((grant) => ({ ...grant, meta: findMcpTool(grant.toolName) ?? null })),
    };
  }

  async updateGrants(id: string, dto: UpdateAgentGrantsDto, auth: RequestAuth): Promise<AgentGrantView[]> {
    const client = await this.clientOrThrow(id);
    const toolNames = dto.grants.map((grant) => grant.toolName);
    if (new Set(toolNames).size !== toolNames.length) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'duplicate tool name in grants');
    }
    this.assertToolNames(toolNames);

    const rows = dto.grants.map((grant) => {
      const meta = findMcpTool(grant.toolName);
      return {
        toolName: grant.toolName,
        mode: grant.mode ?? meta?.mode ?? 'READ',
        allowSensitive: grant.allowSensitive ?? false,
        requiresConfirmation: grant.requiresConfirmation ?? meta?.requiresConfirmation ?? false,
      };
    });
    const saved = await this.repo.replaceGrants(id, rows);
    await this.audit(auth, 'update-grants', id, { clientId: client.clientId, toolNames });
    return saved.map((grant) => ({ ...grant, meta: findMcpTool(grant.toolName) ?? null }));
  }

  async logs(id: string, query: AgentCallLogQueryDto) {
    const client = await this.clientOrThrow(id);
    const { items, total } = await this.repo.findLogPage(
      id,
      { toolName: query.toolName, success: query.success },
      query.page,
      query.pageSize,
    );
    return {
      clientId: client.clientId,
      items: items.map((log) => ({
        ...log,
        toolNameZh: findMcpTool(log.toolName)?.nameZh ?? log.toolName,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  /** 授权页可选工具清单（只读，来自 @em/shared 的 MCP 工具定义） */
  tools(): McpToolDef[] {
    return MCP_TOOLS;
  }

  private assertToolNames(toolNames: string[]): void {
    const unknown = toolNames.filter((name) => !findMcpTool(name));
    if (unknown.length > 0) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, `unknown tool: ${unknown.join(', ')}`);
    }
  }

  private buildGrants(toolNames: string[]) {
    return toolNames.map((name) => {
      const meta = findMcpTool(name);
      return {
        toolName: name,
        mode: meta?.mode ?? 'READ',
        allowSensitive: false,
        requiresConfirmation: meta?.requiresConfirmation ?? false,
      };
    });
  }

  /** secret 形如 sk_<32 位 base64url>；库里只存 bcrypt 哈希 */
  private generateSecret(): string {
    return `sk_${randomBytes(24).toString('base64url')}`;
  }

  /** 部门 id → 名称映射（批量，避免 N+1） */
  private async loadLabels(deptIds: string[]): Promise<Map<string, DeptLabel>> {
    const labels = await this.scope.labels(Array.from(new Set(deptIds)));
    return new Map(labels.map((label) => [label.id, label]));
  }

  /**
   * 归一化数据范围配置：非 DEPT 模式清空部门列表；
   * DEPT 模式要求非空且「部门子树 ⊆ owner 范围」，越界抛 9105（rule.md §10.3）。
   */
  private async normalizeScope(
    scopeMode: AgentScopeMode | undefined,
    scopeDeptIds: string[] | undefined,
    ownerUserId: string,
  ): Promise<{ scopeMode: AgentScopeMode; scopeDeptIds: string[] }> {
    const mode: AgentScopeMode = scopeMode ?? 'INHERIT';
    if (mode !== 'DEPT') return { scopeMode: mode, scopeDeptIds: [] };
    const ids = Array.from(new Set(scopeDeptIds ?? []));
    // DEPT 模式必须给出至少一个部门（A11）：这是参数缺失，不是越权，返回 9001
    if (ids.length === 0) {
      throw new BizException(ERRORS.SYS_VALIDATION_FAILED, 'scopeDeptIds is required when scopeMode=DEPT');
    }
    const owner = await this.access.resolve(ownerUserId);
    if (!owner) throw new BizException(ERRORS.AGENT_UNAUTHORIZED, 'owner user disabled or missing');
    await this.scope.assertWithinOwner(owner, ids);
    return { scopeMode: 'DEPT', scopeDeptIds: ids };
  }

  private async clientOrThrow(id: string): Promise<AgentClientSafe> {
    const client = await this.repo.findById(id);
    if (!client) throw new BizException(ERRORS.SYS_NOT_FOUND, 'agent client not found');
    return client;
  }

  private audit(
    auth: RequestAuth,
    action: string,
    targetId: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    return this.auditService.write({
      module: 'agent',
      action,
      targetType: 'agent_client',
      targetId,
      userId: auth.userId,
      username: auth.username,
      traceId: auth.traceId,
      ip: auth.ip,
      userAgent: auth.userAgent,
      success: true,
      payload,
    });
  }
}