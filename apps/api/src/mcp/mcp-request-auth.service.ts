import { Injectable, Logger } from '@nestjs/common';
import { ERRORS } from '@em/shared';
import { BizException } from '../common/exceptions/biz.exception';
import { AccessService } from '../core/access/access.service';
import type { RequestAuth } from '../core/context/auth-context';
import type { McpCallContext } from './mcp.types';

/**
 * MCP → 员工侧身份的桥接（M5-02）。
 *
 * MCP 只有「工具授权」，业务用例（Service）要的是员工侧的 `RequestAuth`：
 * 数据范围（DataScopeService）、敏感字段脱敏（FieldMaskService）、审计都要用到。
 * 因此按 `agent_client.ownerUserId`（主体账号）用 AccessService 还原一份身份，
 * 数据范围与脱敏口径与员工本人登录时完全一致 —— Agent 不可能越过主体账号看到更多数据。
 *
 * 主体账号被停用 / 删除时 AdminGuard 之外没有其他地方能兜住，这里统一判 9101。
 */
@Injectable()
export class McpRequestAuthService {
  private readonly logger = new Logger(McpRequestAuthService.name);

  constructor(private readonly access: AccessService) {}

  async resolve(ctx: McpCallContext): Promise<RequestAuth> {
    const principal = await this.access.resolve(ctx.principal.ownerUserId);
    if (!principal) {
      this.logger.warn(
        `MCP 主体账号不可用 client=${ctx.principal.clientId} ownerUserId=${ctx.principal.ownerUserId} trace=${ctx.traceId}`,
      );
      throw new BizException(ERRORS.AGENT_UNAUTHORIZED, 'owner user disabled or missing');
    }
    return {
      ...principal,
      traceId: ctx.traceId,
      ip: ctx.ip,
      userAgent: `mcp/${ctx.transport}:${ctx.principal.clientId}`,
    };
  }
}