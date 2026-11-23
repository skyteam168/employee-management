import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ERRORS, hasPermission } from '@em/shared';
import { BizException } from '../../common/exceptions/biz.exception';
import { PERMISSIONS_KEY } from '../constants';
import type { RequestAuth } from '../context/auth-context';

/**
 * 功能权限守卫（rule.md §4.2）：@RequirePermissions 声明的码，任一满足即通过。
 * 数据范围不在这里判断，由 DataScopeService 在查询层强制拼装。
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest<{ auth?: RequestAuth }>();
    const auth = request.auth;
    if (!auth) throw new BizException(ERRORS.AUTH_TOKEN_INVALID);

    const granted = required.some((code) => hasPermission(auth.permissions, code));
    if (!granted) throw new BizException(ERRORS.AUTH_FORBIDDEN);
    return true;
  }
}