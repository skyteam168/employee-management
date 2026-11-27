import { Injectable, Logger } from '@nestjs/common';
import { ERRORS } from '@em/shared';
import { BizException } from '../common/exceptions/biz.exception';
import { AccessService } from '../core/access/access.service';
import type { RequestAuth } from '../core/context/auth-context';
import type { McpCallContext } from './mcp.types';
import { McpScopeNarrowService } from './mcp-scope-narrow.service';

/**
 * MCP → 员工侧身份的桥接（M5-02 起）。
 *
 * MCP 只有「工具授权」，业务用例（Service）要的是员工侧的 `RequestAuth`：
 * 数据范围（DataScopeService）、敏感字段脱敏（FieldMaskService）、审计都要用到。
 * 此按 `agent_client.ownerUserId`（主体账号）用 AccessService 还原一份身份，
 * 再按客户端的 `scopeMode` / `scopeDeptIds` **收窄**（M5-03，只能收窄不能放大）。
 *
 * 主体账号被停用 / 删除时 AdminGuard 之外没有其他地方能兜住，这里统一判 9101。
 */
@Injectable()
export class McpRequestAuthService {
  private readonly logger = new Logger(McpRequestAuthService.name);

  constructor(
    private readonly access: AccessService,
    private readonly narrow: McpScopeNarrowService,
  ) {}

  async resolve(ctx: McpCallContext): Promise<RequestAuth> {
    const principal = await this.access.resolve(ctx.principal.ownerUserId);
    if (!principal) {
      this.logger.warn(
        `MCP 主体账号不可用 client=${ctx.principal.clientId} ownerUserId=${ctx.principal.ownerUserId} trace=${ctx.traceId}`,
      );
      throw new BizException(ERRORS.AGENT_UNAUTHORIZED, 'owner user disabled or missing');
    }
    const scope = await this.narrow.resolve(principal, {
      scopeMode: ctx.principal.scopeMode,
      scopeDeptIds: ctx.principal.scopeDeptIds,
    });
    return {
      ...principal,
      scope,
      traceId: ctx.traceId,
      ip: ctx.ip,
      userAgent: `mcp/${ctx.transport}:${ctx.principal.clientId}`,
      // M5-04：Agent 一律拿掩码视图，不继承主体账号的 employee:sensitive:read
      forceSensitiveMask: true,
    };
  }
}