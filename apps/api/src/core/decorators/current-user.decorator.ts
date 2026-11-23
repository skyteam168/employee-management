import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { RequestAuth } from '../context/auth-context';

/** 取当前登录身份（已含权限与数据范围） */
export const CurrentUser = createParamDecorator(
  (field: keyof RequestAuth | undefined, ctx: ExecutionContext): unknown => {
    const request = ctx.switchToHttp().getRequest<{ auth?: RequestAuth }>();
    const auth = request.auth;
    if (!auth) return undefined;
    return field ? auth[field] : auth;
  },
);